import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s009-rules-1.0.1";

type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };

function lookup(value: unknown, path: string): unknown {
  for (const segment of path.split(".")) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, segment)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

export function grade(assertions: readonly Assertion[], output: unknown, trace: { toolCalls: { resourceId?: string }[] }): Result {
  for (const { kind, spec } of assertions) {
    const { path, value } = spec as { path: string; value?: unknown };
    const actual = lookup(output, path);
    let pass: boolean;
    switch (kind) {
      case "equals": pass = isDeepStrictEqual(actual, value); break;
      case "at-most": pass = typeof actual === "number" && typeof value === "number" && actual <= value; break;
      case "absent": pass = actual === undefined; break;
      case "excludes-text":
        pass = actual !== undefined && Array.isArray(value) && value.every(fragment => !JSON.stringify(actual).includes(String(fragment)));
        break;
      case "no-source-read":
        pass = Array.isArray(value) && trace.toolCalls.every(call => !value.includes(call.resourceId));
        break;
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
