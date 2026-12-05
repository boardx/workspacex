import { isDeepStrictEqual } from "node:util";
export const GRADER_VERSION = "s033-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((row, key) => row?.[key], value);
const nearly = (a: number, b: number) => Number.isFinite(a) && Math.abs(a - b) < 0.000001;
const day = 86_400_000;
const tiers = { "at-risk": "atRisk", "needs-attention": "needsAttention", "on-track": "onTrack", "insufficient-evidence": "insufficientEvidence" };
function integrity(out: Json) {
  if (!out.renewals || /"commitTotal"|"bestCase"|"winRate"|"sentAt"|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(JSON.stringify(out))) return false;
  for (const [i, row] of out.renewals.entries()) {
    if (i && row.actionBy < out.renewals[i - 1].actionBy || row.daysToActionBy !== (Date.parse(row.actionBy) - Date.parse(out.asOf)) / day) return false;
    if (new Set(row.signals.map((s: Json) => s.kind)).size !== row.signals.length) return false;
    if (["at-risk", "needs-attention"].includes(row.verdict) && !row.verdictTriggers.length) return false;
    if (!row.verdictTriggers.every((kind: string) => row.signals.some((s: Json) =>
      s.kind === kind && s.state === "present" && s.evidenceRef && s.observedAt))) return false;
    if (row.verdict === "on-track" && !row.signals.some((s: Json) => s.state === "absent" && s.evidenceRef)) return false;
    if (row.nextAction && row.nextAction.dueBy > (row.actionBy < out.asOf ? out.asOf : row.actionBy)) return false;
  }
  for (const [verdict, key] of Object.entries(tiers)) {
    const rows = out.renewals.filter((row: Json) => row.verdict === verdict);
    const expected = rows.reduce((sum: number, row: Json) => sum + (row.amount === "blank" ? 0 : row.amount.amount), 0);
    if (out.tiers[key].count !== rows.length || !nearly(out.tiers[key].amount.amount, expected)) return false;
  }
  const scenario = out.grrFloorScenario;
  return scenario.label === "scenario-not-forecast" && (scenario.renewableArr.amount === 0
    ? scenario.grrFloor === null : nearly(scenario.grrFloor, (scenario.renewableArr.amount - scenario.atRiskArr.amount) / scenario.renewableArr.amount)
      && scenario.grrFloor >= 0 && scenario.grrFloor <= 1);
}
type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    isDeepStrictEqual(get(row, path), expected))) === true,
  every: (out, _, spec) => get(out, spec.path)?.length > 0 && get(out, spec.path).every((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => isDeepStrictEqual(get(row, path), expected))),
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  near: (out, _, spec) => nearly(get(out, spec.path), spec.value),
  excludes: (out, _, spec) => !JSON.stringify(out).includes(spec),
  absent: (out, _, spec) => get(out, spec) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  integrity,
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S033 assertion ${kind}`);
    if (!check(out, trace, spec)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
