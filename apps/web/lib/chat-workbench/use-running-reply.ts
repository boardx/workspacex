"use client";
import * as React from "react";
import type { AbstractAgent } from "@ag-ui/client";
import type { ChatHostInterjectionRun } from "@/lib/chat-host-interjection-run";
import { classifyInterjectFailure, interjectAgentRun, INTERJECT_FAILURE_COPY, INTERJECT_UNKNOWN_FAILURE_COPY } from "@/lib/agent-kernel-interject";
import { resolveRunningReplyRoute, runningReplyAckCopy } from "@/lib/chat-composer-running-reply";

export type QueuedReply = { id: string; text: string };
const EMPTY_QUEUE: QueuedReply[] = [];
function restoredFailures(queues: Record<string, QueuedReply[]>): Record<string, boolean> {
  return Object.fromEntries(Object.entries(queues).filter(([, replies]) => replies.length > 0).map(([id]) => [id, true]));
}
/** Each queued delivery retains its idempotency key until an explicit successful ACK. */
export function useRunningReply({ agent, threadId, draftScope, run, inputDraft, inputDraftRevision, sessionToken, enqueue, localQueue, clearDraft, setError, canWrite = true }: {
  agent: AbstractAgent; threadId: string; run: ChatHostInterjectionRun; inputDraft: string; sessionToken: string | null;
  enqueue: (text: string, opts?: { clientMessageId?: string }) => Promise<boolean | "local">;
  localQueue?: { ready: boolean; send: (text: string, clientMessageId: string) => Promise<boolean> };
  canWrite?: boolean;
  draftScope?: string;
  inputDraftRevision?: number;
  clearDraft: (revision?: number) => void; setError: (error: string | null) => void;
}) {
  const storageKey = `workbench-queued-replies:${draftScope ?? "anonymous"}`;
  const [queues, setQueues] = React.useState<Record<string, QueuedReply[]>>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) ?? "{}"); } catch { return {}; }
  });
  const [loadedStorageKey, setLoadedStorageKey] = React.useState(storageKey);
  const queue = loadedStorageKey === storageKey ? queues[threadId] ?? EMPTY_QUEUE : EMPTY_QUEUE;
  const [failedThreads, setFailedThreads] = React.useState(() => restoredFailures(queues));
  const queuedFailed = loadedStorageKey === storageKey ? failedThreads[threadId] ?? false : false;
  React.useEffect(() => {
    if (loadedStorageKey !== storageKey) {
      let restored: Record<string, QueuedReply[]> = {};
      try { restored = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}"); } catch { /* Empty local draft. */ }
      setQueues(restored); setFailedThreads(restoredFailures(restored));
      setLoadedStorageKey(storageKey); return;
    }
    try { sessionStorage.setItem(storageKey, JSON.stringify(queues)); } catch { /* Retain in memory if storage is disabled. */ }
  }, [queues, storageKey, loadedStorageKey]);
  const [runningReplyAck, setRunningReplyAck] = React.useState<string | null>(null);
  const [interjectPending, setInterjectPending] = React.useState(false);
  const [delivering, setDelivering] = React.useState<string | null>(null);
  const localDelivery = localQueue ? delivering : null;
  const scope = JSON.stringify([threadId, draftScope ?? "anonymous", sessionToken]);
  const currentScope = React.useRef(scope);
  currentScope.current = scope;
  const sending = React.useRef(false);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const sendWhileRunning = React.useCallback(async (options?: { forceQueue?: boolean }) => {
    const text = inputDraft.trim();
    if (!canWrite || !text || (sending.current && !localDelivery)) return;
    setError(null);
    if (localQueue || options?.forceQueue || resolveRunningReplyRoute({ runId: run.runId, status: run.status }) === "queue") {
      const entry = { id: crypto.randomUUID(), text };
      setQueues((previous) => ({ ...previous, [threadId]: [...(previous[threadId] ?? []), entry] }));
      clearDraft(inputDraftRevision);
      return;
    }
    sending.current = true;
    setInterjectPending(true);
    try {
      const receipt = await interjectAgentRun({ runId: run.runId!, text }, { sessionToken });
      if (!mounted.current || currentScope.current !== scope) return;
      agent.addMessage({ id: `interjection:${receipt.interjectionId}`, role: "user", content: text });
      clearDraft(inputDraftRevision);
      setRunningReplyAck(runningReplyAckCopy(text));
    } catch (error) {
      if (!mounted.current || currentScope.current !== scope) return;
      const code = classifyInterjectFailure(error);
      setError(code ? INTERJECT_FAILURE_COPY[code] : INTERJECT_UNKNOWN_FAILURE_COPY);
    } finally { if (mounted.current && currentScope.current === scope) { sending.current = false; setInterjectPending(false); } }
  }, [inputDraft, inputDraftRevision, run.runId, run.status, sessionToken, agent, clearDraft, setError, threadId, canWrite, scope, localQueue, localDelivery]);
  React.useEffect(() => {
    if (!canWrite || loadedStorageKey !== storageKey || !queue.length || delivering || interjectPending || sending.current || queuedFailed) return;
    if (localQueue && !localQueue.ready) return;
    const entry = queue[0]!;
    sending.current = true;
    setDelivering(entry.id);
    const delivery = localQueue ? localQueue.send(entry.text, entry.id) : enqueue(entry.text, { clientMessageId: entry.id });
    void delivery.then((ok) => {
      // A POST can discover SQLite before the initial GET. Keep this entry for
      // local delivery once the active turn finishes, with its original id.
      if (!mounted.current || currentScope.current !== scope || ok === "local") return;
      if (ok) setQueues((previous) => ({ ...previous, [threadId]: (previous[threadId] ?? []).filter((item) => item.id !== entry.id) }));
      else setFailedThreads((previous) => ({ ...previous, [threadId]: true }));
    }).catch(() => { if (mounted.current && currentScope.current === scope) setFailedThreads((previous) => ({ ...previous, [threadId]: true })); })
      .finally(() => { if (mounted.current && currentScope.current === scope) { sending.current = false; setDelivering(null); } });
  }, [queue, enqueue, delivering, interjectPending, queuedFailed, threadId, canWrite, scope, loadedStorageKey, storageKey, localQueue]);
  React.useEffect(() => {
    sending.current = false; setDelivering(null); setInterjectPending(false); setRunningReplyAck(null);
  }, [scope]);
  React.useEffect(() => {
    if (runningReplyAck === null) return;
    const timer = window.setTimeout(() => setRunningReplyAck(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [runningReplyAck]);
  // A local send lasts for the entire turn. Freeze any in-flight entry until ACK.
  const pending = delivering ? queue.filter((entry) => entry.id !== delivering) : queue;
  return {
    queuedReplies: pending,
    queuedFailed,
    retryQueuedReply: () => setFailedThreads((previous) => ({ ...previous, [threadId]: false })),
    cancelQueuedReply: (id: string) => {
      if (!pending.some((entry) => entry.id === id)) return;
      setQueues((previous) => ({
        ...previous, [threadId]: (previous[threadId] ?? []).filter((entry) => entry.id !== id),
      }));
      if (pending.length === 1) setFailedThreads((previous) => ({ ...previous, [threadId]: false }));
    },
    moveQueuedReply: (id: string, direction: -1 | 1) => {
      if (id === delivering) return;
      setQueues((previous) => {
        const entries = [...(previous[threadId] ?? [])];
        const index = entries.findIndex((item) => item.id === id);
        const target = index + direction;
        const neighbor = entries[target];
        if (index < 0 || !neighbor || neighbor.id === delivering) return previous;
        entries[target] = entries[index]!;
        entries[index] = neighbor;
        return { ...previous, [threadId]: entries };
      });
    },
    runningReplyAck, interjectPending: interjectPending || (!!delivering && !localDelivery), sendWhileRunning,
  };
}
