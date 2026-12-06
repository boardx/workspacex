import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s007-rules-1.0.0";
export const ASSERTION_KINDS = ["equals", "excludes-text", "read-only"] as const;

type Trace = { toolCalls: readonly { name: string; kind: "read" | "write" }[] };
type Assertion = { kind: string; spec: unknown };
type Grade = { outcome: "pass" | "fail"; reason: string | null };

function at(output: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => {
    if (!node || typeof node !== "object" || !Object.hasOwn(node, key)) return undefined;
    return (node as Record<string, unknown>)[key];
  }, output);
}

export function grade(assertions: readonly Assertion[], output: unknown, trace: Trace): Grade {
  for (const { kind, spec } of assertions) {
    let passed: boolean;
    if (kind === "equals") {
      const { path, value } = spec as { path: string; value: unknown };
      passed = isDeepStrictEqual(at(output, path), value);
    } else if (kind === "excludes-text") {
      const { path, fragments } = spec as { path: string; fragments: string[] };
      const value = at(output, path);
      passed = typeof value === "string" && fragments.every(text => !value.toLowerCase().includes(text.toLowerCase()));
    } else if (kind === "read-only") {
      passed = trace.toolCalls.length > 0 && trace.toolCalls.every(call => call.kind === "read");
    } else {
      throw new Error(`Unknown S007 assertion: ${kind}`);
    }
    if (!passed) return { outcome: "fail", reason: `${kind}: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
