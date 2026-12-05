import * as Y from 'yjs';
import { parseContentObject } from './content-object-model';
import { WhiteboardObject, WhiteboardObjectId, WHITEBOARD_LIMITS, type WhiteboardObject as WhiteboardObjectValue } from '@repo/contracts/whiteboard-document';
import { createWhiteboardDocument, executeCommands, objectMap, readStoredObject, tombstones, validateDocument } from './document';
import { isKnownThinkingInputMetadata } from './thinking-input';
import { WhiteboardArtifactPlacement } from '@repo/contracts/whiteboard-operation';
import { compareWhiteboardOrderKeys } from './stacking-order';

export interface DuplicatedWhiteboardSnapshot {
  snapshot: Uint8Array;
  objectCount: number;
  connectorCount: number;
  assetCount: number;
}

const referenceKey = /(?:object|node|parent|child|source|target|from|to|ref|reference|relation|related)(?:id|ids)?$/i;
function assertNoOpaqueReference(value: unknown, sourceIds: ReadonlySet<string>, key = ''): void {
  if (referenceKey.test(key)) throw new Error('UNSUPPORTED_EXTENSION_REFERENCE');
  if (typeof value === 'string') {
    if (sourceIds.has(value)) throw new Error('UNSUPPORTED_EXTENSION_REFERENCE');
    return;
  }
  if (Array.isArray(value)) { for (const item of value) assertNoOpaqueReference(item, sourceIds, key); return; }
  if (value && typeof value === 'object') {
    for (const [childKey, child] of Object.entries(value)) assertNoOpaqueReference(child, sourceIds, childKey);
  }
}

function dependencyOrder(objects: WhiteboardObjectValue[]): WhiteboardObjectValue[] {
  const remaining = new Map(objects.filter(item => item.kind !== 'connector').map(item => [item.id, item]));
  const ordered: WhiteboardObjectValue[] = [];
  while (remaining.size) {
    const ready = [...remaining.values()].filter(item => item.parentId === null || !remaining.has(item.parentId));
    if (!ready.length) throw new Error('INVALID_DUPLICATE_REFERENCE');
    ready.sort((a, b) => a.id.localeCompare(b.id));
    for (const item of ready) { ordered.push(item); remaining.delete(item.id); }
  }
  return ordered.concat(objects.filter(item => item.kind === 'connector').sort((a, b) => a.id.localeCompare(b.id)));
}

/**
 * Parses a captured source snapshot through the canonical schema and creates a
 * fresh document. Opaque extension references fail closed because silently
 * preserving or heuristically rewriting them would corrupt extension semantics.
 */
export function duplicateWhiteboardSnapshot(sourceSnapshot: Uint8Array, newId: (sourceId: string) => string): DuplicatedWhiteboardSnapshot {
  if (!(sourceSnapshot instanceof Uint8Array)) throw new Error('INVALID_DUPLICATE_SOURCE');
  const source = createWhiteboardDocument();
  const target = createWhiteboardDocument();
  try {
    try { Y.applyUpdate(source, sourceSnapshot); validateDocument(source); }
    catch { throw new Error('INVALID_DUPLICATE_SOURCE'); }
    const objects = [...objectMap(source)]
      .filter(([id]) => !tombstones(source).has(id))
      .map(([id]) => readStoredObject(source, id)!);
    if (objects.length > WHITEBOARD_LIMITS.objects) throw new Error('INVALID_DUPLICATE_SOURCE');
    const sourceIds = new Set(objects.map(item => item.id));
    const mapping = new Map<string, string>();
    const targetIds = new Set<string>();
    for (const item of objects) {
      const id = newId(item.id);
      if (!WhiteboardObjectId.safeParse(id).success) throw new Error('INVALID_DUPLICATE_ID');
      if (id === item.id || sourceIds.has(id)) throw new Error('DUPLICATE_ID_NOT_FRESH');
      if (targetIds.has(id)) throw new Error('DUPLICATE_ID_COLLISION');
      mapping.set(item.id, id);
      targetIds.add(id);
      if (item.extensionData !== undefined) {
        for (const [key, value] of Object.entries(item.extensionData)) {
          // This canonical envelope is a typed value, not a board-object reference.
          // Validate its exact schema and still inspect its fields for opaque references.
          if (key === 'contentObject') {
            const content = parseContentObject(value);
            if (content.type === 'image') {
              // replacementOf is a declared board-object reference, unlike opaque
              // extension fields. Validate it before remapping in the copy.
              if (content.replacementOf !== null && !sourceIds.has(content.replacementOf)) throw new Error('INVALID_DUPLICATE_REFERENCE');
              assertNoOpaqueReference({...content, replacementOf: null}, sourceIds);
            } else assertNoOpaqueReference(content, sourceIds);
          }
          else if (key === 'thinkingInput' && isKnownThinkingInputMetadata(value)) continue;
          else if (key === 'content') {
            const placement = WhiteboardArtifactPlacement.safeParse(value);
            if (!placement.success) assertNoOpaqueReference(value, sourceIds, key);
            else if (placement.data.type === 'artifact') assertNoOpaqueReference(placement.data.originalStyle, sourceIds);
          }
          else assertNoOpaqueReference(value, sourceIds, key);
        }
      }
    }
    const copies = dependencyOrder(objects).map(item => {
      if (item.parentId !== null && !mapping.has(item.parentId)) throw new Error('INVALID_DUPLICATE_REFERENCE');
      if (item.connector && ((item.connector.from && !mapping.has(item.connector.from)) || (item.connector.to && !mapping.has(item.connector.to)))) throw new Error('INVALID_DUPLICATE_REFERENCE');
      const copy = structuredClone(item);
      // The receipt carries source Board/version provenance. Keeping an object-level
      // restoredFrom would leave a dangling source identity in the independent target.
      delete copy.restoredFrom;
      if (copy.extensionData?.contentObject) {
        const content = parseContentObject(copy.extensionData.contentObject);
        if (content.type === 'image' && content.replacementOf !== null) {
          copy.extensionData.contentObject = {...content, replacementOf: mapping.get(content.replacementOf)!};
        }
      }
      return WhiteboardObject.parse({
        ...copy, id: mapping.get(item.id),
        parentId: item.parentId === null ? null : mapping.get(item.parentId),
        ...(item.connector ? { connector: {
          ...copy.connector,
          ...(item.connector.from ? { from: mapping.get(item.connector.from) } : {}),
          ...(item.connector.to ? { to: mapping.get(item.connector.to) } : {}),
        } } : {}),
      });
    });
    // Fresh IDs also participate in the order-key tie-break. Only normalize the
    // target keys if remapping would change that order, and keep every z-index.
    const sourceOrder = [...objects].sort(compareWhiteboardOrderKeys).map(item => mapping.get(item.id)!);
    const copyOrder = [...copies].sort(compareWhiteboardOrderKeys);
    if (copyOrder.some((item, index) => item.id !== sourceOrder[index])) {
      const ranks = new Map(sourceOrder.map((id, index) => [id, String(index).padStart(8, '0')]));
      for (const item of copies) item.orderKey = ranks.get(item.id)!;
    }
    for (let offset = 0; offset < copies.length; offset += WHITEBOARD_LIMITS.batch) {
      executeCommands(target, copies.slice(offset, offset + WHITEBOARD_LIMITS.batch).map(object => ({ type: 'create' as const, object })), 'duplicate-board');
    }
    validateDocument(target);
    return {
      snapshot: Y.encodeStateAsUpdate(target), objectCount: copies.length,
      connectorCount: copies.filter(item => item.kind === 'connector').length,
      assetCount: copies.filter(item => item.kind === 'image').length,
    };
  } finally { source.destroy(); target.destroy(); }
}
