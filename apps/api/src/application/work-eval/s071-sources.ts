import type { FixtureToolbox } from "./fixture-tools";
import { safeText } from "./s064-context";
import type { Input, Metric, Rewrite, Units } from "./s071-types";

export const error = (code: string, path: string) => ({ error: { code, path } });
const validKey = (value: string) => /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/u.test(value);
const ref = (value: string) => /^[A-Za-z0-9_:.@-]{1,160}$/u.test(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const unitDepth: Record<string, number> = { geo: 0, school: 1, classroom: 2, account: 2, user: 3, student: 3, session: 4, "time-slice": 3 };
export const fields = (metric: Metric) => [metric.column, ...(metric.kind === "ratio" ? [metric.numerator!, metric.denominator!] : [])];

function validMetric(metric: Metric) {
  return validKey(metric.metricId) && fields(metric).every(value => typeof value === "string" && validKey(value))
    && safeText(metric.unit) && !!metric.unit.trim() && finite(metric.baseline) && finite(metric.practicalThreshold) && metric.practicalThreshold > 0
    && (metric.kind !== "proportion" || metric.baseline > 0 && metric.baseline < 1
      && metric.baseline + (metric.direction === "increase" ? 1 : -1) * metric.practicalThreshold > 0
      && metric.baseline + (metric.direction === "increase" ? 1 : -1) * metric.practicalThreshold < 1)
    && (metric.kind !== "mean" || finite(metric.sd) && metric.sd > 0)
    && (metric.kind !== "ratio" || metric.numerator !== metric.denominator && (metric.sd === undefined || finite(metric.sd) && metric.sd > 0));
}

export function resolveDesign(input: Input, tools: FixtureToolbox, full: boolean) {
  const receiving = tools.experimentContext();
  const profile = input.domainProfile ?? receiving?.profile ?? "product";
  if (profile === "learning" && input.participantsIncludeMinors === undefined) return error("InvalidInput", "participantsIncludeMinors");
  const { unitKey, armColumn } = input.dataBinding;
  const start = Date.parse(input.schedule.plannedStartAt);
  if (!Number.isFinite(start) || !/(?:Z|[+-]\d\d:\d\d)$/u.test(input.schedule.plannedStartAt)) return error("InvalidInput", "schedule.plannedStartAt");
  if (!validKey(unitKey) || !validKey(armColumn) || unitKey === armColumn) return error("InvalidInput", "dataBinding");
  if (new Set(input.arms.map(row => row.armId)).size !== input.arms.length || input.arms.some(row => !validKey(row.armId) || !finite(row.weight) || row.weight <= 0)
    || input.arms.filter(row => row.isControl).length !== 1 || Math.abs(input.arms.reduce((sum, row) => sum + row.weight, 0) - 1) > 1e-6) return error("InvalidInput", "arms");
  const primary = { ...input.metrics.primary };
  const all = [primary, ...input.metrics.guardrails, ...input.metrics.secondary ?? []];
  if (all.some(metric => !validMetric(metric) || fields(metric).includes(armColumn) || fields(metric).includes(unitKey))
    || new Set(all.map(metric => metric.metricId)).size !== all.length
    || input.metrics.guardrails.some(metric => !finite(metric.nonInferiorityMargin) || metric.nonInferiorityMargin <= 0)) return error("InvalidInput", "metrics");

  const alpha = input.alpha ?? .05;
  const power = input.power ?? .8;
  const minDays = input.traffic.minDurationDays ?? 14;
  if (!finite(alpha) || alpha <= 0 || alpha > .1 || !finite(power) || power < .7 || power > .95) return error("InvalidInput", "alpha/power");
  if (!(input.traffic.eligibleUnitsPerDay > 0) || !finite(input.traffic.eligibleUnitsPerDay)
    || !finite(input.traffic.trafficFraction) || input.traffic.trafficFraction <= 0 || input.traffic.trafficFraction > 1
    || !Number.isSafeInteger(input.traffic.maxDurationDays) || !Number.isSafeInteger(minDays) || minDays < 7) return error("InvalidInput", "traffic");

  const rewrites: Rewrite[] = [];
  const units: Units = { randomizationUnit: input.units.randomizationUnit, analysisUnit: input.units.analysisUnit,
    exposureTrigger: input.units.exposureTrigger, design: "individual" };
  if (!safeText(units.exposureTrigger) || !units.exposureTrigger.trim()) return error("InvalidInput", "units.exposureTrigger");
  const { meanClusterSize, icc } = input.units;
  const switchback = input.mode === "switchback" || full && input.interference.sharedSupply;
  if (switchback) {
    const washout = input.interference.carryoverWashoutMinutes;
    if (!finite(washout) || washout < 0) return error("InvalidInput", "interference.carryoverWashoutMinutes");
    if (units.randomizationUnit !== "time-slice" || units.analysisUnit !== "time-slice") {
      rewrites.push({ from: `${units.randomizationUnit}/${units.analysisUnit}`, to: "time-slice/time-slice",
        why: "Shared supply is assigned and analyzed in time blocks. Supply usable time-block traffic, excluding washout." });
    }
    units.design = "switchback";
    units.randomizationUnit = units.analysisUnit = "time-slice";
    units.carryoverWashoutMinutes = washout;
  } else {
    if (full && (input.interference.sharedInstructor || input.interference.socialOrCollab) && !["account", "classroom", "school", "geo"].includes(units.randomizationUnit)) {
      const to = input.interference.sharedInstructor ? "school" : "account";
      rewrites.push({ from: units.randomizationUnit, to, why: "Randomize independent groups to reduce cross-arm interference." });
      units.randomizationUnit = to;
    }
    const finer = (unitDepth[units.analysisUnit] ?? 0) > (unitDepth[units.randomizationUnit] ?? 0);
    if (finer && (!finite(meanClusterSize) || meanClusterSize < 1 || !finite(icc) || icc < 0 || icc >= 1)) {
      return error("PseudoReplication", "units.meanClusterSize/units.icc");
    }
    if (finer && meanClusterSize !== undefined && icc !== undefined) units.clusterAdjustment = { meanClusterSize, icc, designEffect: 1 + (meanClusterSize - 1) * icc };
    units.design = units.randomizationUnit === "geo" ? "geo" : finer || ["account", "classroom", "school"].includes(units.randomizationUnit)
      ? "cluster" : input.mode === "usability-comparison" ? "within-subject" : "individual";
  }

  const cache = new Map<string, ReturnType<FixtureToolbox["readExperimentArtifact"]>>();
  const read = (id: string) => {
    if (!ref(id) || !tools.has("wx_knowledge_read")) return undefined;
    if (!cache.has(id)) cache.set(id, tools.readExperimentArtifact(id));
    return cache.get(id);
  };
  const diagnostics: string[] = [];
  let unresolved = false;
  if (input.change.sourceHypothesisRef) {
    const anchor = read(input.change.sourceHypothesisRef.reportId);
    if (anchor?.kind !== "hypothesis" || !anchor.hypothesisIds.includes(input.change.sourceHypothesisRef.hypothesisId)) {
      return error("SourceRefNotFound", "change.sourceHypothesisRef");
    }
  }
  for (const metric of all) {
    const definition = metric.metricRef ? read(metric.metricRef.reportId) : undefined;
    if (metric.metricRef && (definition?.kind !== "metric" || definition.metricId !== metric.metricId || definition.column !== metric.column
      || definition.unit !== metric.unit || definition.metricKind !== metric.kind) || receiving?.workflow === "W031" && metric === primary && !metric.metricRef) {
      diagnostics.push("MetricDefinitionUnverified");
      unresolved = true;
    }
  }
  const claim = input.traffic.baselineRef;
  let baselineSource: "caller-declared" | "server-report" = "caller-declared";
  if (claim) {
    const source = read(claim.reportId);
    if (source?.kind !== "baseline" || source.skill !== claim.skill || source.metricId !== primary.metricId || !finite(source.baseline)) {
      diagnostics.push("BaselineUnverified");
      unresolved = true;
    } else {
      if (Math.abs(source.baseline - primary.baseline) > .2 * Math.abs(source.baseline)) diagnostics.push("BaselineUnverified");
      primary.baseline = source.baseline;
      primary.sd = source.sd ?? primary.sd;
      if (!validMetric(primary)) return error("InvalidInput", "traffic.baselineRef");
      baselineSource = "server-report";
    }
  }
  const amendment = receiving?.amendment;
  if (amendment?.afterUnblinding) {
    diagnostics.push("AmendAfterUnblinding");
    unresolved = true;
  }
  if (input.arms.length !== 2 || units.design === "within-subject" || primary.kind === "ratio" && primary.sd === undefined) {
    diagnostics.push(input.arms.length !== 2 ? "MultiArmAnalysisUnavailable" : "VarianceContractUnavailable");
    unresolved = true;
  }
  const pricing = input.change.touchesPricing || /(?:价[格资]|资费|费率|降价|涨价|折扣|合同|\b(?:pric(?:e|ing|es)|discount|fee|tariff|contract)\b)/iu.test(input.change.summary);
  const personalized = /(?:个性化|个人特征|个性推荐|personaliz|personal profile)/iu.test(input.change.summary);
  const flags: string[] = [];
  if (pricing && input.jurisdiction === "CN") flags.push("cn-pricing-discrimination-review");
  if (pricing && input.jurisdiction === "US") flags.push("us-price-disclosure-review");
  if (personalized && input.jurisdiction === "CN") {
    flags.push("cn-algorithm-opt-out");
    if (!receiving?.algorithmOptOutProtected) unresolved = true;
  }
  if (input.participantsIncludeMinors) {
    if (input.jurisdiction === "CN") flags.push("cn-minor-guardian-consent");
    if (input.jurisdiction === "US") {
      flags.push("us-ferpa-review");
      if (input.fundingSource === "us-federal") flags.push("us-irb-review");
    }
    unresolved = true;
  }
  return { profile, units, primary, alpha, power, minDays, start, rewrites, diagnostics, baselineSource, amendment, pricing, flags, unresolved };
}
