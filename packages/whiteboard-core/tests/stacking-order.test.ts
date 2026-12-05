import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  createWhiteboardDocument, executeCommands, orderWhiteboardStack, readObjects, SpatialRelationshipCommandPort,
  WhiteboardUndo, type SpatialCommand, type WhiteboardObject,
} from '../src';

const object = (id: string, zIndex = 0, overrides: Partial<WhiteboardObject> = {}): WhiteboardObject => ({
  id, zIndex, schemaVersion: 1, kind: 'sticky', geometry: { x: 20, y: 20, width: 100, height: 100, rotation: 0 },
  text: id, style: {}, orderKey: id, parentId: null, ...overrides,
});

function fixture(...objects: WhiteboardObject[]) {
  const doc = createWhiteboardDocument();
  executeCommands(doc, objects.map(value => ({ type: 'create', object: value })), 'seed');
  const port = new SpatialRelationshipCommandPort(doc);
  let sequence = 0;
  return {
    doc,
    apply: (command: SpatialCommand) => port.dispatch({ boardId: 'board', clientId: 'user', gestureId: String(++sequence), command }),
    rank: (id: string) => readObjects(doc).find(value => value.id === id)!.zIndex!,
  };
}

describe('whiteboard stacking scenarios', () => {
  it('01 puts a toolbar duplicate above both the original and an overlapping unrelated note', () => {
    const board = fixture(object('source'), object('cover', 25));
    try {
      board.apply({ type: 'duplicate-subgraph', rootIds: ['source'], newIds: { source: 'copy' } });
      expect(board.rank('copy')).toBeGreaterThan(board.rank('cover'));
      expect(board.rank('source')).toBe(0);
    } finally { board.doc.destroy(); }
  });

  it('02 gives repeat pastes fresh front layers', () => {
    const board = fixture(object('source', 6));
    try {
      for (const id of ['z-first', 'a-second']) board.apply({ type: 'duplicate-subgraph', rootIds: ['source'], newIds: { source: id } });
      expect(board.rank('a-second')).toBeGreaterThan(board.rank('z-first'));
    } finally { board.doc.destroy(); }
  });

  it('03 preserves multi-selection stacking independently of tap order and new ids', () => {
    const board = fixture(object('a-top', 0, { orderKey: 'z' }), object('z-bottom', 0, { orderKey: 'a' }));
    try {
      board.apply({ type: 'duplicate-subgraph', rootIds: ['a-top', 'z-bottom'], newIds: { 'a-top': 'a-copy', 'z-bottom': 'z-copy' } });
      expect(board.rank('a-copy')).toBeGreaterThan(board.rank('z-copy'));
      expect(board.rank('z-copy')).toBeGreaterThan(board.rank('a-top'));
    } finally { board.doc.destroy(); }
  });

  it('04 copies a nested frame and its contents above the original without covering the copied sticky', () => {
    const board = fixture(object('z-frame', 0, { kind: 'frame' }), object('a-frame', 0, { kind: 'frame', parentId: 'z-frame', orderKey: 'zz' }), object('note', 0, { parentId: 'a-frame' }));
    try {
      board.apply({ type: 'duplicate-subgraph', rootIds: ['z-frame'], newIds: { 'z-frame': 'outer-copy', 'a-frame': 'inner-copy', note: 'note-copy' } });
      expect(board.rank('outer-copy')).toBeGreaterThan(board.rank('note'));
      expect(board.rank('inner-copy')).toBeGreaterThan(board.rank('outer-copy'));
      expect(board.rank('note-copy')).toBeGreaterThan(board.rank('inner-copy'));
      expect(readObjects(board.doc).find(value => value.id === 'note-copy')?.parentId).toBe('inner-copy');
    } finally { board.doc.destroy(); }
  });

  it('moves a frame with its contents and keeps children above a legacy frame background', () => {
    const board = fixture(
      object('note', 0, { parentId: 'group' }),
      object('group', 1, { kind: 'group', parentId: 'frame' }),
      object('frame', 3, { kind: 'frame' }),
      object('other', 9),
    );
    const stack = () => orderWhiteboardStack(readObjects(board.doc)).map(item => item.id);
    try {
      expect(stack()).toEqual(['frame', 'note', 'group', 'other']);
      board.apply({ type: 'layer', action: 'bring-to-front', objectIds: ['frame'] });
      expect(stack()).toEqual(['other', 'frame', 'note', 'group']);
      board.apply({ type: 'layer', action: 'send-to-back', objectIds: ['note'] });
      expect(stack()).toEqual(['other', 'frame', 'note', 'group']);
    } finally { board.doc.destroy(); }
  });

  it('05 moves forward across the actual visual neighbour on a legacy board with tied layers', () => {
    const board = fixture(object('z-frame', 0, { kind: 'frame' }), object('a-note', 0, { orderKey: 'b' }), object('b-note', 0, { orderKey: 'a' }));
    try {
      board.apply({ type: 'layer', action: 'bring-forward', objectIds: ['b-note'] });
      expect(board.rank('z-frame')).toBeLessThan(board.rank('a-note'));
      expect(board.rank('a-note')).toBeLessThan(board.rank('b-note'));
    } finally { board.doc.destroy(); }
  });

  it('06 moves each noncontiguous selection run by one layer while preserving the gaps', () => {
    const board = fixture(...['a', 'b', 'c', 'd', 'e', 'f'].map((id, rank) => object(id, rank)));
    try {
      board.apply({ type: 'layer', action: 'bring-forward', objectIds: ['b', 'e'] });
      expect(['a', 'c', 'b', 'd', 'f', 'e'].map(board.rank)).toEqual([0, 1, 2, 3, 4, 5]);
      board.apply({ type: 'layer', action: 'send-backward', objectIds: ['b', 'e'] });
      expect(['a', 'b', 'c', 'd', 'e', 'f'].map(board.rank)).toEqual([0, 1, 2, 3, 4, 5]);
    } finally { board.doc.destroy(); }
  });

  it('07 crosses locked neighbours without writing either of their ranks', () => {
    const board = fixture(object('back', 4, { locked: true }), object('note', 5), object('front', 6, { locked: true }));
    try {
      board.apply({ type: 'layer', action: 'bring-to-front', objectIds: ['note'] });
      expect(board.rank('note')).toBeGreaterThan(6);
      board.apply({ type: 'layer', action: 'send-to-back', objectIds: ['note'] });
      expect(board.rank('note')).toBeLessThan(4);
      expect([board.rank('back'), board.rank('front')]).toEqual([4, 6]);
    } finally { board.doc.destroy(); }
  });

  it('uses the tie-break in a dense legacy range between two locked objects', () => {
    const board = fixture(
      object('00', -1, { orderKey: 'a' }),
      object('low', 0, { locked: true, orderKey: 'b' }),
      object('top', 0, { locked: true, orderKey: 'd' }),
    );
    try {
      board.apply({ type: 'layer', action: 'bring-to-front', objectIds: ['00'] });
      expect(orderWhiteboardStack(readObjects(board.doc)).map(item => item.id)).toEqual(['low', 'top', '00']);
      expect([board.rank('low'), board.rank('top')]).toEqual([0, 0]);
    } finally { board.doc.destroy(); }
  });

  it('recovers space at the schema ceiling within the same undoable copy operation', () => {
    const board = fixture(object('source', 5), object('ceiling', 1_000_000));
    const history = new WhiteboardUndo(board.doc);
    try {
      board.apply({ type: 'duplicate-subgraph', rootIds: ['source'], newIds: { source: 'copy' } });
      expect([board.rank('ceiling'), board.rank('copy')]).toEqual([999_999, 1_000_000]);
      expect(history.undo()).toBe('undone');
      expect(board.rank('ceiling')).toBe(1_000_000);
      expect(history.redo()).toBe(true);
      expect(board.rank('copy')).toBe(1_000_000);
    } finally { history.destroy(); board.doc.destroy(); }
  });

  it('08 undoes and redoes one frontmost paste as one history entry', () => {
    const board = fixture(object('source'), object('cover', 8));
    const history = new WhiteboardUndo(board.doc, {}, id => `redo-${id}`);
    try {
      board.apply({ type: 'duplicate-subgraph', rootIds: ['source'], newIds: { source: 'copy' } });
      const rank = board.rank('copy');
      expect(rank).toBeGreaterThan(8);
      expect(history.undo()).toBe('undone');
      expect(readObjects(board.doc).map(value => value.id)).toEqual(['cover', 'source']);
      expect(history.redo()).toBe(true);
      expect(board.rank('redo-copy')).toBe(rank);
    } finally { history.destroy(); board.doc.destroy(); }
  });

  it('09 retains the new rank after hydrating the same Yjs bytes in a second document', () => {
    const board = fixture(object('source'), object('cover', 100));
    const peer = createWhiteboardDocument();
    try {
      Y.applyUpdate(peer, Y.encodeStateAsUpdate(board.doc));
      const base = Y.encodeStateVector(peer);
      board.apply({ type: 'duplicate-subgraph', rootIds: ['source'], newIds: { source: 'copy' } });
      Y.applyUpdate(peer, Y.encodeStateAsUpdate(board.doc, base));
      expect(readObjects(peer)).toEqual(readObjects(board.doc));
      expect(readObjects(peer).find(value => value.id === 'copy')!.zIndex).toBeGreaterThan(100);
    } finally { peer.destroy(); board.doc.destroy(); }
  });

  it('10 brings a note to front on a large legacy board within one command batch', () => {
    const board = fixture(object('target', 0, { orderKey: 'a' }));
    try {
      for (let chunk = 0; chunk < 2; chunk++) {
        executeCommands(board.doc, Array.from({ length: 550 }, (_, index) => ({
          type: 'create', object: object(`legacy-${chunk}-${index}`),
        })), 'seed');
      }
      board.apply({ type: 'layer', action: 'bring-to-front', objectIds: ['target'] });
      expect(board.rank('target')).toBeGreaterThan(board.rank('legacy-1-549'));
      expect(board.rank('legacy-1-549')).toBe(0);
    } finally { board.doc.destroy(); }
  });
});
