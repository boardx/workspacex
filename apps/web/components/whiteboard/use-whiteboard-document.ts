'use client';
import { useEffect, useRef, useReducer } from 'react';
import type * as Y from 'yjs';
import { BoardCommandPort, readObjects, WhiteboardUndo, type BoardCommandEnvelope } from '@repo/whiteboard-core';
/** Only local commands enter this origin's undo history; the host owns doc and transport. */
export function useWhiteboardDocument(doc: Y.Doc, readOnly: boolean) {
  const [, render] = useReducer(n => n + 1, 0);
  // A selection, viewport or toolbar state change re-renders the editor without
  // changing Yjs. Preserve object identity across those renders so the Fabric
  // projection does not rescan and remeasure every object on the board.
  const snapshot = useRef<{ doc: Y.Doc; objects: ReturnType<typeof readObjects> } | null>(null);
  if (snapshot.current?.doc !== doc) snapshot.current = { doc, objects: readObjects(doc) };
  const undo = useRef<WhiteboardUndo | null>(null);
  const port = useRef<BoardCommandPort | null>(null);
  useEffect(() => {
    let pendingFrame: number | null = null;
    const publish = () => {
      if (snapshot.current?.doc !== doc) return;
      snapshot.current = { doc, objects: readObjects(doc) };
      render();
    };
    const flush = () => {
      if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
      pendingFrame = null;
      publish();
    };
    const update = (_bytes: Uint8Array, _origin: unknown, _doc: Y.Doc, transaction: Y.Transaction) => {
      // The document and transport have already applied this transaction.
      // Only the display snapshot can wait. Local commands keep immediate
      // feedback and also pick up any remote changes pending for this frame.
      if (transaction.local || document.visibilityState === 'hidden') {
        flush();
      } else if (pendingFrame === null) {
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = null;
          publish();
        });
      }
    };
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden' && pendingFrame !== null) flush();
    };
    doc.on('update', update);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      doc.off('update', update);
      document.removeEventListener('visibilitychange', visibilityChanged);
      if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
    };
  }, [doc]);
  useEffect(() => {
    const local = new WhiteboardUndo(doc);
    const commandPort = new BoardCommandPort(doc, (commands, origin) => local.execute(commands, origin));
    undo.current = local; port.current = commandPort;
    return () => {
      local.destroy();
      if (undo.current === local) undo.current = null;
      if (port.current === commandPort) port.current = null;
    };
  }, [doc]);
  return { objects: snapshot.current.objects, execute(envelope: BoardCommandEnvelope) { return readOnly ? null : port.current?.dispatch(envelope) ?? null; },
    undo: (gestureId?:string) => readOnly ? 'empty' : undo.current?.undo(gestureId) ?? 'empty', redo: (gestureId?:string) => !readOnly && (undo.current?.redo(gestureId) ?? false) };
}
export function textSplice(before: string, after: string) {
  let start = 0; while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0; while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { index: start, deleteCount: before.length - start - end, insert: after.slice(start, after.length - end) };
}
