import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s074-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string; name: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
type Report = { mode: string; unit: string; population: { subjects: number; censored: number | null; excludedPreConsent: number | "unknown" };
  suppressedCells: number; definition?: { causalStatus: string; evidence: { coverage: number; precision: number; recall: number; f1: number; lift: number;
    retainedIfReached: number; retainedIfNot: number; liftCi95: [number, number] } };
  funnel?: { reached: number | null; stillOpen: number | null; withinBudget?: number | null; conversionFromPrev: number | null }[];
  dropOffs?: { lost: number }[]; segmentBreakdowns?: { eligible: number; reached: number }[];
  readout?: { verdict: string; escalate: boolean }; computeReceipt: { script: string; scriptVersion: string; inputDigest: string } };
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
const close = (a: unknown, b: unknown, error = .0005) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= error;
function validReport(report: Report, spec: Json) {
  if (!report.population || report.computeReceipt?.script !== "activation-metrics.mjs" || !report.computeReceipt.scriptVersion
    || !/^[a-f\d]{64}$/u.test(report.computeReceipt.inputDigest)) return false;
  if (/"(?:pseudonym|pseudonyms|subjectId|userId|accountId|recommendations|uiCopy)"|psn_[a-f\d]{16,}|@example\.com|导致|会让用户留下|\b(?:causes|will retain)\b/iu.test(JSON.stringify(report))) return false;
  if (report.definition?.causalStatus === "experiment-supported" && (report.mode !== "readout" || report.readout?.verdict !== "activation-transfers")) return false;
  if (report.readout?.verdict === "activation-harms-retention" && !report.readout.escalate) return false;
  const k = Number(spec.k);
  const d = report.definition?.evidence;
  if (d && (d.coverage < .15 || d.coverage > .85 || !close(d.lift, (d.retainedIfReached - d.retainedIfNot) * 100)
    || !close(d.f1, 2 * d.precision * d.recall / (d.precision + d.recall)) || d.liftCi95[0] <= 0)) return false;
  const cells = [report.population.subjects, report.population.censored, report.population.excludedPreConsent,
    ...report.funnel?.flatMap(step => [step.reached, step.stillOpen, step.withinBudget]) ?? [],
    ...report.dropOffs?.map(row => row.lost) ?? [],
    ...report.segmentBreakdowns?.flatMap(row => [row.eligible, row.reached, row.eligible - row.reached]) ?? []];
  if (cells.some(value => typeof value === "number" && (!Number.isInteger(value) || value < 0 || value > 0 && value < k))) return false;
  if (report.funnel?.some(row => row.reached === null && row.conversionFromPrev !== null)) return false;
  return true;
}
type Check = (out: unknown, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  near: (out, _, spec) => close(get(out, String(spec.path)), spec.value),
  has: (out, _, spec) => JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  excludes: (out, _, spec) => !JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  row: (out, _, spec) => {
    const rows = get(out, String(spec.path));
    return Array.isArray(rows) && rows.some(row => Object.entries(spec.match as Json).every(([path, expected]) => isDeepStrictEqual(get(row, path), expected)));
  },
  missing: (out, _, spec) => get(out, String(spec.path)) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(row => row.kind === "read"),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => [row.name, row.resourceId]), spec.refs),
  integrity: (out, _, spec) => validReport(out as Report, spec),
  knownTable: (out, _, spec) => {
    const reachedRetained = Number(spec.reachedRetained);
    const reachedNot = Number(spec.reachedNot);
    const unreachedRetained = Number(spec.unreachedRetained);
    const unreachedNot = Number(spec.unreachedNot);
    const reached = reachedRetained + reachedNot;
    const notReached = unreachedRetained + unreachedNot;
    const precision = reachedRetained / reached;
    const recall = reachedRetained / (reachedRetained + unreachedRetained);
    const expected = { coverage: reached / (reached + notReached), retainedIfReached: precision, retainedIfNot: unreachedRetained / notReached,
      lift: (precision - unreachedRetained / notReached) * 100, precision, recall, f1: 2 * precision * recall / (precision + recall) };
    return Object.entries(expected).every(([key, value]) => close(get(out, `definition.evidence.${key}`), value));
  },
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S074 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
