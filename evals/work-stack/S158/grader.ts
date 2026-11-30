export const GRADER_VERSION = "s158-synthetic-recompute-1";

const fields = new Set([
  "status", "reason", "definitionRef", "snapshotRef", "snapshotSha256",
  "claimedValue", "recomputedValue", "difference",
]);

/** Developer evaluation oracle. Expectations come from the declared case data. */
export function grade(assertions: readonly { kind: string; spec?: unknown }[], raw: unknown) {
  if (typeof raw !== "object" || raw === null) {
    return { outcome: "fail" as const, reason: "Output must be an object" };
  }
  const output = raw as Record<string, unknown>;
  for (const { kind, spec } of assertions) {
    if (!fields.has(kind)) throw new Error(`Unknown S158 assertion: ${kind}`);
    if (spec === undefined || !Object.is(output[kind], spec)) {
      return { outcome: "fail" as const, reason: `${kind} differs from the declared expectation` };
    }
  }
  return { outcome: "pass" as const, reason: null };
}
