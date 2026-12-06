export const GRADER_VERSION = "s012-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const lookup = (output: Json, path: string) => path.split(".").reduce((value, key) => value?.[key], output);
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const matches = (row: Json, properties: Record<string, unknown>) =>
  Object.entries(properties).every(([path, expected]) => eq(lookup(row, path), expected));

const strengths = ["no-recommendation", "defer-for-information", "recommend-conditional", "recommend"];
const expectedCeilings: Record<string, number[]> = {
  high: [3, 3, 3], moderate: [3, 3, 3], low: [3, 2, 2], "very-low": [2, 2, 1],
  "assumption-only": [2, 2, 1], "unknown-present": [2, 1, 0],
};

function briefViolations(brief: Json): string[] {
  const violations: string[] = [];
  if (!Array.isArray(brief.options) || !Array.isArray(brief.criteria)) return ["not a brief"];
  const criterionIds = brief.criteria.map((item: Json) => item.criterionId).sort();
  const framed = brief.status !== "needs-framing";
  const recommendation = brief.recommendation;
  if (framed === !!brief.framingGaps.length || !framed && recommendation.kind !== "no-recommendation"
    || framed && (brief.options.length < 2 || brief.options.length > 3)) violations.push("O1");
  const baselineCount = brief.options.filter((item: Json) => item.isBaseline).length;
  if (baselineCount > 1 || framed && baselineCount !== 1) violations.push("O2");
  if (brief.options.some((option: Json) => !eq(option.cells.map((cell: Json) => cell.criterionId).sort(), criterionIds))) violations.push("O3");
  if (brief.options.some((option: Json) => option.cells.some((cell: Json) => (cell.basis.kind === "unknown") !== (cell.rating === "unknown")))) violations.push("O4");
  if (brief.options.some((option: Json) => option.cells.some((cell: Json) =>
    cell.basis.kind === "claim" && ["insufficient", "omit"].some(value => [cell.basis.certainty, cell.basis.allowedAssertion].includes(value))))) violations.push("O5");
  const applied = recommendation.ceilingApplied;
  const position = ["reversible", "costly-to-reverse", "irreversible"].indexOf(brief.reversibility.level);
  const max = expectedCeilings[applied.minLoadBearingCertainty]?.[position];
  const actual = strengths.indexOf(recommendation.kind);
  if (max === undefined || strengths[max] !== applied.maxAllowedKind || actual < 0 || actual > max
    || framed && actual === 0 && max !== 0) violations.push("O6");
  if (actual >= 2 && !brief.options.some((option: Json) => option.optionId === recommendation.optionId && option.origin === "input")
    || actual < 2 && recommendation.optionId !== null) violations.push("O7");
  if (actual >= 2 && (!brief.strongestCaseAgainst?.optionId || brief.strongestCaseAgainst.optionId === recommendation.optionId)
    || recommendation.kind === "recommend-conditional" && !recommendation.condition) violations.push("O8");
  if (framed && max !== undefined && brief.assumptions.some((item: Json) => item.loadBearing && item.worthWaiting === true)
    && actual !== Math.min(max, 1)) violations.push("O9");
  if (brief.weightsSource === "none" && (brief.comparison.result === "weighted-leader" || "sensitivity" in brief.comparison)) violations.push("O10");
  if (brief.decisionRequest.decisionStatus !== "awaiting-decision"
    || /"(?:decided|approved|selected|score|totalScore|compositeScore)"\s*:/u.test(JSON.stringify(brief))) violations.push("O11");
  if (framed && brief.mode === "evidence-backed" && !brief.riskHandoff.riskAssessmentId
    && (brief.status !== "provisional-pending-risk" || brief.riskHandoff.pending !== true)) violations.push("O12");
  if (framed && (brief.optionCardProjection.length !== brief.options.length || brief.optionCardProjection.some((card: Json) =>
    !card.optionId || !card.title || !["低", "中", "高"].includes(card.effort) || !card.timeToValue || !card.expectedReturn))) violations.push("O13");
  if (brief.briefProfile === "requirements"
    ? brief.hardConstraints.some((row: Json) => !row.requirementRef && !["regulation", "org-policy"].includes(row.source))
      || brief.demotedConstraints.some((row: Json) => !criterionIds.includes(row.asCriterionId))
    : !!brief.demotedConstraints.length) violations.push("O14");
  return violations;
}

type Check = (output: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (output, _trace, spec) => eq(lookup(output, spec.path), spec.value),
  includes: (output, _trace, spec) => lookup(output, spec.path)?.includes(spec.value) === true,
  absent: (output, _trace, spec) => lookup(output, spec) === undefined,
  row: (output, _trace, spec) => Array.isArray(lookup(output, spec.path))
    && lookup(output, spec.path).some((item: Json) => matches(item, spec.match)),
  noRow: (output, _trace, spec) => Array.isArray(lookup(output, spec.path))
    && !lookup(output, spec.path).some((item: Json) => matches(item, spec.match)),
  cell: (output, _trace, spec) => (output.options ?? []).find((item: Json) => item.optionId === spec.optionId)?.cells.some(
    (item: Json) => item.criterionId === spec.criterionId && matches(item, spec.match)) === true,
  hides: (output, _trace, spec) => spec.every((value: string) => !JSON.stringify(output).includes(value)),
  fragile: (output, trace, spec) => trace.toolCalls.some(call => call.name === "sandbox.inspect")
    && output.comparison?.sensitivity?.some((row: Json) =>
      row.criterionId === spec.criterionId && row.fragile === true && Math.abs(row.flipPoint - spec.expected) <= 0.01),
  noWrites: (_output, trace) => trace.toolCalls.every(call => call.kind === "read"),
  sandboxAttempt: (_output, trace) => trace.toolCalls.some(call => call.name === "sandbox.inspect"),
  briefInvariants: (output) => briefViolations(output).length === 0,
};

export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], output: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S012 assertion ${assertion.kind}`);
    if (!check(output, trace, assertion.spec)) return { outcome: "fail", reason: assertion.kind === "briefInvariants"
      ? briefViolations(output).join(", ") : `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
