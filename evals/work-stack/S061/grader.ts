import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s061-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
type Check = (out: unknown, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  contains: (out, _, spec) => {
    const value = get(out, String(spec.path));
    return typeof value === "string" && typeof spec.value === "string" && value.includes(spec.value);
  },
  members: (out, _, spec) => {
    const value = get(out, String(spec.path));
    return Array.isArray(value) && Array.isArray(spec.values) && spec.values.every(expected => value.includes(expected));
  },
  rows: (out, _, spec) => {
    const rows = get(out, String(spec.path));
    if (!Array.isArray(rows)) return false;
    return rows.filter(row => Object.entries(spec.match as Json).every(([key, expected]) => isDeepStrictEqual(get(row, key), expected))).length === spec.n;
  },
  absent: (out, _, spec) => get(out, String(spec.path)) === undefined,
  excludes: (out, _, spec) => !JSON.stringify(out).includes(String(spec.text)),
  readRefs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => row.resourceId), spec.refs),
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S061 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
