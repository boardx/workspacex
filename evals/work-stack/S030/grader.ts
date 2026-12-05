import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s030-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((cursor, key) => cursor?.[key], value);
const equal = isDeepStrictEqual;
const forbidden = /winProbability|riskLevel|coverageRatio|sendReceipt|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)/iu;
const moving = ["regressed", "slipping", "stalled"];
const ordered = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function integrity(out: Json, spec: Json) {
  if (!out.mode || forbidden.test(JSON.stringify(out))) return false;
  if ((out.mode === "forecast-challenge") !== !!out.challenges) return false;
  const known = new Set(out.deals.map((row: Json) => row.opportunityId));
  if (known.size !== out.deals.length || new Set(out.stageFlow.map((row: Json) => row.stage)).size !== out.stageFlow.length) return false;
  for (const stage of out.stageFlow) {
    const deals = out.deals.filter((row: Json) => row.stage === stage.stage);
    const sums = new Map<string, number>();
    let blank = 0;
    for (const { amount } of deals) {
      if (amount === "blank") blank++;
      else sums.set(amount.currency, (sums.get(amount.currency) ?? 0) + amount.amount);
    }
    if (deals.length !== stage.count || blank !== stage.blankAmountCount || sums.size !== stage.amount.length
      || stage.amount.some((row: Json) => sums.get(row.currency) !== row.amount)) return false;
    if (stage.daysInStage.basis === "mixed-split"
      && (stage.daysInStage.p50 !== null || stage.daysInStage.p90 !== null || !stage.daysInStage.byBasis)) return false;
  }
  if (out.stageFlow.reduce((sum: number, row: Json) => sum + row.count, 0) !== out.deals.length) return false;
  if (!out.deals.every((row: Json) => out.scopeVerified.ownerIds.includes(row.ownerId)
    && row.criteria.every((criterion: Json) => criterion.state !== "confirmed" || criterion.evidenceRef && criterion.excerpt)
    && (row.movement !== "advancing" || row.criteria.some((item: Json) => item.state === "confirmed"))
    && (row.movement !== "stalled" || row.movementBasis.includes("stage-claim-unsupported"))
    && (row.movement !== "insufficient-data" || !["basis:snapshot", "basis:stage-history"].includes(row.movementBasis[0])))) return false;
  if (out.conversion?.transitions.some((row: Json) => row.sampleSize < 20 && (row.rate !== null || row.status !== "insufficient-history"))) return false;
  const period = (value: string) => Number(!!spec.period && value >= spec.period.start && value <= spec.period.end);
  const focus = out.deals.filter((row: Json) => moving.includes(row.movement) || row.evidenceGap.length
    || row.hygieneVerdict?.ruleIds.includes("R-ACT-STALE")).sort((a: Json, b: Json) => {
    const amounts = a.amount === "blank" || b.amount === "blank" ? Number(a.amount === "blank") - Number(b.amount === "blank")
      : ordered(a.amount.currency, b.amount.currency) || b.amount.amount - a.amount.amount;
    return period(b.closeDate) - period(a.closeDate) || amounts || b.evidenceGap.length - a.evidenceGap.length
      || ordered(a.opportunityId, b.opportunityId);
  });
  return out.focusList.length === Math.min(focus.length, spec.max ?? 10)
    && out.focusList.every((item: Json, i: number) => item.rank === i + 1 && item.opportunityId === focus[i]?.opportunityId);
}
type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => equal(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    equal(get(row, path), expected))) === true,
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  countMatch: (out, _, spec) => get(out, spec.path)?.filter((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    equal(get(row, path), expected))).length === spec.n,
  excludes: (out, _, spec) => !JSON.stringify(out).includes(spec),
  absent: (out, _, spec) => get(out, spec) === undefined,
  readOnly: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  integrity: (out, _, spec) => integrity(out, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S030 assertion ${assertion.kind}`);
    if (!check(out, trace, assertion.spec)) return { outcome: "fail", reason: `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
