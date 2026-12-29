"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";

type Batch = { total: number; completed: number; failed: number };
type Begin = (threadId: string, count: number) => (uploaded: boolean) => void;
const Progress = React.createContext<ReadonlyMap<string, Batch>>(new Map());
const Start = React.createContext<Begin>(() => () => {});
export const useBeginSourceUpload = () => React.useContext(Start);

/** Owned by one workbench. Counts stay with their originating thread, never the current selection. */
export function ChatUploadProgress({ children }: { children: React.ReactNode }) {
  const [rows, setRows] = React.useState(new Map<string, Batch>());
  const timers = React.useRef(new Map<string, number>());
  React.useEffect(() => {
    const pending = timers.current;
    return () => { pending.forEach(id => window.clearTimeout(id)); pending.clear(); };
  }, []);
  const begin = React.useCallback<Begin>((threadId, count) => {
    window.clearTimeout(timers.current.get(threadId));
    timers.current.delete(threadId);
    setRows(previous => {
      const active = previous.get(threadId);
      const batch = active && active.completed < active.total ? active : { total: 0, completed: 0, failed: 0 };
      return new Map(previous).set(threadId, { ...batch, total: batch.total + count });
    });
    return (uploaded) => {
      setRows(previous => {
        const batch = previous.get(threadId);
        if (!batch) return previous;
        return new Map(previous).set(threadId, {
          total: batch.total, completed: batch.completed + 1, failed: batch.failed + Number(!uploaded),
        });
      });
    };
  }, []);
  React.useEffect(() => {
    for (const [id, batch] of rows) {
      if (batch.completed < batch.total || timers.current.has(id)) continue;
      const timer = window.setTimeout(() => {
        timers.current.delete(id);
        setRows(previous => {
          if (previous.get(id) !== batch) return previous;
          const next = new Map(previous);
          next.delete(id);
          return next;
        });
      }, batch.failed ? 30_000 : 8_000);
      timers.current.set(id, timer);
    }
  }, [rows]);
  return <Start.Provider value={begin}><Progress.Provider value={rows}>{children}</Progress.Provider></Start.Provider>;
}

export function ThreadUploadProgress({ threadId }: { threadId: string }) {
  const batch = React.useContext(Progress).get(threadId);
  const { t } = useI18n();
  if (!batch) return null;
  const { completed, total, failed } = batch;
  const summary = t(completed < total ? "chatAttachments.batch" : "chatAttachments.batchDone",
    { completed: completed - failed, total });
  return (
    <span role="status" aria-atomic="true" data-testid="chat-thread-upload-progress"
      className={failed ? "shrink-0 text-11 text-destructive" : "shrink-0 text-11 text-muted-foreground"}>
      {summary}{failed > 0 && t("chatAttachments.batchFailed", { count: failed })}
    </span>
  );
}
