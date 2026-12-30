import type { ExecutionEvent } from "@repo/contracts/execution-journal";

export function recordTurnPhase(phase: "submit" | "accept" | "first-text" | "queue" | "complete", start: number) {
  const name = "chat.turn." + phase;
  try {
    if (performance.getEntriesByName(name, "measure").length >= 100) performance.clearMeasures(name);
    performance.measure(name, { start, end: performance.now() });
  } catch { /* Older WebViews may not support the User Timing options overload. */ }
}

/** Browser User Timing, measured locally. No message text, thread or user identifiers.
 * Queue time is only knowable if the server actually reports a queued transition.
 * Keep dispatch-to-running separate from that interval (it also includes transport).
 */
export function trackTurnTiming(submitted: number) {
  let dispatched: number | undefined;
  let firstText = false;
  let running = false;
  let terminal: string | undefined;
  let runId: string | undefined;
  // For non-streaming replies the journal can finish before AG-UI sends
  // its first content frame. Only that same successful run may still sample.
  function first(delta: string, sourceRunId: string | null) {
    if (dispatched === undefined || (runId && runId !== sourceRunId)) return;
    if (terminal && terminal !== "succeeded") return;
    if (!firstText && delta.trim()) {
      firstText = true;
      recordTurnPhase("first-text", submitted);
    }
  }
  return {
    dispatch() {
      dispatched = performance.now();
      recordTurnPhase("submit", submitted);
    },
    first,
    event(event: ExecutionEvent) {
      if (dispatched === undefined || (runId && runId !== event.runId)) return;
      runId = event.runId;
      if (event.kind === "text_delta") first(event.delta, event.runId);
      if (terminal || event.kind !== "status") return;
      if (event.status === "running" && !running) {
        running = true;
        recordTurnPhase("accept", dispatched);
      }
      if (["succeeded", "failed", "cancelled"].includes(event.status)) {
        terminal = event.status;
        recordTurnPhase("complete", submitted);
      }
    },
  };
}
