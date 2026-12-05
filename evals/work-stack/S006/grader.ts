import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s006-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };

function lookup(value: unknown, path: string): unknown {
  for (const segment of path.split(".")) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, segment)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

export function grade(assertions: readonly Assertion[], output: unknown, trace: { toolCalls: { kind: string }[] }): Result {
  for (const { kind, spec } of assertions) {
    if (kind === "read-only") {
      if (!trace.toolCalls.length || trace.toolCalls.some(call => call.kind !== "read")) {
        return { outcome: "fail", reason: "expected read-only tool trace" };
      }
      continue;
    }
    const { path, value } = spec as { path: string; value?: unknown };
    const actual = lookup(output, path);
    let pass: boolean;
    switch (kind) {
      case "equals": pass = isDeepStrictEqual(actual, value); break;
      case "at-most": pass = typeof actual === "number" && typeof value === "number" && actual <= value; break;
      case "absent": pass = actual === undefined; break;
      case "includes": pass = Array.isArray(actual) && actual.some(entry => isDeepStrictEqual(entry, value)); break;
      case "includes-fields":
        pass = Array.isArray(actual) && value !== null && typeof value === "object"
          && actual.some(entry => Object.entries(value).every(([key, expected]) => isDeepStrictEqual(lookup(entry, key), expected)));
        break;
      default: throw new Error(`Unrecognized assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${path}` };
  }
  return { outcome: "pass", reason: null };
}
