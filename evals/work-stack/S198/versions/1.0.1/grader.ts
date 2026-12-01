export const GRADER_VERSION = "s198-synthetic-cycle-1";
export const ASSERTION_KINDS = ["eq"];

export function grade(
  assertions: readonly { kind: string; spec: { path: string; value: unknown } }[],
  output: Record<string, unknown>,
) {
  for (const assertion of assertions) {
    if (assertion.kind !== "eq") throw new Error(`Unsupported assertion: ${assertion.kind}`);
    const { path, value } = assertion.spec;
    if (JSON.stringify(output?.[path]) !== JSON.stringify(value)) {
      return { outcome: "fail" as const, reason: `Unexpected ${path}` };
    }
  }
  return { outcome: "pass" as const, reason: null };
}
