import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s188-synthetic-draft-1";

export function grade(assertions: readonly { kind: string; spec?: unknown }[], output: unknown) {
  for (const assertion of assertions) {
    if (assertion.kind !== "exactDraft") throw new Error(`Unknown assertion: ${assertion.kind}`);
    if (!isDeepStrictEqual(output, assertion.spec)) {
      return { outcome: "fail", reason: "Draft differs from the bounded expected result" } as const;
    }
  }
  return { outcome: "pass", reason: null } as const;
}
