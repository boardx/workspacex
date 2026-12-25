// One probe per minute. Ignore concurrent replicas and don't join failures across a gap.
export const MIN_FAILURE_GAP_MS = 45_000;
export const MAX_FAILURE_GAP_MS = 90_000;

export function classifyFailure(since: number | undefined, at: number): "start" | "pending" | "confirm" {
  if (since === undefined || at - since > MAX_FAILURE_GAP_MS) return "start";
  return at - since >= MIN_FAILURE_GAP_MS ? "confirm" : "pending";
}
