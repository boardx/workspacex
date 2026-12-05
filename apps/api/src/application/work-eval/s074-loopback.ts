import { publishFunnelRow } from "./s074/activation-wire.mjs";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { buildFunnel } from "./s074-funnel";
import { digest, error, readDataset, readDefinition, validateEvents, verifyExperiment } from "./s074-sources";
import { experimentDirection, scoreCandidate, scriptVersion } from "./s074/activation-metrics.mjs";
import type { S074Candidate, Dataset, Definition, Experiment, Input, Retention, Scored, S074Subject } from "./s074-types";

const protectedCount = (value: number, k: number) => value > 0 && value < k ? null : value;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function topics(input: Input, data: Dataset) {
  const requested = input.candidates ?? input.dataset.eventTaxonomy
    .filter(row => data.eventUnits[row.event] === input.unit)
    .flatMap(({ event }) => [1, 2, 3, 5].flatMap(threshold => [1, 3, 7, 14].map(windowDays => ({ event, threshold, windowDays }))));
  const seen = new Set<string>();
  return requested.filter(candidate => {
    const key = digest(candidate);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function definitionFor(row: Scored, input: Input, retention: Retention): Definition | undefined {
  if (!row.evidence) return;
  const definitionId = `activation-${digest([input.dataset.datasetRef, input.unit, row.candidate, retention]).slice(0, 18)}`;
  return { definitionId, ...row.candidate, kind: row.candidate.windowDays >= 14 && row.candidate.threshold >= 3 ? "habit" : "aha",
    causalStatus: "correlational", evidence: row.evidence, retention: { event: retention.event, horizonDays: retention.horizonDays } };
}

function define(input: Input, subjects: S074Subject[], dataset: Dataset, retention: Retention, k: number, specialized: boolean) {
  const candidates = topics(input, dataset);
  if (!candidates.length) return error("UNIT_MISMATCH");
  const zh = input.locale === "zh-CN";
  const scored = candidates.map(candidate => scoreCandidate(subjects, candidate, retention, input.dataset.dataCutoff, k));
  const maximum = Math.max(0, ...scored.map(row => row.eligible));
  if (!maximum) return error("ALL_CANDIDATES_CENSORED");
  if (maximum < 5 * k) return error("INSUFFICIENT_COHORT");
  const candidatesRanked = scored.filter(row => row.evidence)
    .sort((a, b) => (specialized ? (b.evidence?.f1 ?? 0) - (a.evidence?.f1 ?? 0) : (b.evidence?.lift ?? 0) - (a.evidence?.lift ?? 0))
      || a.candidate.windowDays - b.candidate.windowDays || a.candidate.threshold - b.candidate.threshold
      || order(a.candidate.event, b.candidate.event));
  const selected = candidatesRanked[0];
  const definition = selected ? definitionFor(selected, input, retention) : undefined;
  const early = definition?.kind === "habit" ? candidatesRanked.find(row => row.candidate.windowDays <= 3) : undefined;
  const ahaDefinition = early ? definitionFor(early, input, retention) : undefined;
  const gaps = !definition ? [zh ? "没有候选达到留存检验和覆盖要求。" : "No candidate met the coverage and retention evidence requirements."]
    : definition.kind === "habit" && !ahaDefinition
      ? [zh ? "没有通过检验的 3 天内 aha 候选。" : "No validated aha candidate within three days."] : [];
  const runnersUp = candidatesRanked.slice(1, 4).map(({ candidate, evidence }) => ({
    event: candidate.event, threshold: candidate.threshold, windowDays: candidate.windowDays, f1: evidence?.f1 ?? 0,
  }));
  const rejected = scored.flatMap(row => row.reason ? [{
    event: row.candidate.event, threshold: row.candidate.threshold, windowDays: row.candidate.windowDays, reason: row.reason,
  }] : []);
  return { ...(definition ? { definition } : {}), ...(ahaDefinition ? { ahaDefinition } : {}), runnersUp, rejected, gaps,
    censored: selected?.censored ?? subjects.length - maximum,
    suppressedCells: rejected.filter(row => row.reason === "small-cell").length };
}

function classifyReadout(result: Experiment, specialized: boolean) {
  const activation = experimentDirection(result.activationTest);
  const retention = experimentDirection(result.retentionTest);
  if (!result.retentionMatured) return "pending-retention";
  if (!activation) return "no-activation-effect";
  if (!retention || !specialized && activation !== retention) return "activation-only";
  return activation === retention ? "activation-transfers" : "activation-harms-retention";
}

function armCoverage(experiment: Experiment, k: number) {
  return experiment.arms.reduce((n, arm) => n + arm.n, 0) >= 5 * k && experiment.arms.every(arm => arm.n >= k
    && arm.activated >= k && arm.n - arm.activated >= k
    && (arm.retained === null || arm.retained >= k && arm.n - arm.retained >= k));
}

function run(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const k = input.kMin ?? 20;
  if (!Number.isSafeInteger(k) || k < 20) return error("INPUT_INVALID");
  if ((input.mode === "define" || input.mode === "readout") && !input.retention) return error("RETENTION_DEFINITION_MISSING");
  const read = readDataset(input, tools);
  if ("error" in read) return read;
  const { dataset, subjects } = read;
  const definitions = readDefinition(input, tools);
  if ("error" in definitions) return definitions;
  const frozen = definitions.artifact;
  const retention = input.retention ?? frozen?.retention;
  if (input.retention && frozen && digest(input.retention) !== digest(frozen.retention)) return error("INPUT_INVALID");
  const invalid = validateEvents(input, dataset, retention, frozen?.definition);
  if (invalid) return error(invalid);
  const zh = input.locale === "zh-CN";
  const observedConsent = dataset.consent.preConsentEventsDropped;
  const topOfFunnelBiased = observedConsent !== false || input.dataset.consentCoverage.preConsentEventsDropped !== false;
  const gaps = topOfFunnelBiased ? [zh ? "同意前事件缺失或覆盖未知，漏斗首步仅代表可观测的主体。"
    : "Pre-consent events are missing or coverage is unknown. The first step reflects only observable activity."] : [];
  let excludedPreConsent: number | "unknown" = "unknown";
  if (observedConsent === false && !topOfFunnelBiased) excludedPreConsent = 0;
  else if (dataset.excludedPreConsent !== undefined && Number.isSafeInteger(dataset.excludedPreConsent)
    && dataset.excludedPreConsent >= 0 && protectedCount(dataset.excludedPreConsent, k) !== null) {
    excludedPreConsent = dataset.excludedPreConsent;
  }
  const inputDigest = digest({ input, dataset, subjects, frozen });
  const common = { reportId: `activation-report-${inputDigest.slice(0, 20)}`, mode: input.mode, unit: input.unit, locale: input.locale,
    datasetRef: input.dataset.datasetRef, dataCutoff: input.dataset.dataCutoff, topOfFunnelBiased,
    computeReceipt: { script: "activation-metrics.mjs", scriptVersion, inputDigest } };
  if (input.mode === "define") {
    if (!retention) return error("RETENTION_DEFINITION_MISSING");
    const result = define(input, subjects, dataset, retention, k, specialized);
    if ("error" in result) return result;
    const { gaps: more, censored, ...analysis } = result;
    return { ...common, ...analysis, population: { subjects: subjects.length, censored: protectedCount(censored, k), excludedPreConsent },
      gaps: [...gaps, ...more] };
  }
  if (input.mode === "readout") {
    if (!frozen || !retention) return error("DEFINITION_NOT_FOUND");
    const experiment = verifyExperiment(input, frozen.definition.definitionId, retention, tools);
    if (!experiment) return error("EXPERIMENT_RESULT_NOT_VERIFIED");
    if (!armCoverage(experiment, k)) return error("INSUFFICIENT_COHORT");
    const verdict = classifyReadout(experiment, specialized);
    const readoutDigest = digest([inputDigest, experiment]);
    return { ...common, reportId: `activation-report-${readoutDigest.slice(0, 20)}`,
      computeReceipt: { ...common.computeReceipt, inputDigest: readoutDigest },
      population: { subjects: experiment.arms.reduce((n, arm) => n + arm.n, 0), censored: experiment.retentionMatured ? 0 : null, excludedPreConsent },
      definition: { ...frozen.definition, causalStatus: verdict === "activation-transfers" ? "experiment-supported" : "correlational" },
      readout: { experimentId: experiment.experimentId, verdict, escalate: verdict === "activation-harms-retention" }, suppressedCells: 0, gaps };
  }
  if (input.funnelSteps?.length === undefined || input.funnelSteps.length < 2) return error("INPUT_INVALID");
  const { maturity, ...funnel } = buildFunnel(input, dataset, subjects, frozen?.definition, k);
  if (maturity < 5 * k) return error("INSUFFICIENT_COHORT");
  const evidenceDefinition = frozen ? { ...frozen.definition, causalStatus: "correlational" } : undefined;
  const hypotheses = evidenceDefinition && retention ? funnel.dropOffs.map((row, i) => ({
    hypothesisId: `H${i + 1}`, dropOffStepId: row.funnelStepKey, targetMetric: evidenceDefinition.definitionId,
    guardrail: `${retention.event}@${retention.horizonDays}d`,
    statement: zh ? `若把 ${row.funnelStepKey} 前的交接改成可核对的步骤，则该步转化可能上升，因为观察到该处有可复核的任务中断。`
      : `If the handoff before ${row.funnelStepKey} becomes easier to verify, conversion at this step may improve because observed journeys stopped here.`,
  })) : [];
  if (!evidenceDefinition) gaps.push(zh ? "未提供激活定义，排序使用末步到达作代用信号。" : "The ranking uses final-step completion as a proxy because an activation definition was not supplied.");
  return { ...common, funnel: funnel.funnel.map(publishFunnelRow), dropOffs: funnel.dropOffs.map(publishFunnelRow),
    segmentBreakdowns: funnel.segmentBreakdowns.map(publishFunnelRow), suppressedCells: funnel.suppressedCells,
    ...(evidenceDefinition ? { definition: evidenceDefinition } : {}), hypotheses,
    population: { subjects: subjects.length, censored: protectedCount(subjects.length - maturity, k), excludedPreConsent }, gaps };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, specialized); } };
}
export const s074UserActivationLoopback = agent("s074-cohort-evidence-v1", true);
export const genericUserActivationBaseline = agent("generic-activation-cohort-v1", false);
