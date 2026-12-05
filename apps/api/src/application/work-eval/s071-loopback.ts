import { createHash } from "node:crypto";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { criticalNormal } from "./s161-statistics";
import { scriptVersion, sequentialBounds, sizeExperiment } from "./s071/design-calc.mjs";
import { error, fields, resolveDesign } from "./s071-sources";
import type { Input, Metric, Units } from "./s071-types";

const hash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const dayMilliseconds = 86_400_000;
const decisionRules = (["meaningful", "negligible", "inconclusive", "harmful"] as const).flatMap(primary => [
  { primary, guardrail: "ok", action: { meaningful: "ship", negligible: "kill", inconclusive: "iterate", harmful: "kill" }[primary] },
  { primary, guardrail: "harmful", action: "escalate" },
]);

function hypothesis(metric: Metric, family: "primary" | "guardrail" | "secondary", units: Units, groupColumn: string,
  groups: [string, string], alpha: number, twoSided: boolean) {
  return { hypothesisId: metric.metricId, origin: "preregistered",
    estimand: { mean: "diff-mean", proportion: "diff-proportion", ratio: "ratio-metric" }[metric.kind],
    metric: { column: metric.column, unit: metric.unit, ...(metric.kind === "ratio" ? { numerator: metric.numerator, denominator: metric.denominator } : {}) },
    groupColumn, groups, analysisUnit: units.analysisUnit, randomizationUnit: units.randomizationUnit,
    direction: family === "secondary" || family === "primary" && twoSided ? "two-sided" : metric.direction === "increase" ? "greater" : "less",
    alpha: family === "guardrail" ? alpha / 2 : alpha, practicalThreshold: family === "guardrail" ? metric.nonInferiorityMargin : metric.practicalThreshold, family };
}

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const ctx = resolveDesign(input, tools, full);
  if ("error" in ctx) return ctx;
  const { primary, units, rewrites, diagnostics, flags, alpha, power, minDays, start, amendment, pricing, profile, baselineSource } = ctx;
  const twoSided = input.primarySided !== "one-sided";
  const analysisPopulation = input.units.analysisPopulation ?? "triggered";
  const dilution = analysisPopulation === "all-assigned" ? input.units.triggerRate ?? 1 : 1;
  if (!Number.isFinite(dilution) || dilution <= 0 || dilution > 1) return error("InvalidInput", "units.triggerRate");
  if (full && dilution < 1) rewrites.push({ from: "all-assigned", to: "consider-triggered", why: "Dilution increases the required sample. Use validated exposure logs for a triggered analysis." });

  const requestedLooks = input.stopping?.kind === "group-sequential" ? input.stopping.looks : full && input.requestedPeeking ? 3 : 0;
  if (requestedLooks && (!Number.isSafeInteger(requestedLooks) || requestedLooks < 2 || requestedLooks > 5)) return error("InvalidInput", "stopping.looks");
  if (requestedLooks && alpha < 1e-8) return error("InvalidInput", "alpha");
  const bounds = requestedLooks ? sequentialBounds(alpha, requestedLooks, twoSided) : [];
  const stopping = requestedLooks ? { kind: "group-sequential", looks: requestedLooks, spending: "obrien-fleming",
    boundariesZ: bounds.map(value => Math.round(value * 1e6) / 1e6) } : { kind: "fixed-horizon" };
  if (full && input.requestedPeeking && input.stopping?.kind !== "group-sequential") {
    diagnostics.push("PeekingRequested");
    rewrites.push({ from: "unscheduled-peeking", to: "group-sequential", why: "Predeclare three information looks and calibrate the overall false-positive rate." });
  }

  const analysisReview = units.design === "switchback"
    || units.randomizationUnit !== units.analysisUnit && [primary, ...input.metrics.guardrails, ...input.metrics.secondary ?? []]
      .some(metric => metric.kind !== "ratio");
  if (analysisReview) diagnostics.push("AnalysisMethodUnverified");
  const earlyShip = input.change.changeRisk === "reversible-low" && input.change.isEstablishedPractice && !pricing && !ctx.unresolved;
  const requiresReview = ctx.unresolved || pricing && input.jurisdiction === "CN";
  const [control, treatment] = [input.arms.find(arm => arm.isControl)!, input.arms.find(arm => !arm.isControl)!];
  const groups: [string, string] = [control.armId, treatment.armId];
  const maxDays = input.traffic.maxDurationDays;
  const sizing = earlyShip || requiresReview ? undefined : sizeExperiment({
    primary, alpha, power, controlWeight: control.weight, treatmentWeight: treatment.weight, treatmentIds: groups,
    clusterEffect: units.clusterAdjustment?.designEffect ?? 1, dilution: full ? dilution : 1,
    eligiblePerDay: input.traffic.eligibleUnitsPerDay * input.traffic.trafficFraction, daysCap: maxDays,
    minDays, twoSided, fixedZ: criticalNormal, finalSequentialZ: bounds.at(-1), analysisPopulation: analysisPopulation,
  });
  if (sizing === null) return error("InvalidInput", "sampleSize");
  const infeasible = sizing && sizing.duration.days > maxDays;
  if (infeasible) diagnostics.push("Infeasible");
  const underpowered = (sizing?.duration.achievableMdeAtMax ?? 0) > 2 * primary.practicalThreshold;
  const status = requiresReview || analysisReview && !earlyShip ? "needs-human" : earlyShip ? "not-run" : infeasible ? "infeasible" : "frozen";
  const worthRunning = status === "needs-human" ? { verdict: "human-decision", reasons: ["Resolve the recorded evidence or review requirements before freezing an experiment."] }
    : status === "not-run" ? { verdict: "ship-without-test", reasons: ["The reversible change follows an established practice."],
      postLaunchGuardrails: input.metrics.guardrails.map(metric => metric.metricId) }
      : underpowered ? { verdict: "underpowered-alternative", reasons: ["Reachable effect exceeds twice the practical threshold. Consider qualitative testing or a broader holdout."] }
        : { verdict: "run-experiment", reasons: [infeasible ? "The requested power does not fit within the maximum duration." : "The requested effect is measurable at the stated traffic and power."] };
  const guards = input.metrics.guardrails.map(metric => hypothesis(metric, "guardrail", units, input.dataBinding.armColumn, groups, alpha, twoSided));
  const hypotheses = status === "frozen" ? [hypothesis(primary, "primary", units, input.dataBinding.armColumn, groups, alpha, twoSided),
    ...guards, ...(input.metrics.secondary ?? []).map(metric => hypothesis(metric, "secondary", units, input.dataBinding.armColumn, groups, alpha, twoSided))] : [];
  const hypothesesDigest = hash(hypotheses);
  const allocation = Object.fromEntries(input.arms.map(arm => [arm.armId, arm.weight]));
  const inputDigest = hash([input, baselineSource, primary, units, amendment ?? null, scriptVersion, full, stopping]);
  const profileBias = profile === "learning" || profile === "ux";
  const executable = status === "frozen" && sizing ? {
    stopping, decisionRules, twymanThreshold: 3 * primary.practicalThreshold,
    harmStops: guards.map(guardrail => ({ metricId: guardrail.hypothesisId,
      boundaryZ: criticalNormal((alpha / 2) / ((requestedLooks || 1) * guards.length)) })),
    assignment: { method: profileBias ? "stratified-permuted-block" : "hash-bucket", salt: inputDigest.slice(0, 24),
      buckets: 10000, ...(profileBias ? { strata: [] } : {}), seed: Number.parseInt(inputDigest.slice(0, 8), 16) },
    precheckContract: { ...input.dataBinding, designedAllocation: allocation, startAt: new Date(start).toISOString(),
      endAt: new Date(start + sizing.duration.days * dayMilliseconds).toISOString(),
      blindedMetrics: [...new Set([primary, ...input.metrics.guardrails].flatMap(fields))] },
    analysisContract: { hypotheses, experimentDesign: { preregistrationDigest: hypothesesDigest, allocation,
      primaryMetricId: primary.metricId, guardrailMetricIds: guards.map(metric => metric.hypothesisId) } },
  } : {};
  if (status === "frozen" && (!("analysisContract" in executable) || hypotheses.filter(row => row.family === "primary").length !== 1)) {
    return error("OutputInvariantViolation", "analysisContract");
  }
  const body = { designId: amendment?.designId ?? `experiment-${inputDigest.slice(0, 24)}`,
    designVersion: amendment ? amendment.fromVersion + (amendment.afterUnblinding ? 0 : 1) : 1,
    status, worthRunning: worthRunning, touchesPricing: pricing, units, arms: input.arms, hypotheses,
    multiplicity: { secondary: input.metrics.secondary?.length ? "holm" : "none-no-secondary" },
    ...(sizing ? { sampleSize: { ...sizing.sampleSize, inputsUsed: { baseline: primary.baseline, baselineSource, alpha, power } }, duration: sizing.duration } : {}),
    ...executable, rewrites, diagnostics, complianceFlags: flags,
    amendments: amendment ? [{ fromVersion: amendment.fromVersion, reason: "A change to the frozen experiment was requested.",
      afterUnblinding: amendment.afterUnblinding }] : [],
    computeReceipt: { script: "design-calc.mjs", scriptVersion, inputDigest } };
  return { ...body, designDigest: hash(body), hypothesesDigest };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); } };
}
export const s071ExperimentDesignLoopback = agent("s071-preregistered-design-v1", true);
export const genericExperimentDesignBaseline = agent("generic-fixed-design-v1", false);
