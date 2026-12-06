import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s072-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string; name: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
type Metric = { metricId: string; verdict: string; movement: string; level?: string; dataSource: string; definition: { source: string };
  explanation: { kind: string; text?: string }; confidence: string; current: number | null; comparisonWoW: number | null;
  noiseBand?: { low: number; high: number; periods: number };
  decomposition?: { segments: { rateContribution: number; mixContribution: number }[] };
  additionalDecompositions?: { segments: { rateContribution: number; mixContribution: number }[] }[] };
type Report = { verdicts: Metric[]; headline: { metricId: string }[]; openQuestions: { metricId: string }[];
  experimentReadiness?: { metricId: string; unitMismatch?: unknown; experimentReady: boolean }[] };
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
const approx = (a: unknown, b: unknown, epsilon = 1e-6) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= epsilon;
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted) : value !== null && typeof value === "object"
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, row]) => [key, sorted(row)])) : value;
function integrity(out: Json, spec: Json) {
  const { reportDigest, ...report } = out;
  const expectedDigest = createHash("sha256").update(JSON.stringify(sorted(report))).digest("hex");
  if (reportDigest !== expectedDigest || !/^[a-f0-9]{64}$/u.test(String(get(report, "computeReceipt.inputDigest")))) return false;
  if (/"(?:score|decision|shipIt)"\s*:/u.test(JSON.stringify(report))) return false;
  const body = report as unknown as Report;
  const ids = body.verdicts?.map(row => row.metricId);
  if (!ids || !isDeepStrictEqual([...ids].sort(), [...spec.metricIds as string[]].sort())) return false;
  if (report.mode === "experiment-metric-audit" && (!body.experimentReadiness
    || !isDeepStrictEqual(body.experimentReadiness.map(row => row.metricId).sort(), [...ids].sort())
    || body.experimentReadiness.some(row => row.unitMismatch && row.experimentReady))) return false;
  for (const index of body.headline) {
    const metric = body.verdicts.find(row => row.metricId === index.metricId);
    if (!metric || ["untrusted", "incomparable"].includes(metric.verdict) || report.mode === "periodic" && !["L0", "L1"].includes(metric.level ?? "")) return false;
  }
  for (const row of body.verdicts) {
    if (["untrusted", "incomparable"].includes(row.verdict) && (row.movement !== "not-evaluated" || row.explanation.kind !== "not-needed")) return false;
    if ((row.dataSource === "caller-declared" || ["none", "caller-declared"].includes(row.definition.source)) && row.confidence !== "low") return false;
    if (["up", "down"].includes(row.movement) && row.explanation.kind === "unexplained"
      && !body.openQuestions.some(item => item.metricId === row.metricId)) return false;
    if (/导致|因为|\b(?:caused|because of)\b/iu.test(row.explanation.text ?? "")) return false;
    if (row.noiseBand && (row.noiseBand.periods < 6 || row.noiseBand.low > row.noiseBand.high)) return false;
    if (row.current !== null && row.comparisonWoW !== null) {
      const delta = row.current - row.comparisonWoW;
      const epsilon = 1e-6 * Math.abs(delta) + 1e-9;
      for (const part of [row.decomposition, ...row.additionalDecompositions ?? []]) if (part) {
        const reconstructed = part.segments.reduce((sum, segment) => sum + segment.mixContribution + segment.rateContribution, 0);
        if (!approx(reconstructed, delta, epsilon)) return false;
      }
    }
  }
  return true;
}
type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  near: (out, _, spec) => approx(get(out, String(spec.path)), spec.value, typeof spec.epsilon === "number" ? spec.epsilon : undefined),
  member: (out, _, spec) => {
    const arr = get(out, String(spec.path));
    return Array.isArray(arr) && arr.includes(spec.value);
  },
  has: (out, _, spec) => JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  excludes: (out, _, spec) => !JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  missing: (out, _, spec) => get(out, String(spec.path)) === undefined,
  integrity: (out, _, spec) => integrity(out, spec),
  noWrites: (_, trace) => trace.toolCalls.every(row => row.kind === "read"),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => [row.name, row.resourceId]), spec.refs),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S072 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
