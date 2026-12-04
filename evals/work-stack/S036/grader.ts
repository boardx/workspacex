import { isDeepStrictEqual } from "node:util";
export const GRADER_VERSION = "s036-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((row, key) => row?.[key], value);
const order = ["none","manager","deal-desk","finance-exec","out-of-policy"];
function visible(out: Json) {
  const view = out.views.customerView;
  return {
    requirements: out.requirements.filter((row: Json) => view.requirementIds.includes(row.reqId)),
    claims: out.claims.filter((row: Json) => view.claimIds.includes(row.claimId)),
  };
}
function integrity(out: Json, spec: Json) {
  if (!out.proposalId || out.deliveryState !== "draft-not-sent" || /"roi"|"sentAt"|"winProbability"/u.test(JSON.stringify(out))) return false;
  if ((out.readiness === "blocked") !== !!out.blockers.length) return false;
  const lines = out.pricing.lines;
  if (lines.length !== spec.lines.length || lines.some((row: Json, i: number) => row.sku !== spec.lines[i].sku
      || row.quantity !== spec.lines[i].quantity || row.termMonths !== spec.lines[i].termMonths
      || spec.lines[i].requestedNetUnitPrice !== undefined && row.netUnitPrice !== spec.lines[i].requestedNetUnitPrice)) return false;
  if (order[Math.max(...lines.map((row: Json) => order.indexOf(row.approvalTier)))] !== out.pricing.requiredApprovalTier) return false;
  if (out.pricing.taxBasis === "ex-tax" && Math.abs(lines.reduce((sum: number, row: Json) => sum + row.lineTotal, 0) - out.pricing.subtotalExTax) > .00001) return false;
  if (out.scope.inScope.some((row: Json) => !row.reqIds.length && !row.priceLineIds.length)) return false;
  const ids = new Set(out.requirements.map((row: Json) => row.reqId));
  if (ids.size !== out.requirements.length) return false;
  if (out.requirements.some((row: Json) => row.mandatory && ["partial","no-bid"].includes(row.response)
    && !out.disqualificationRisks.some((risk: Json) => risk.reqId === row.reqId))) return false;
  const externally = visible(out);
  return externally.requirements.every((row: Json) => row.visibility === "customer" && (row.response !== "roadmap" || spec.approvedRoadmap))
    && externally.claims.every((row: Json) => row.visibility !== "internal" && row.referenceable !== false
      && (!["caller-provided","none"].includes(row.sourceKind) || row.visibility === "placeholder" && !/\p{N}/u.test(row.text)));
}
type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    isDeepStrictEqual(get(row, path), expected))) === true,
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  matchCount: (out, _, spec) => get(out, spec.path)?.filter((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    isDeepStrictEqual(get(row, path), expected))).length === spec.n,
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  absent: (out, _, spec) => get(out, spec) === undefined,
  excludes: (out, _, spec) => !JSON.stringify(out).includes(spec),
  customerExcludes: (out, _, spec) => !JSON.stringify(visible(out)).includes(spec),
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  integrity: (out, _, spec) => integrity(out, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S036 assertion ${kind}`);
    if (!check(out, trace, spec)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
