import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s075-rules-1.0.0";
type Json = Record<string, unknown>;
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string; name: string; resourceId?: string }[] };
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
const rows = (value: unknown, path: string): Json[] => {
  const result = get(value, path);
  return Array.isArray(result) ? result : [];
};
const matches = (row: unknown, spec: Json) => Object.entries(spec).every(([path, expected]) => isDeepStrictEqual(get(row, path), expected));
type Check = (out: unknown, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  exact: (out, _, spec) => isDeepStrictEqual(out, spec.value),
  near: (out, _, spec) => {
    const value = get(out, String(spec.path));
    return typeof value === "number" && Math.abs(value - Number(spec.value)) < Number(spec.within);
  },
  row: (out, _, spec) => rows(out, String(spec.path)).some(row => matches(row, spec.match as Json)),
  absentRow: (out, _, spec) => !rows(out, String(spec.path)).some(row => matches(row, spec.match as Json)),
  has: (out, _, spec) => JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  excludes: (out, _, spec) => !JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => [row.name, row.resourceId]), spec.refs),
  readOnly: (_, trace) => trace.toolCalls.every(row => row.kind === "read"),
  integrity: (out, _, spec) => {
    const findings = rows(out, "findings");
    const issues = [...findings, ...rows(out, "deferred")];
    return new Set(issues.map(row => row.findingId)).size === issues.length
      && findings.every(row => Number(row.severity) >= Number(spec.minimum))
      && issues.every(row => (row.evidenceKind === "measured") === ("measurement" in row))
      && !/(?:用户|店长|客户)会觉得|users will feel/iu.test(JSON.stringify(issues))
      && !("overallScore" in (out as Json));
  },
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S075 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
