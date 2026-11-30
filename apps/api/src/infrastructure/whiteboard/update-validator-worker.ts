import {createHash} from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import * as Y from 'yjs';
import { compensateWhiteboardSnapshot, createWhiteboardDocument, executeCommands, prepareWhiteboardUpdate, validateDocument, readObjects, readStoredObject, WHITEBOARD_UPDATE_LIMITS, mindmapStructureDigest } from '@repo/whiteboard-core';
import type { WorkerValidationInput } from './update-validator-input';

const canonical=(value:unknown):string=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'?`{${Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>`${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`:JSON.stringify(value);
const digest=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
function validateOnce(input: WorkerValidationInput): void {
  const doc = createWhiteboardDocument();
  try {
    Y.applyUpdate(doc, input.snapshot);
    validateDocument(doc);
    if (input.mode === 'objects') {
      parentPort?.postMessage({ result: readObjects(doc) });
    } else if (input.mode === 'object-ids') {
      parentPort?.postMessage({ result: readObjects(doc).map(object => object.id) });
    } else if (input.mode === 'diff') {
      parentPort?.postMessage({ result: Y.encodeStateAsUpdate(doc, input.vector) });
    } else {
      // Simple commands cannot tombstone existing objects. They are already
      // validated below and do not need a second decoded copy of the input.
      const trackBefore = input.mode !== 'commands' || input.commands.some(command => command.type === 'delete');
      const before=trackBefore ? readObjects(doc) : [];
      let update: Uint8Array;
      if(input.mode==='compensate'){
        const before=createWhiteboardDocument();
        try{Y.applyUpdate(before,input.before);validateDocument(before);const vector=Y.encodeStateVector(doc);compensateWhiteboardSnapshot(doc,readObjects(before));update=Y.encodeStateAsUpdate(doc,vector);}finally{before.destroy();}
      }else if(input.mode==='restore-deletion'){
        const beforeById=new Map(before.map(object=>[object.id,object]));
        if(!input.proof.length||new Set(input.proof.map(p=>p.id)).size!==input.proof.length)throw new Error('RESTORE_PROOF');
        const tombstones=doc.getMap('deletedObjects');
        for(const proof of input.proof){const item=tombstones._map.get(proof.id);if(tombstones.get(proof.id)!==true||!item||item.id.client!==proof.tombstone.client||item.id.clock!==proof.tombstone.clock||digest(readStoredObject(doc,proof.id))!==proof.digest)throw new Error('RESTORE_CONFLICT');}
        const changes=input.changes??input.proof.map(proof=>({id:proof.id,before:proof.digest,after:null}));
        if(new Set(changes.map(change=>change.id)).size!==changes.length||input.proof.some(proof=>!changes.some(change=>change.id===proof.id&&change.before===proof.digest&&change.after===null)))throw new Error('RESTORE_CHANGES');
        for(const change of changes){const current=beforeById.get(change.id);if((current?digest(current):null)!==change.after)throw new Error('RESTORE_AFTER_CONFLICT');}
        const storedBefore=new Map([...doc.getMap('objects').keys()].map(id=>[id,digest(readStoredObject(doc,id))]));
        const restoredRoutes=new Map(input.proof.map(proof=>[proof.id,readStoredObject(doc,proof.id)] as const).filter(([id,object])=>object?.kind==='connector'&&(object.connector?.route||(doc.getMap<Y.Map<unknown>>('objects').get(id)?.has('connectorFrom')||doc.getMap<Y.Map<unknown>>('objects').get(id)?.has('connectorTo')))));
        const vector=Y.encodeStateVector(doc);
        executeCommands(doc,input.proof.map(p=>({type:'restore',id:p.id})),'authorized-delete-undo');
        const trustedRouteGeometry=new Map([...restoredRoutes.keys()].map(id=>[id,readStoredObject(doc,id)!.geometry]));
        // The authority clears only receipt-proven tombstones first. The ordinary
        // validator then checks identities, limits and every other tombstone.
        if(input.inverseUpdate){const inverse=prepareWhiteboardUpdate(doc,input.inverseUpdate);Y.applyUpdate(doc,inverse);}
        const afterById=new Map(readObjects(doc).map(object=>[object.id,object]));
        const changeById=new Map(changes.map(change=>[change.id,change]));
        for(const change of changes){
          const final=afterById.get(change.id), original=restoredRoutes.get(change.id);
          if(original&&final){
            // Receipt content remains exact; only deterministic derived bounds may
            // differ when a surviving endpoint moved while this edge was deleted.
            if(digest(final.geometry)!==digest(original.geometry)&&digest(final.geometry)!==digest(trustedRouteGeometry.get(change.id)))throw new Error('RESTORE_GEOMETRY_MISMATCH');
            if(digest({...final,geometry:original.geometry})!==change.before)throw new Error('RESTORE_BEFORE_MISMATCH');
          }else if((final?digest(final):null)!==change.before)throw new Error('RESTORE_BEFORE_MISMATCH');
        }
        for(const id of new Set([...storedBefore.keys(),...doc.getMap('objects').keys()])){
          const change=changeById.get(id);
          // A created object undone by tombstoning must retain its exact stored
          // content; unrelated live AND hidden objects cannot be edited at all.
          if((!change||change.before===null)&&digest(readStoredObject(doc,id))!==storedBefore.get(id))throw new Error('RESTORE_EXTRA_WRITE');
          if(!change&&beforeById.has(id)!==afterById.has(id))throw new Error('RESTORE_EXTRA_VISIBILITY');
        }
        if(restoredRoutes.size)executeCommands(doc,[...restoredRoutes.keys()].map(id=>({type:'connector',id,connector:afterById.get(id)!.connector!})),'authorized-delete-undo-bounds');
        validateDocument(doc);update=Y.encodeStateAsUpdate(doc,vector);
      }else if (input.mode === 'update') { update = prepareWhiteboardUpdate(doc, input.update); Y.applyUpdate(doc, update); }
      else if (input.mode === 'commands') {
        const vector = Y.encodeStateVector(doc);
        executeCommands(doc, input.commands, 'authorized-host-command');
        update = Y.encodeStateAsUpdate(doc, vector);
      } else {
        const unhandled: never = input;
        throw new Error('UNSUPPORTED_VALIDATOR_MODE', { cause: unhandled });
      }
      const after = readObjects(doc);
      if (input.mode === 'update' && mindmapStructureDigest(before) !== mindmapStructureDigest(after)) throw new Error('MINDMAP_OPERATION_REQUIRED');
      const snapshot = Y.encodeStateAsUpdate(doc);
      if (snapshot.byteLength > WHITEBOARD_UPDATE_LIMITS.documentBytes || [...doc.store.clients.values()].reduce((n, values) => n + values.length, 0) > WHITEBOARD_UPDATE_LIMITS.documentStructs) throw new Error('LIMIT');
      const tombstones=doc.getMap('deletedObjects');
      const deletions=before.filter(object=>tombstones.get(object.id)===true).map(object=>{const item=tombstones._map.get(object.id)!;return{id:object.id,digest:digest(object),tombstone:{client:item.id.client,clock:item.id.clock}};});
      let deletionChanges: { id: string; before: string | null; after: string | null }[] = [];
      if (deletions.length) {
        const beforeById = new Map(before.map(object => [object.id, object]));
        const afterById = new Map(after.map(object => [object.id, object]));
        deletionChanges = [...new Set([...beforeById.keys(), ...afterById.keys()])]
          .map(id => ({ id, before: beforeById.has(id) ? digest(beforeById.get(id)) : null, after: afterById.has(id) ? digest(afterById.get(id)) : null }))
          .filter(change => change.before !== change.after);
      }
      parentPort?.postMessage({ result: { snapshot, update, objectIds: after.map(object => object.id), deletions, deletionChanges } });
    }
  } catch { parentPort?.postMessage({ rejected: true }); }
  finally { doc.destroy(); }
}

// A spare starts with trusted code only. The parent assigns at most one
// validation, then joins this thread's termination before releasing capacity.
if (workerData == null) parentPort?.once('message', validateOnce);
else validateOnce(workerData as WorkerValidationInput);
