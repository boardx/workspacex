import * as React from "react";
import type { QueuedMessage } from "@repo/contracts/thread-message-queue";
import { recordTurnPhase } from "./turn-timing";

/** Observed wait (includes polling delay). Never count a historical dispatched item. */
export function useQueueTiming(items: readonly QueuedMessage[]) {
  const pending = React.useRef(new Map<string, number>());
  React.useEffect(() => {
    const next = new Map<string, number>();
    for (const item of items) {
      const start = pending.current.get(item.id);
      if (item.status === "pending") next.set(item.id, start ?? performance.now());
      if (item.status === "dispatched" && start !== undefined) recordTurnPhase("queue", start);
    }
    pending.current = next;
  }, [items]);
}
