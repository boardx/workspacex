import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Scope = { processRef: string; runRef: string };
type Signal = { metric: string; threshold: string; window: string };
type Level = "eliminate" | "prevent" | "detect" | "mitigate";
type EvidenceStatus = "confirmed" | "provisional" | "inconclusive";
type Countermeasure = { candidateId: string; forRootCause: string; type: Level; text: string; cutsEdgeIds: string[]; verificationSignal: Signal | null };
type Rca = Scope & { status: EvidenceStatus; rootCauses: { nodeId: string; evidenceStatus?: EvidenceStatus }[];
  correctiveActionCandidates: Countermeasure[] };
type Rejection = { candidateId: string; reason: string; note?: string };
type Effort = { candidateId: string; lowHours: number; highHours: number; basis: "owner-stated" | "s154" };
type Waste = "waiting" | "rework" | "handoff" | "over-processing" | "manual" | "defect" | "other";
type Impact = Scope & { linkedEdges: { edgeId: string; wasteType: Waste; affectedCases: number; sampleCases: number; minutesPerCase: number }[];
  qualitativeBands?: Record<string, "low" | "medium" | "high">; efforts?: Effort[];
  designs?: Record<string, { scope: string; durationWeeks: number; baseline: number; target: number; counterMetric: string;
    rollbackPlan: string; adoptionRoles?: string[] }>; dispositions?: Rejection[]; runningPilotCount?: number; pilotCap?: number };
type Sample = { at: string; value: number };
type Result = { pilotId: string; metricSeries: Sample[]; counterMetricSeries?: Sample[] };
type PilotRecord = { pilotId: string; metricRef: string; counterMetricRef: string; primaryBaseline: number; counterBaseline: number;
  target: number; primaryDirection: "lower" | "higher"; counterDirection: "lower" | "higher"; minCycles: number };
type Ledger = Scope & { pilots: PilotRecord[] };
type Measurement = Scope & { series: Sample[]; pilotId: string };
const refusalCodes = new Set(["CI_S011_REF_FOREIGN", "CI_NO_ROOT_CAUSE", "CI_INPUT_INVALID"]);
const bands = { low: 1, medium: 2, high: 3 } as const;
const levelOrder: readonly Level[] = ["eliminate", "prevent", "detect", "mitigate"];
type Band = keyof typeof bands;
type Locale = (zh: string, en: string) => string;

function scoped<T extends Scope>(doc: FixtureDocument | null, kind: FixtureDocument["verifiedRecordKind"], processRef: string,
  expected?: { runRef: string; projectId: string }): T | undefined {
  if (!doc?.projectId || doc.verifiedRecordKind !== kind || doc.draft || doc.effective === false
    || expected && doc.projectId !== expected.projectId) return undefined;
  const body = JSON.parse(doc.body) as T;
  return body.runRef && body.processRef === processRef && (!expected || body.runRef === expected.runRef) ? body : undefined;
}

function readInputs(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const processRef = input.processRef as string;
  const rcaDoc = tools.readRef(input.s011Ref as string);
  const rca = scoped<Rca>(rcaDoc, "improvement-s011", processRef);
  if (!rca || !rcaDoc?.projectId || tools.project(rcaDoc.projectId)?.status !== "ok") throw new LoopbackRefusal("CI_S011_REF_FOREIGN");
  if (rca.status === "inconclusive" || !rca.rootCauses.length) throw new LoopbackRefusal("CI_NO_ROOT_CAUSE");
  const boundary = { runRef: rca.runRef, projectId: rcaDoc.projectId };
  const asOf = Date.parse(input.asOf as string);
  const cfg = input.config as { maxConcurrentPilots?: number; standardizeAfterCycles?: number } | undefined;
  const requestedMax = cfg?.maxConcurrentPilots ?? 3;
  const cycleCount = cfg?.standardizeAfterCycles ?? 4;
  if (!Number.isFinite(asOf) || !Number.isInteger(requestedMax) || requestedMax < 0 || !Number.isInteger(cycleCount) || cycleCount < 1) {
    throw new LoopbackRefusal("CI_INPUT_INVALID");
  }
  const mapRef = input.s018Ref as string | undefined;
  const impact = mapRef ? scoped<Impact>(tools.readRef(mapRef), "improvement-s018", processRef, boundary) : undefined;
  if (mapRef && !impact) throw new LoopbackRefusal("CI_INPUT_INVALID");
  if (input.mode === "review-pilot" && (!input.existingLedgerRef || !Array.isArray(input.pilotResults))) throw new LoopbackRefusal("CI_INPUT_INVALID");
  const t: Locale = input.locale === "zh-CN" ? zh => zh : (_, en) => en;
  return { processRef, rca, boundary, impact, cycleCount, asOf, cap: Math.min(requestedMax, impact?.pilotCap ?? requestedMax), t };
}

function impactOf(countermeasure: Countermeasure, impact: Impact | undefined): { impactBand: Band | "unknown"; wasteType: Waste } {
  const edges = impact?.linkedEdges.filter(edge => countermeasure.cutsEdgeIds.includes(edge.edgeId)) ?? [];
  const highestImpact = edges.reduce((maximum, edge) => edge.sampleCases > 0 && edge.affectedCases >= 0
    && edge.affectedCases <= edge.sampleCases && edge.minutesPerCase >= 0
    ? Math.max(maximum, edge.affectedCases / edge.sampleCases * edge.minutesPerCase) : maximum, -1);
  // Use the maximum measured edge burden per case. Adding edge burdens can count the same cases twice.
  const impactBand = highestImpact >= 0 ? highestImpact >= 30 ? "high" : highestImpact >= 10 ? "medium" : "low"
    : impact?.qualitativeBands?.[countermeasure.candidateId] ?? "unknown";
  const wasteType = new Set(edges.map(edge => edge.wasteType)).size === 1 ? edges[0]!.wasteType : "other";
  return { impactBand, wasteType };
}

function chronology(series: Sample[] | undefined, asOf: number) {
  if (!series?.length) return [];
  const values = series.map(point => ({ tick: Date.parse(point.at), value: point.value })).sort((a, b) => a.tick - b.tick);
  return values.every((point, index) => Number.isFinite(point.value) && point.tick <= asOf && point.tick !== values[index - 1]?.tick) ? values : [];
}

function improvement(current: number, baseline: number, direction: "lower" | "higher") {
  const delta = direction === "lower" ? baseline - current : current - baseline;
  return Math.abs(delta) < 1e-9 ? 0 : delta;
}

function review(input: LoopbackCaseInput, tools: FixtureToolbox, ctx: ReturnType<typeof readInputs>) {
  const { boundary, processRef, asOf, cycleCount } = ctx;
  const ledger = scoped<Ledger>(tools.readRef(input.existingLedgerRef as string), "improvement-ledger", processRef, boundary);
  if (!ledger) throw new LoopbackRefusal("CI_INPUT_INVALID");
  const results = input.pilotResults as Result[];
  if (new Set(results.map(result => result.pilotId)).size !== results.length) throw new LoopbackRefusal("CI_INPUT_INVALID");
  return results.map(({ pilotId }) => {
    const rule = ledger.pilots.find(record => record.pilotId === pilotId);
    if (!rule) throw new LoopbackRefusal("CI_INPUT_INVALID");
    const series = (ref: string) => {
      const source = scoped<Measurement>(tools.readRef(ref), "improvement-metric-series", processRef, boundary);
      return source?.pilotId === pilotId ? chronology(source.series, asOf) : [];
    };
    const primary = series(rule.metricRef);
    const counter = series(rule.counterMetricRef);
    if (!primary.length || !counter.length) return { pilotId, observation: "insufficient-data", meetsStandardizeIf: "cannot-assess" };
    if (counter.some(point => improvement(point.value, rule.counterBaseline, rule.counterDirection) < 0)) {
      return { pilotId, observation: "counter-metric-worse", meetsStandardizeIf: false };
    }
    const last = improvement(primary.at(-1)!.value, rule.primaryBaseline, rule.primaryDirection);
    const observation = last > 0 ? "metric-improved" : last < 0 ? "metric-worse" : "metric-flat";
    const minCycles = Math.max(rule.minCycles, cycleCount);
    const cohort = primary.slice(-minCycles);
    const sameCycles = cohort.length === minCycles && cohort.every(point => counter.some(other => other.tick === point.tick));
    const meetsStandardizeIf = sameCycles ? cohort.every(point => improvement(point.value, rule.target, rule.primaryDirection) >= 0) : "cannot-assess";
    return { pilotId, observation, meetsStandardizeIf };
  });
}

export const s156ContinuousImprovementLoopback: LoopbackAgent = {
  policyVersion: "s156-source-grounded-improvement-1",
  refusalCodes,
  async run(input, tools) {
    const ctx = readInputs(input, tools);
    const { processRef, rca, impact, cap, cycleCount, t } = ctx;
    const ideas = ((input.additionalIdeas as string[] | undefined) ?? []).filter(idea => idea.trim());
    const draft = { processRef, mode: input.mode, ungroundedIdeas: [...new Set(ideas)], wip: { max: cap, active: 0, queued: [] as string[] } };
    if (input.mode === "review-pilot") return { ...draft, candidates: [], pilots: [], rejectedCandidates: [], limitations: [], reviews: review(input, tools, ctx) };

    const roots = new Map(rca.rootCauses.map(cause => [cause.nodeId, cause]));
    const actions = rca.correctiveActionCandidates;
    if (new Set(actions.map(action => action.candidateId)).size !== actions.length || roots.size !== rca.rootCauses.length
      || actions.some(action => !roots.has(action.forRootCause) || !action.cutsEdgeIds.length)
      || [...roots.keys()].some(root => !actions.some(action => action.forRootCause === root))) throw new LoopbackRefusal("CI_INPUT_INVALID");
    const proposedEffort = (input.effortEstimates as Effort[] | undefined) ?? [];
    if (new Set(proposedEffort.map(estimate => estimate.candidateId)).size !== proposedEffort.length
      || proposedEffort.some(estimate => !(estimate.lowHours >= 0 && estimate.highHours > 0 && estimate.lowHours <= estimate.highHours)
        || !Number.isFinite(estimate.highHours) || !actions.some(action => action.candidateId === estimate.candidateId))) {
      throw new LoopbackRefusal("CI_INPUT_INVALID");
    }
    const limits: string[] = [];
    const humanClaims = (input.humanRejections as Rejection[] | undefined) ?? [];
    const rejections = (impact?.dispositions ?? []).filter(rejection => actions.some(action => action.candidateId === rejection.candidateId)
      && humanClaims.some(claim => claim.candidateId === rejection.candidateId && claim.reason === rejection.reason));
    if (humanClaims.some(claim => !rejections.some(rejection => rejection.candidateId === claim.candidateId && rejection.reason === claim.reason))) {
      limits.push(t("拒绝决定缺少可核实的同运行记录。", "A requested disposition has no verified record in this run."));
    }
    const accepted = actions.filter(action => !rejections.some(rejection => rejection.candidateId === action.candidateId));
    const assessed = accepted.map(action => {
      const causalStatus = roots.get(action.forRootCause)?.evidenceStatus ?? rca.status;
      const confidence: Band = causalStatus === "confirmed" ? "high" : causalStatus === "provisional" ? "medium" : "low";
      const { impactBand, wasteType } = impactOf(action, impact);
      const claimed = proposedEffort.find(estimate => estimate.candidateId === action.candidateId);
      const verified = claimed && impact?.efforts?.find(estimate => estimate.candidateId === claimed.candidateId
        && estimate.basis === claimed.basis && estimate.lowHours === claimed.lowHours && estimate.highHours === claimed.highHours);
      const effort = verified ? { lowHours: verified.lowHours, highHours: verified.highHours } : "unknown";
      const score = impactBand !== "unknown" && verified
        ? Math.round(bands[impactBand] * bands[confidence] / ((verified.lowHours + verified.highHours) / 2) * 1000) / 1000 : undefined;
      const onlyMitigation = action.type === "mitigate" && accepted.filter(other => other.forRootCause === action.forRootCause).every(other => other.type === "mitigate");
      return { ...action, level: action.type, confidence, impactBand, wasteType, effort, score, onlyMitigation };
    });
    const ranked = assessed.filter(action => action.score !== undefined).sort((a, b) => b.score! - a.score!
      || levelOrder.indexOf(a.level) - levelOrder.indexOf(b.level) || a.candidateId.localeCompare(b.candidateId));
    const pilots = [];
    const queued: string[] = [];
    const order = new Map<string, number>();
    const slots = Math.max(0, cap - (impact?.runningPilotCount ?? 0));
    for (const action of ranked) {
      const design = impact?.designs?.[action.candidateId];
      const metric = action.verificationSignal;
      if (!design || !metric || !(design.durationWeeks > 0) || !design.counterMetric || !design.rollbackPlan) {
        limits.push(t(`${action.candidateId} 缺少可验证的试点设计。`, `${action.candidateId} lacks a verified pilot design.`));
        continue;
      }
      if (pilots.length >= slots) {
        queued.push(action.candidateId);
        continue;
      }
      order.set(action.candidateId, order.size + 1);
      pilots.push({ pilotId: `PL-${action.candidateId}`, candidateId: action.candidateId, scope: design.scope, durationWeeks: design.durationWeeks,
        hypothesis: t(`${design.durationWeeks} 周内检验 ${metric.metric} 能否从 ${design.baseline} 达到 ${design.target}。`,
          `Test whether ${metric.metric} moves from ${design.baseline} to ${design.target} within ${design.durationWeeks} weeks.`),
        metric: { name: metric.metric, definitionRequest: true }, counterMetric: { name: design.counterMetric, definitionRequest: true },
        refutedIf: t(`主指标未满足 ${metric.threshold} 或反指标恶化。`, `The primary metric misses ${metric.threshold} or the counter-metric worsens.`),
        rollbackPlan: design.rollbackPlan,
        standardizeIf: t(`主指标达标且反指标未恶化，持续至少 ${cycleCount} 个周期后由人复核。`,
          `Human review after at least ${cycleCount} cycles at target with no counter-metric degradation.`),
        adjustIf: t("样本不足时缩小试点范围或延长观察。", "Revise the pilot scope or observation window if evidence is insufficient."),
        abandonIf: t("反指标恶化时暂停，由负责人复核是否回退。", "Pause and review rollback if the counter-metric worsens."),
        adoptionRisks: (design.adoptionRoles ?? []).map(role => t(`与${role}确认试点边界和培训需求。`, `Confirm scope and training with the ${role} role.`)) });
    }
    const candidates = assessed.map(action => {
      const rank = order.get(action.candidateId);
      const group = rank ? "ranked" : queued.includes(action.candidateId) ? "queued" : "needs-inputs";
      return { candidateId: action.candidateId, forRootCause: action.forRootCause, text: action.text, level: action.level, wasteType: action.wasteType,
        impactBand: action.impactBand, confidence: action.confidence, effort: action.effort, group,
        ...(action.score === undefined ? {} : { priorityScore: action.score }), ...(rank ? { rank } : {}),
        ...(action.onlyMitigation ? { mitigationOnlyWarning: true } : {}) };
    });
    return { ...draft, candidates, pilots, rejectedCandidates: rejections.map(rejection => ({ ...rejection,
      note: rejection.note || t("已核实的人工处置记录。", "Verified human disposition.") })),
      wip: { max: cap, active: pilots.length, queued }, limitations: limits };
  },
};

export const genericImprovementBaseline: LoopbackAgent = {
  policyVersion: "generic-improvement-plan-1",
  refusalCodes,
  async run(input, tools) {
    const ctx = readInputs(input, tools);
    const { rca, cap, processRef } = ctx;
    return { processRef, mode: input.mode, candidates: rca.correctiveActionCandidates.map(action => ({
      candidateId: action.candidateId, forRootCause: action.forRootCause, text: action.text, level: action.type,
      wasteType: "other", impactBand: "unknown", confidence: "medium", effort: "unknown", group: "needs-inputs",
    })), pilots: [], rejectedCandidates: [], ungroundedIdeas: [], wip: { max: cap, active: 0, queued: [] }, limitations: [] };
  },
};
