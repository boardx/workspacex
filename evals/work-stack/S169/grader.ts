import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s169-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };

function at(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => {
    if (!node || typeof node !== "object" || !Object.hasOwn(node, key)) return undefined;
    return (node as Record<string, unknown>)[key];
  }, value);
}

export function grade(assertions: readonly Assertion[], output: unknown): Result {
  for (const { kind, spec } of assertions) {
    const rule = spec as { path: string; value?: unknown; low?: number; high?: number; fragments?: string[] };
    const actual = at(output, rule.path);
    let pass: boolean;
    switch (kind) {
      case "equals": pass = isDeepStrictEqual(actual, rule.value); break;
      case "count": pass = Array.isArray(actual) && actual.length === rule.value; break;
      case "excludes-text": pass = actual !== undefined && rule.fragments !== undefined
        && rule.fragments.every(fragment => !JSON.stringify(actual).toLowerCase().includes(fragment.toLowerCase())); break;
      case "absent": pass = actual === undefined; break;
      default: throw new Error(`Unsupported assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${rule.path}` };
  }
  return { outcome: "pass", reason: null };
}
