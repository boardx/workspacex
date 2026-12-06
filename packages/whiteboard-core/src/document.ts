import * as Y from 'yjs';
import { WhiteboardObject, WhiteboardGeometry, WhiteboardCommandBatch, WHITEBOARD_LIMITS, type WhiteboardCommand } from '@repo/contracts/whiteboard-document';
import { validateContentExtension } from './content-object-model';
import { validateSpatialExtension } from './spatial-model';
import { rotatedAnchorPoint } from './spatial-geometry';
import { resolveConnectorPath } from './connector-path';
import { decodeConnectorStorage, writeConnectorStorage } from './connector-storage';
import { validateMindmapTrees } from './mindmap-validation';

export function createWhiteboardDocument(): Y.Doc {
  const doc = new Y.Doc();
  doc.getMap('objects'); doc.getMap('deletedObjects');
  return doc;
}
export function cloneDocument(source: Y.Doc): Y.Doc {
  const result = createWhiteboardDocument();
  Y.applyUpdate(result, Y.encodeStateAsUpdate(source));
  return result;
}
export function objectMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> { return doc.getMap('objects'); }
export function tombstones(doc: Y.Doc): Y.Map<boolean> { return doc.getMap('deletedObjects'); }
function decode(id: string, value: Y.Map<unknown>): WhiteboardObject {
  if (!(value instanceof Y.Map) || !(value.get('text') instanceof Y.Text) || !(value.get('style') instanceof Y.Map) || value.has('id')) throw new Error('INVALID_SHARED_TYPE');
  for (const [key, field] of value) if (!['text', 'style'].includes(key) && field instanceof Y.AbstractType) throw new Error('NON_ATOMIC_FIELD');
  for (const delta of (value.get('text') as Y.Text).toDelta()) {
    if (typeof delta.insert !== 'string' || delta.attributes) throw new Error('UNSUPPORTED_TEXT_FORMAT');
  }
  const json = decodeConnectorStorage(value.toJSON());
  return WhiteboardObject.parse(structuredClone({ ...json, id, locked: json.locked ?? false, hidden: json.hidden ?? false, zIndex: json.zIndex ?? 0 }));
}
/** Endpoint-slot geometry is a read projection of the merged relationship.
 * Never writes raw geometry or creates an extra collaboration operation. */
function resolvedStoredConnector(edge: WhiteboardObject, stored: Y.Map<unknown>, objects: Y.Map<Y.Map<unknown>>): WhiteboardObject {
  if (!edge.connector || (!stored.has('connectorFrom') && !stored.has('connectorTo'))) return edge;
  const c = edge.connector;
  const endpoint = (targetId: string | undefined, point: {x:number;y:number} | undefined, anchor: typeof c.fromAnchor, offset: typeof c.fromOffset) => {
    if (!targetId) return point!;
    const target = objects.get(targetId);
    if (!target) throw new Error('INVALID_CONNECTOR');
    return rotatedAnchorPoint(decode(targetId, target), anchor ?? 'center', offset);
  };
  const start = endpoint(c.from, c.fromPoint, c.fromAnchor, c.fromOffset), end = endpoint(c.to, c.toPoint, c.toAnchor, c.toOffset);
  const bounds = c.route ? resolveConnectorPath({ start, end, type: c.type, route: c.route, fromAnchor: c.fromAnchor, toAnchor: c.toAnchor }).bounds : {x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),width:Math.abs(end.x-start.x),height:Math.abs(end.y-start.y)};
  return {...edge,geometry:WhiteboardGeometry.parse({...bounds,width:Math.max(1,bounds.width),height:Math.max(1,bounds.height),rotation:0})};
}
/** Read retained canonical content for trusted receipt checks, without changing its tombstone. */
export function readStoredObject(doc: Y.Doc, id: string): WhiteboardObject | undefined {
  const value = objectMap(doc).get(id);
  // Tombstone receipt digests bind retained bytes, not a live peer's moved
  // endpoint geometry. Live canonical reads derive the merged relationship.
  return value ? (tombstones(doc).has(id) ? decode(id, value) : resolvedStoredConnector(decode(id, value), value, objectMap(doc))) : undefined;
}
/** Resolve inherited visibility consistently for full-board exports and their previews. */
export function visibleWhiteboardObjects(objects: readonly WhiteboardObject[]): WhiteboardObject[] {
  const byId = new Map(objects.map(object => [object.id, object]));
  const visibility = new Map<string, boolean>();
  return objects.filter(object => {
    const chain = new Set<string>();
    let current: WhiteboardObject | undefined = object;
    let visible = true;
    while (current) {
      const known = visibility.get(current.id);
      if (known !== undefined) { visible = known; break; }
      if (current.hidden || chain.has(current.id)) { visible = false; break; }
      chain.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    for (const id of chain) visibility.set(id, visible);
    return visible;
  });
}

export function readObjects(doc: Y.Doc): WhiteboardObject[] {
  const alive = [...objectMap(doc)].filter(([id]) => !tombstones(doc).has(id)).map(([id, value]) => resolvedStoredConnector(decode(id, value), value, objectMap(doc)));
  const ids = new Set(alive.map(value => value.id));
  return alive.filter(value => !value.connector || ((!value.connector.from || ids.has(value.connector.from)) && (!value.connector.to || ids.has(value.connector.to))))
    .sort((a, b) => a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
/** Semantic validation is NOT a sandbox for hostile binary Yjs updates. Only host-validated commands are public. */
export function validateDocument(doc: Y.Doc): void {
  for (const key of doc.share.keys()) if (!['objects', 'deletedObjects'].includes(key)) throw new Error('UNKNOWN_ROOT');
  if (objectMap(doc).size > WHITEBOARD_LIMITS.objects || tombstones(doc).size > WHITEBOARD_LIMITS.tombstones) throw new Error('LIMIT_EXCEEDED');
  for (const [id, value] of tombstones(doc)) if (value !== true || !objectMap(doc).has(id)) throw new Error('INVALID_TOMBSTONE');
  const all = new Map([...objectMap(doc)].map(([id, value]) => [id, decode(id, value)]));
  validateMindmapTrees([...all.values()].filter(value => !tombstones(doc).has(value.id))); 
  for (const value of all.values()) {
    validateContentExtension(value);
    validateSpatialExtension(value);
    if (tombstones(doc).has(value.id)) continue;
    const visited = new Set([value.id]);
    let parent = value.parentId;
    while (parent) {
      if (visited.has(parent)) throw new Error('PARENT_CYCLE');
      visited.add(parent);
      const container = all.get(parent);
      if (!container || tombstones(doc).has(parent) || !['frame', 'group'].includes(container.kind)) throw new Error('INVALID_PARENT');
      parent = container.parentId;
    }
    if (value.connector && ((value.connector.from && (!all.has(value.connector.from) || tombstones(doc).has(value.connector.from)))
      || (value.connector.to && (!all.has(value.connector.to) || tombstones(doc).has(value.connector.to))))) throw new Error('INVALID_CONNECTOR');
    if (value.connector?.route) {
      const c = value.connector, from = c.from ? all.get(c.from)! : null, to = c.to ? all.get(c.to)! : null;
      const start = from ? rotatedAnchorPoint(from, c.fromAnchor ?? 'center', c.fromOffset) : c.fromPoint!;
      const end = to ? rotatedAnchorPoint(to, c.toAnchor ?? 'center', c.toOffset) : c.toPoint!;
      resolveConnectorPath({ start, end, type: c.type, route: c.route, fromAnchor: c.fromAnchor, toAnchor: c.toAnchor });
    }
  }
}
function apply(doc: Y.Doc, commands: WhiteboardCommand[]): void {
  const objects = objectMap(doc), deleted = tombstones(doc);
  const routeGeometryIds = new Set<string>();
  for (const command of commands) {
    if (command.type === 'create') {
      const { id, text, style, ...rest } = command.object;
      if (objects.has(id) || deleted.has(id)) throw new Error('ID_ALREADY_USED');
      const item = new Y.Map<unknown>();
      for (const [key, value] of Object.entries(rest)) item.set(key, structuredClone(value));
      item.set('text', new Y.Text(text));
      item.set('style', new Y.Map<unknown>(Object.entries(style)));
      objects.set(id, item);
      if (command.object.connector?.route) routeGeometryIds.add(id);
      continue;
    }
    if (command.type === 'restore') {
      if (!objects.has(command.id) || !deleted.has(command.id)) throw new Error('TOMBSTONE_NOT_FOUND');
      deleted.delete(command.id);
      if (decode(command.id, objects.get(command.id)!).connector?.route) routeGeometryIds.add(command.id);
      continue;
    }
    const item = objects.get(command.id);
    if (!item || deleted.has(command.id)) throw new Error('OBJECT_NOT_FOUND');
    const current = decode(command.id, item);
    if (current.locked && !(command.type === 'state' && command.locked !== undefined && command.zIndex === undefined && command.hidden === undefined)) throw new Error('OBJECT_LOCKED');
    if (command.type === 'delete') {
      if ([...objects].some(([id, value]) => id !== command.id && !deleted.has(id) && decode(id, value).parentId === command.id)) throw new Error('CONTAINER_NOT_EMPTY');
      for (const [id, value] of objects) {
        if (deleted.has(id)) continue;
        const candidate = decode(id, value);
        if (candidate.connector && (candidate.connector.from === command.id || candidate.connector.to === command.id)) {
          if (candidate.locked) throw new Error('OBJECT_LOCKED');
          deleted.set(id, true);
        }
      }
      deleted.set(command.id, true);
    }
    if (command.type === 'geometry') {
      if (current.connector?.route) routeGeometryIds.add(command.id);
      const attached: Array<{ value: Y.Map<unknown>; connector: NonNullable<WhiteboardObject['connector']> }> = [];
      if (current.kind !== 'connector') for (const [id, value] of objects) {
        // Ordinary notes do not carry connector fallback data. Avoid decoding
        // every note for every member of a selection being moved.
        if (!value.has('connector') || deleted.has(id)) continue;
        const edge = decode(id, value);
        if (!edge.connector || (edge.connector.from !== command.id && edge.connector.to !== command.id)) continue;
        if (edge.locked) throw new Error('OBJECT_LOCKED');
        attached.push({ value, connector: edge.connector });
      }
      item.set('geometry', structuredClone(command.geometry));
      for (const { value, connector } of attached) {
        const from = connector.from ? decode(connector.from, objects.get(connector.from)!) : null;
        const to = connector.to ? decode(connector.to, objects.get(connector.to)!) : null;
        const start = from ? rotatedAnchorPoint(from, connector.fromAnchor ?? 'center', connector.fromOffset) : connector.fromPoint!;
        const end = to ? rotatedAnchorPoint(to, connector.toAnchor ?? 'center', connector.toOffset) : connector.toPoint!;
        const bounds = connector.route ? resolveConnectorPath({ start, end, type: connector.type, route: connector.route, fromAnchor: connector.fromAnchor, toAnchor: connector.toAnchor }).bounds : { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
        value.set('geometry', { ...bounds, width: Math.max(1, bounds.width), height: Math.max(1, bounds.height), rotation: 0 });
      }
    }
    if (command.type === 'style') {
      const style = item.get('style') as Y.Map<unknown>;
      for (const [key, value] of Object.entries(command.style)) style.set(key, value);
    }
    if (command.type === 'extension') {
      if (command.extensionData !== undefined) {
        if (command.extensionData === null) item.delete('extensionData');
        else item.set('extensionData', structuredClone(command.extensionData));
      } else {
        const extensionData = structuredClone((item.get('extensionData') as Record<string, unknown> | undefined) ?? {});
        extensionData[command.key!] = structuredClone(command.value);
        item.set('extensionData', extensionData);
      }
    }
    if (command.type === 'parent') { item.set('parentId', command.parentId); item.set('orderKey', command.orderKey); }
    if (command.type === 'state') {
      if (command.locked === undefined && command.hidden === undefined && command.zIndex === undefined) throw new Error('STATE_CHANGE_REQUIRED');
      if (command.locked !== undefined) item.set('locked', command.locked);
      if (command.hidden !== undefined) item.set('hidden', command.hidden);
      if (command.zIndex !== undefined) item.set('zIndex', command.zIndex);
    }
    if (command.type === 'connector') {
      if (current.kind !== 'connector') throw new Error('CONNECTOR_KIND_REQUIRED');
      writeConnectorStorage(item, current.connector!, command.connector);
      if (current.connector?.route || command.connector.route) routeGeometryIds.add(command.id);
    }
    if (command.type === 'text') {
      const text = item.get('text') as Y.Text;
      if (command.index > text.length || command.index + command.deleteCount > text.length) throw new Error('TEXT_RANGE');
      if (command.deleteCount) text.delete(command.index, command.deleteCount);
      if (command.insert) text.insert(command.index, command.insert);
    }
  }
  // Resolve after the entire batch so attached nodes may be created later in it.
  for (const id of routeGeometryIds) {
    if (deleted.has(id)) continue;
    const item = objects.get(id)!, edge = decode(id, item), c = edge.connector!;
    const endpoint = (targetId: string | undefined, point: { x: number; y: number } | undefined, anchor: typeof c.fromAnchor, offset: typeof c.fromOffset) => {
      if (!targetId) return point!;
      const target = objects.get(targetId);
      if (!target || deleted.has(targetId)) throw new Error('INVALID_CONNECTOR');
      return rotatedAnchorPoint(decode(targetId, target), anchor ?? 'center', offset);
    };
    const start = endpoint(c.from, c.fromPoint, c.fromAnchor, c.fromOffset), end = endpoint(c.to, c.toPoint, c.toAnchor, c.toOffset);
    const bounds = c.route ? resolveConnectorPath({ start, end, type: c.type, route: c.route, fromAnchor: c.fromAnchor, toAnchor: c.toAnchor }).bounds : { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
    item.set('geometry', WhiteboardGeometry.parse({ ...bounds, width: Math.max(1, bounds.width), height: Math.max(1, bounds.height), rotation: 0 }));
  }
}
type UpdateAdmission = (update: Uint8Array, origin: unknown) => void;
const updateAdmissions = new WeakMap<Y.Doc, UpdateAdmission>();

/** Register the transport's local write limit without coupling the document to a transport. */
export function setWhiteboardUpdateAdmission(doc: Y.Doc, admit: UpdateAdmission): () => void {
  updateAdmissions.set(doc, admit);
  return () => { if (updateAdmissions.get(doc) === admit) updateAdmissions.delete(doc); };
}

export function previewWhiteboardMutation<T>(doc: Y.Doc, candidate: Y.Doc, mutate: () => T, origin: unknown): T {
  const admit = updateAdmissions.get(doc);
  if (!admit) return mutate();

  // Reuse the live client ID on the isolated clone so the encoded transaction
  // has the same client and clock widths as the eventual local update.
  candidate.clientID = doc.clientID;
  let update: Uint8Array | undefined;
  const capture = (bytes: Uint8Array) => { update = bytes; };
  candidate.on('update', capture);
  try {
    const result = mutate();
    if (update) admit(update, origin);
    return result;
  } finally {
    candidate.off('update', capture);
  }
}

/** Synchronous preflight means a failing batch never mutates the caller's document. Origin is not authentication. */
export function executeCommands(doc: Y.Doc, input: unknown, origin: unknown): void {
  const commands = WhiteboardCommandBatch.parse(input);
  const candidate = cloneDocument(doc);
  try {
    previewWhiteboardMutation(doc, candidate, () => {
      candidate.transact(() => apply(candidate, commands));
      validateDocument(candidate);
    }, origin);
  }
  finally { candidate.destroy(); }
  doc.transact(() => apply(doc, commands), origin);
}
export function copyObjects(doc: Y.Doc, ids: string[], newId: (oldId: string) => string): WhiteboardObject[] {
  const chosen = readObjects(doc).filter(object => ids.includes(object.id));
  for (const object of chosen) validateContentExtension(object);
  const mapping = new Map(chosen.map(object => [object.id, newId(object.id)]));
  if (new Set(mapping.values()).size !== mapping.size) throw new Error('DUPLICATE_COPY_ID');
  return chosen.filter(object => !object.connector || ((!object.connector.from || mapping.has(object.connector.from)) && (!object.connector.to || mapping.has(object.connector.to))))
    .map(object => WhiteboardObject.parse({ ...structuredClone(object), id: mapping.get(object.id),
      parentId: object.parentId ? mapping.get(object.parentId) ?? null : null,
      ...(object.connector ? { connector: { ...structuredClone(object.connector), ...(object.connector.from ? { from: mapping.get(object.connector.from) } : {}), ...(object.connector.to ? { to: mapping.get(object.connector.to) } : {}) } } : {}),
    }));
}
