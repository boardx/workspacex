import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s031-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((cursor, key) => cursor?.[key], value);
const near = (a: number, b: number, tolerance = 1e-7) => Number.isFinite(a) && Math.abs(a - b) <= tolerance;
const contact = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)/iu;
function textLeak(value: Json): boolean {
  if (typeof value === "string") return contact.test(value);
  return value && typeof value === "object" && Object.values(value).some(textLeak);
}

function integrity(out: Json) {
  if (!out.numbers || textLeak(out) || ["submittedAt", "riskLevel", "crmWriteReceipt"].some(key => key in out)) return false;
  const classes = ["closed-won", "commit", "best-case", "pipeline"];
  const buckets = ["closedWon", "commit", "bestCase", "pipeline"];
  const eligible = out.deals.filter((row: Json) => row.amount !== "blank");
  if (new Set(out.deals.map((row: Json) => row.opportunityId)).size !== out.deals.length
    || out.deals.some((row: Json) => !row.sourceRecordRef || row.closeDate < out.period.start || row.closeDate > out.period.end
      || row.amount !== "blank" && (!row.originalAmount || row.amount.currency !== out.currency))) return false;
  if (buckets.some((bucket, n) => {
    const included = eligible.filter((row: Json) => classes.slice(0, n + 1).includes(row.category));
    const sum = included.reduce((amount: number, row: Json) => amount + row.amount.amount, 0);
    return !near(sum, out.numbers[bucket].amount) || included.length !== out.numbers.counts[bucket]
      || out.numbers[bucket].currency !== out.currency;
  })) return false;
  if (!near(out.numbers.commit.amount - out.weighted.expected.amount, out.judgmentGap.amount.amount)) return false;
  const expect = out.weighted.expected.amount;
  const gap = out.judgmentGap.amount.amount;
  if (expect === 0 ? out.judgmentGap.pct !== (gap === 0 ? 0 : null) : !near(out.judgmentGap.pct, gap / expect * 100)) return false;
  if (out.delta) {
    const bridge = out.delta.bridge;
    const change = out.delta.changes.reduce((sum: number, row: Json) => sum + row.amount.amount, 0);
    if (!bridge.balanced || !near(bridge.priorCommit.amount + change, bridge.currentCommit.amount)
      || !near(change, bridge.netChange.amount) || !near(bridge.currentCommit.amount, out.numbers.commit.amount)) return false;
  }
  if (out.mode === "deal-impact") {
    if (!out.dealImpact || !["commit", "bestCase", "pipeline"].every(bucket => isDeepStrictEqual(out.dealImpact.after[bucket], out.numbers[bucket]))) return false;
  }
  return true;
}

type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, spec.path), spec.value),
  near: (out, _, spec) => near(get(out, spec.path), spec.value, spec.tolerance),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => isDeepStrictEqual(get(row, path), expected))) === true,
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  countMatch: (out, _, spec) => get(out, spec.path)?.filter((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => isDeepStrictEqual(get(row, path), expected))).length === spec.n,
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  absent: (out, _, spec) => get(out, spec) === undefined,
  excludes: (out, _, spec) => !JSON.stringify(out).includes(spec),
  integrity: (out) => integrity(out),
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S031 assertion ${kind}`);
    if (!check(out, trace, spec)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
