/** Developer-authored deterministic draft grader for the bounded synthetic candidate. */
export const GRADER_VERSION = "s162-synthetic-sum-1";

export function grade(assertions: readonly { kind: string; spec?: unknown }[], raw: unknown) {
  if (typeof raw !== "object" || raw === null) return { outcome: "fail" as const, reason: "Output must be an object" };
  const output = raw as Record<string, unknown>;
  for (const { kind, spec } of assertions) {
    if (kind !== "handoff" && kind !== "decompositionChecks" && kind !== "definitionRequests") {
      throw new Error(`Unknown S162 assertion: ${kind}`);
    }
    if (JSON.stringify(output[kind]) !== JSON.stringify(spec)) {
      return { outcome: "fail" as const, reason: `${kind} differs from the declared expectation` };
    }
  }
  return { outcome: "pass" as const, reason: null };
}
