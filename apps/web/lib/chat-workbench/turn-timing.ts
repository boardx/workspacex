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
  let terminal = false;
  let runId: string | undefined;
  function first(delta: string) {
    if (!terminal && !firstText && delta.trim()) {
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
      if (terminal || dispatched === undefined || (runId && runId !== event.runId)) return;
      runId = event.runId;
      if (event.kind === "text_delta") first(event.delta);
      if (event.kind !== "status") return;
      if (event.status === "running" && !running) {
        running = true;
        recordTurnPhase("accept", dispatched);
      }
      if (["succeeded", "failed", "cancelled"].includes(event.status)) {
        terminal = true;
        recordTurnPhase("complete", submitted);
      }
    },
  };
}
