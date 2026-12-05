import * as Y from 'yjs';
import type { RenderedDiagramLayout, WhiteboardOperationActor } from '@repo/contracts/whiteboard-operation';
import { describe, expect, it } from 'vitest';
import {
  computeRenderedLayoutHash,
  createWhiteboardDocument,
  createContentObjectEnvelope,
  readContentObject,
  duplicateWhiteboardSnapshot,
  executeCommands,
  orderWhiteboardStack,
  readObjects,
  renderedLayoutToCommands,
  validateDocument,
  type WhiteboardObject,
} from '../src';

const geometry = { x: 0, y: 0, width: 120, height: 80, rotation: 0 };
const object = (id: string, kind: WhiteboardObject['kind'] = 'sticky'): WhiteboardObject => ({
  id, schemaVersion: 1, kind, geometry, text: id, style: {}, parentId: null, orderKey: id,
  ...(kind === 'connector' ? { connector: { from: 'child', to: 'peer' } } : {}),
});

function sourceDocument(): Y.Doc {
  const doc = createWhiteboardDocument();
  executeCommands(doc, [
    { type: 'create', object: object('frame', 'frame') },
    { type: 'create', object: { ...object('child'), parentId: 'frame', restoredFrom: 'deleted' } },
    { type: 'create', object: object('peer') },
    { type: 'create', object: object('edge', 'connector') },
    { type: 'create', object: object('deleted') },
  ], 'source');
  executeCommands(doc, [{ type: 'delete', id: 'deleted' }], 'source');
  return doc;
}

describe('duplicateWhiteboardSnapshot', () => {
  it('gives every live object a fresh id and remaps parents and connector endpoints', () => {
    const source = sourceDocument();
    const result = duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id => `copy_${id}`);
    const target = createWhiteboardDocument();
    Y.applyUpdate(target, result.snapshot);

    expect(readObjects(target)).toEqual([
      expect.objectContaining({ id: 'copy_child', parentId: 'copy_frame' }),
      expect.objectContaining({ id: 'copy_edge', connector: { from: 'copy_child', to: 'copy_peer' } }),
      expect.objectContaining({ id: 'copy_frame', parentId: null }),
      expect.objectContaining({ id: 'copy_peer', parentId: null }),
    ]);
    expect(result).toMatchObject({ objectCount: 4, connectorCount: 1, assetCount: 0 });
    expect(readObjects(target).some(item => item.id === 'copy_deleted')).toBe(false);
    const sourceIds = new Set(['frame','child','peer','edge','deleted']);
    for (const item of readObjects(target)) {
      expect(sourceIds.has(item.id)).toBe(false);
      expect(item.restoredFrom).toBeUndefined();
      if (item.parentId) expect(sourceIds.has(item.parentId)).toBe(false);
      if (item.connector) {
        if (item.connector.from) expect(sourceIds.has(item.connector.from)).toBe(false);
        if (item.connector.to) expect(sourceIds.has(item.connector.to)).toBe(false);
      }
    }
    validateDocument(target);
    source.destroy(); target.destroy();
  });

  it('copies real artifact handoff provenance and remaps only canonical board endpoints', () => {
    const source = createWhiteboardDocument(), target = createWhiteboardDocument();
    const body: Omit<RenderedDiagramLayout, 'layoutHash'> = {
      schemaVersion: 1, artifactId: 'art-map', orgId: 'org-1', sourceRevision: 'rev-1',
      diagramKind: 'template', selectedSourceIds: [],
      objects: [
        { sourceId: 'frame-label', kind: 'node' as const, geometry, text: '同理心地图', style: { shape: 'text' }, fromSourceId: null, toSourceId: null },
        { sourceId: 'interview-note', kind: 'node' as const, geometry: { ...geometry, x: 140 }, text: '便利贴', style: { shape: 'sticky', fill: '#FFEFAB' }, fromSourceId: null, toSourceId: null },
        { sourceId: 'participant', kind: 'node', geometry: { ...geometry, x: 280 }, text: '访谈者', style: { shape: 'participant', lifelineHeight: 80 }, fromSourceId: null, toSourceId: null },
        { sourceId: 'link', kind: 'edge', geometry, text: '关联', style: {}, fromSourceId: 'frame-label', toSourceId: 'interview-note' },
      ],
    };
    const actor: WhiteboardOperationActor = { kind: 'human', actorId: 'owner', orgId: 'org-1', role: 'owner',
      scopes: ['board:write', 'artifact:read'], delegatedBy: null };
    try {
      executeCommands(source, renderedLayoutToCommands({ ...body, layoutHash: computeRenderedLayoutHash(body) }, actor, 'org-1'), 'handoff');
      const bytes = Y.encodeStateAsUpdate(source);
      Y.applyUpdate(target, duplicateWhiteboardSnapshot(bytes, id => `copy_${id}`).snapshot);
      const edge = readObjects(target).find(item => item.id === 'copy_artifact_art-map_link')!;
      const lifeline = readObjects(target).find(item => item.id === 'copy_artifact_art-map_participant_lifeline')!;
      expect(lifeline.extensionData?.content).toEqual({ type: 'artifact-helper', artifactId: 'art-map', sourceId: 'participant', role: 'lifeline' });
      expect(lifeline.connector).toMatchObject({ from: 'copy_artifact_art-map_participant', to: 'copy_artifact_art-map_participant' });
      expect(edge.extensionData?.content).toMatchObject({ artifactId: 'art-map', fromSourceId: 'frame-label', toSourceId: 'interview-note' });
      expect(edge.connector).toMatchObject({ from: 'copy_artifact_art-map_frame-label', to: 'copy_artifact_art-map_interview-note' });
      expect(Y.encodeStateAsUpdate(source)).toEqual(bytes);

      executeCommands(source, [{
        type: 'extension', id: 'artifact_art-map_link', key: 'content',
        value: { ...edge.extensionData?.content as object, targetObjectId: 'peer' },
      }], 'unknown-field');
      expect(() => duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id => `copy_${id}`)).toThrow();
    } finally { source.destroy(); target.destroy(); }
  });

  it('preserves the rendered order and z-index when fresh ids reverse empty and duplicate order keys', () => {
    const source = createWhiteboardDocument(), target = createWhiteboardDocument();
    const mapped = { a: 'new_z', b: 'new_y', c: 'new_b', d: 'new_a', front: 'new_front' };
    try {
      executeCommands(source, [
        { ...object('a'), orderKey: '' },
        { ...object('b'), orderKey: '' },
        { ...object('c'), orderKey: 'same' },
        { ...object('d'), orderKey: 'same' },
        { ...object('front'), orderKey: 'a', zIndex: 9 },
      ].map(value => ({ type: 'create', object: value })), 'seed');
      Y.applyUpdate(target, duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id => mapped[id as keyof typeof mapped]).snapshot);
      const visibleStack = orderWhiteboardStack(readObjects(target)).map(({ id, zIndex }) => ({ id, zIndex }));
      expect(visibleStack).toEqual(orderWhiteboardStack(readObjects(source)).map(({ id, zIndex }) => ({
        id: mapped[id as keyof typeof mapped], zIndex,
      })));
    } finally { source.destroy(); target.destroy(); }
  });

  it('duplicates a validated durable image without treating contentObject as an opaque reference', () => {
    const source = createWhiteboardDocument(), target = createWhiteboardDocument();
    const envelope = createContentObjectEnvelope({ boardId: 'board', clientId: 'client', gestureId: 'upload', id: 'photo', geometry,
      content: { version: 1, type: 'image', status: 'ready', assetId: `board-image-${'a'.repeat(64)}`, sourceUrl: null,
        mimeType: 'image/png', magicMimeType: 'image/png', intrinsicWidth: 64, intrinsicHeight: 48,
        crop: { x: 0, y: 0, width: 1, height: 1 }, opacity: 1, borderColor: '#FFFFFF', borderWidth: 0,
        cornerRadius: 0, fileName: 'photo.png', replacementOf: null, failureCode: null,
        byteSize: 150, contentDigest: `sha256:${'a'.repeat(64)}`, persistence: 'durable' } });
    try {
      executeCommands(source, envelope.commands, 'upload');
      const result = duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id => `copy_${id}`);
      Y.applyUpdate(target, result.snapshot);
      expect(result.assetCount).toBe(1);
      expect(readObjects(target)[0]!.id).toBe('copy_photo');
      expect(readContentObject(readObjects(target)[0]!)).toEqual(readContentObject(readObjects(source)[0]!));
      expect(readObjects(source)[0]!.id).toBe('photo');
    } finally { source.destroy(); target.destroy(); }
  });

  it.each(['photo', 'later'])('remaps a replaced durable image reference to %s and rejects missing targets', replacementTarget => {
    const source = createWhiteboardDocument(), target = createWhiteboardDocument();
    const content = {version: 1, type: 'image', status: 'ready', assetId: `board-image-${'a'.repeat(64)}`, sourceUrl: null,
      mimeType: 'image/png', magicMimeType: 'image/png', intrinsicWidth: 64, intrinsicHeight: 48,
      crop: {x:0,y:0,width:1,height:1}, opacity:1, borderColor:'#FFFFFF', borderWidth:0, cornerRadius:0,
      fileName:'replacement.png', replacementOf:replacementTarget, failureCode:null, byteSize:150, retryCount:0,
      contentDigest:`sha256:${'a'.repeat(64)}`, persistence:'durable'} as const;
    try {
      executeCommands(source, createContentObjectEnvelope({boardId:'board',clientId:'client',gestureId:'replacement',id:'photo',geometry,content}).commands, 'replacement');
      if (replacementTarget === 'later') executeCommands(source, createContentObjectEnvelope({boardId:'board',clientId:'client',gestureId:'later',id:'later',geometry,content:{...content,replacementOf:null}}).commands, 'later');
      const result = duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id=>`copy_${id}`);
      Y.applyUpdate(target,result.snapshot);
      expect(readContentObject(readObjects(target).find(object=>object.id==='copy_photo')!)).toEqual({...content,replacementOf:`copy_${replacementTarget}`});
      expect(readContentObject(readObjects(source).find(object=>object.id==='photo')!)).toEqual(content);
      executeCommands(source,[{type:'extension',id:'photo',key:'contentObject',value:{...content,replacementOf:'missing'}}], 'missing-target');
      expect(()=>duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source),id=>`copy_${id}`)).toThrow('INVALID_DUPLICATE_REFERENCE');
    } finally {source.destroy();target.destroy();}
  });

  it('builds an independent Y.Doc whose later edits do not cross either direction', () => {
    const source = sourceDocument();
    const sourceBefore = Y.encodeStateAsUpdate(source);
    const result = duplicateWhiteboardSnapshot(sourceBefore, id => `new_${id}`);
    const target = createWhiteboardDocument();
    Y.applyUpdate(target, result.snapshot);

    executeCommands(source, [{ type: 'text', id: 'child', index: 5, deleteCount: 0, insert: '-source' }], 'source');
    expect(readObjects(target).find(item => item.id === 'new_child')?.text).toBe('child');
    executeCommands(target, [{ type: 'text', id: 'new_child', index: 5, deleteCount: 0, insert: '-target' }], 'target');
    expect(readObjects(source).find(item => item.id === 'child')?.text).toBe('child-source');
    expect(Y.encodeStateVector(target)).not.toEqual(Y.encodeStateVector(source));
    source.destroy(); target.destroy();
  });

  it.each([
    ['same id', (id: string) => id, 'DUPLICATE_ID_NOT_FRESH'],
    ['colliding ids', () => 'same', 'DUPLICATE_ID_COLLISION'],
    ['invalid ids', (id: string) => `copy:${id}`, 'INVALID_DUPLICATE_ID'],
  ])('rejects %s without returning a partial snapshot', (_label, newId, message) => {
    const source = sourceDocument();
    expect(() => duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), newId)).toThrow(message);
    source.destroy();
  });

  it('duplicates the remaining graph after endpoint deletion cascades to its connector', () => {
    const source = sourceDocument();
    executeCommands(source, [{ type: 'delete', id: 'peer' }], 'source');
    const result = duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id => `new_${id}`);
    const target = createWhiteboardDocument();
    Y.applyUpdate(target, result.snapshot);
    expect(readObjects(target).find(item => item.id === 'new_edge')).toBeUndefined();
    source.destroy(); target.destroy();
  });

  it.each([
    { related: 'peer' },
    { reference: 'external-object' },
    { relatedObjectId: 'external-object' },
    { nested: [{ targetObjectIds: ['peer'] }] },
  ])('fails closed for opaque extension references: %j', extensionData => {
    const source = sourceDocument();
    executeCommands(source, [{ type: 'create', object: { ...object('plugin', 'extension'), extensionData } }], 'source');
    expect(() => duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id => `new_${id}`)).toThrow('UNSUPPORTED_EXTENSION_REFERENCE');
    source.destroy();
  });

  it('preserves bounded extension data that provably contains no board-object reference', () => {
    const source = sourceDocument();
    executeCommands(source, [{ type: 'create', object: { ...object('plugin', 'extension'), extensionData: { colorToken: 'violet', weight: 2 } } }], 'source');
    const target = createWhiteboardDocument();
    const result = duplicateWhiteboardSnapshot(Y.encodeStateAsUpdate(source), id => `new_${id}`);
    Y.applyUpdate(target, result.snapshot);
    expect(readObjects(target).find(item => item.id === 'new_plugin')?.extensionData).toEqual({ colorToken: 'violet', weight: 2 });
    source.destroy(); target.destroy();
  });
});
