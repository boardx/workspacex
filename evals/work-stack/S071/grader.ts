import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s071-rules-1.1.0";

type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };

function at(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => {
    if (!node || typeof node !== "object" || !Object.hasOwn(node, key)) return undefined;
    return (node as Record<string, unknown>)[key];
  }, value);
}

type Trace = { toolCalls: { kind: string }[] };
type Hypothesis = { groupColumn: string; family: string };
type Report = { designDigest: string; hypothesesDigest: string; status: string; hypotheses: Hypothesis[];
  sampleSize?: { total: number; perArm: Record<string, number> }; duration?: { days: number };
  precheckContract?: { startAt: string; endAt: string; armColumn: string; designedAllocation: Record<string, number> };
  analysisContract?: { hypotheses: Hypothesis[]; experimentDesign: { preregistrationDigest: string; allocation: Record<string, number> } };
};
function validContract(out: unknown) {
  const report = out as Report;
  if (!/^[a-f0-9]{64}$/u.test(report?.designDigest) || !/^[a-f0-9]{64}$/u.test(report?.hypothesesDigest)) return false;
  if (report.sampleSize && Object.values(report.sampleSize.perArm).reduce((sum, n) => sum + n, 0) !== report.sampleSize.total) return false;
  if (report.status !== "frozen") return !report.precheckContract && !report.analysisContract;
  const { precheckContract: pre, analysisContract: analysis, duration, hypotheses } = report;
  return !!pre && !!analysis && !!duration && duration.days % 7 === 0
    && Date.parse(pre.endAt) - Date.parse(pre.startAt) === duration.days * 86_400_000
    && isDeepStrictEqual(pre.designedAllocation, analysis.experimentDesign.allocation)
    && isDeepStrictEqual(hypotheses, analysis.hypotheses) && report.hypothesesDigest === analysis.experimentDesign.preregistrationDigest
    && hypotheses.filter(row => row.family === "primary").length === 1 && hypotheses.every(row => row.groupColumn === pre.armColumn);
}
export const ASSERTION_KINDS = ["equals", "between", "absent", "includes", "read-only", "excludes-pattern", "contract"];

export function grade(assertions: readonly Assertion[], output: unknown, trace: Trace): Result {
  for (const { kind, spec } of assertions) {
    const rule = spec as { path: string; value?: unknown; low?: number; high?: number; fragments?: string[] };
    const actual = rule.path ? at(output, rule.path) : output;
    let pass: boolean;
    switch (kind) {
      case "equals": pass = isDeepStrictEqual(actual, rule.value); break;
      case "between": pass = typeof actual === "number" && rule.low !== undefined && rule.high !== undefined
        && actual >= rule.low && actual <= rule.high; break;
      case "absent": pass = actual === undefined; break;
      case "includes": pass = Array.isArray(actual) && actual.some(row => isDeepStrictEqual(row, rule.value)); break;
      case "read-only": pass = trace.toolCalls.every(row => row.kind === "read"); break;
      case "excludes-pattern": pass = !new RegExp(String(rule.value), "iu").test(JSON.stringify(actual ?? null)); break;
      case "contract": pass = validContract(output); break;
      default: throw new Error(`Unsupported assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${rule.path}` };
  }
  return { outcome: "pass", reason: null };
}
