import { isDeepStrictEqual } from "node:util";
export const GRADER_VERSION = "s032-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((row, key) => row?.[key], value);
const privateText = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|"riskLevel"|"sentAt"/iu;
function integrity(out: Json, spec: Json) {
  if (!out.planId || privateText.test(JSON.stringify(out))) return false;
  const ids = out.rows.map((row: Json) => row.rowId);
  if (new Set(ids).size !== ids.length || !isDeepStrictEqual(ids, out.views.internalView)) return false;
  if (!isDeepStrictEqual(out.views.customerShareableView, out.rows.filter((row: Json) =>
    row.visibility === "customer-shareable").map((row: Json) => row.rowId))) return false;
  const refs = new Set(spec.refs);
  if (out.rows.some((row: Json, i: number) => row.dependsOn.some((id: string) => !ids.slice(0, i).includes(id))
    || row.evidenceRefs.some((id: string) => !refs.has(id))
    || row.status === "done" && (!row.completionEvidenceRef || !refs.has(row.completionEvidenceRef))
    || row.owner.side === "customer" && !row.owner.contactRef
      && (!row.owner.ownerUnnamed || row.status !== "done" && !out.championAsks.some((item: Json) => item.rowId === row.rowId)))) return false;
  if (out.criticalPath.some((id: string) => !ids.includes(id))) return false;
  if ((out.feasibility === "infeasible") !== !!out.blockingRows.length
    || (out.feasibility === "infeasible") !== out.crmChangeProposals.some((item: Json) => item.field === "closeDate")) return false;
  if (out.feasibility === "indeterminate" && (out.earliestCredibleSignDate !== null || !out.indeterminateRows.length)) return false;
  if (out.mode === "refresh" && out.businessCase) return false;
  return !out.businessCase?.sections.some((section: Json) => section.points.some((row: Json) =>
    !row.evidenceRefs.length && row.status !== "to-validate" || row.evidenceRefs.some((id: string) => !refs.has(id))));
}
type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    isDeepStrictEqual(get(row, path), expected))) === true,
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  excludes: (out, _, spec) => !JSON.stringify(out).includes(spec),
  absent: (out, _, spec) => get(out, spec) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  integrity: (out, _, spec) => integrity(out, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S032 assertion ${kind}`);
    if (!check(out, trace, spec)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
