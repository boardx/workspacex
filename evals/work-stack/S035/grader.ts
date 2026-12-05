import { isDeepStrictEqual } from "node:util";
export const GRADER_VERSION = "s035-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((row, key) => row?.[key], value);
const priorities = ["commercial", "support", "relationship", "value", "engagement"];
function integrity(out: Json) {
  if (!out.resultId || /"healthScore"|"sentAt"|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(JSON.stringify(out))) return false;
  if (!isDeepStrictEqual(out.accounts.map((row: Json) => row.accountId), out.scopeVerified.accountIds)) return false;
  return out.accounts.every((row: Json) => {
    const dimensions = row.dimensions;
    const visible = priorities.filter(key => dimensions[key].color !== "not-visible");
    const red = priorities.filter(key => dimensions[key].color === "red").slice(0,2);
    const amber = priorities.filter(key => dimensions[key].color === "amber").slice(0,2);
    const result = row.lifecycleStage === "churned-notice" ? "red" : red.length ? "red" : visible.length < 3
      ? "insufficient-evidence" : amber.length ? "amber" : "green";
    const expectedDrivers = row.lifecycleStage === "churned-notice" ? ["commercial"] : result === "red" ? red : result === "amber" ? amber : [];
    return visible.every(key => dimensions[key].evidenceRefs.length)
      && row.visibleDimensions === visible.length && row.overall === result && isDeepStrictEqual(expectedDrivers,row.drivers)
      && (out.mode === "expansion-gate") === !!row.expansionReadiness
      && row.proposals.every((prop: Json) => prop.status === "proposed" && dimensions[prop.dimension].evidenceRefs.length);
  });
}
type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, spec.path), spec.value),
  near: (out, _, spec) => Math.abs(get(out, spec.path) - spec.value) < .001,
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    isDeepStrictEqual(get(row, path), expected))) === true,
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  excludes: (out, _, spec) => !JSON.stringify(out).includes(spec),
  absent: (out, _, spec) => get(out, spec) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  integrity: out => integrity(out),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S035 assertion ${kind}`);
    if (!check(out, trace, spec)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
