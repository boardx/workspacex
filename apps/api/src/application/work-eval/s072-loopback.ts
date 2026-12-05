import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { dateOnly, historicalValues, movementAgainstBand, periodCount, resolveWindow, sampleSummary, shiftPeriod, summarize } from "./s072-compute";
import { defaultParams, error, qualify, readExperiment, readRoadmap, validate } from "./s072-sources";
import { comparableQuality, evaluateMetric, sampleFloor } from "./s072-verdict";
import { noiseBandScriptVersion } from "./s072/noise-band.mjs";
import type { Input, Params, Qualified, RoadmapItem, Verdict, S072Window } from "./s072-types";

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return Object.fromEntries(entries.map(([key, field]) => [key, sorted(field)]));
}
const digest = (value: unknown) => fingerprint(sorted(value));
const unavailable = (row: Verdict) => row.verdict === "untrusted" || row.verdict === "incomparable";

function experimentAudit(qualified: Qualified[], results: ReturnType<typeof evaluateMetric>[], window: S072Window, params: Params) {
  return qualified.map((item, i) => {
    const result = results[i];
    const metric = item.metric;
    const unit = item.definition?.unit;
    const randomizationUnit = metric.randomizationUnit;
    const unitMismatch = unit && randomizationUnit && unit !== randomizationUnit ? { metricUnit: unit, randomizationUnit } : undefined;
    const historic = result?.historic ?? [];
    const baseline = sampleSummary(historic.map(row => row.value));
    const blockers: string[] = [];
    if (!result || unavailable(result.value)) blockers.push("metric-not-trusted");
    if (unitMismatch) blockers.push("unit-mismatch");
    if (!unit) blockers.push("unit-not-verified");
    if (baseline.baseline === null || historic.length < 6) blockers.push("baseline-insufficient");
    if (result?.value.movement === "insufficient-sample") blockers.push("denominator-insufficient");
    if (metric.experimentRole === "guardrail") {
      const stride = window.grain === "day" ? 7 : 1;
      const start = shiftPeriod(window.current.start, window.grain, -stride * params.baselinePeriods);
      const priorQuality = comparableQuality(item, { start, end: window.current.start });
      if (priorQuality.length || historic.length < params.baselinePeriods) blockers.push("historical-guardrail-untrusted");
    }
    return { metricId: metric.metricId, role: metric.experimentRole, experimentReady: !blockers.length, baseline: baseline.baseline,
      ...(metric.aggregation === "mean" && baseline.sd !== undefined ? { sd: baseline.sd } : {}),
      baselineSource: item.dataSource, ...(unitMismatch ? { unitMismatch } : {}), blockers };
  });
}

type OutcomeResult = "not-measurable" | "no-detectable-change" | "moved-as-expected" | "moved-opposite";
function reviewOutcomes(items: RoadmapItem[], qualified: Qualified[], verdicts: Verdict[], window: S072Window, params: Params, tools: FixtureToolbox) {
  const outcomes = [];
  const inaccessible: string[] = [];
  for (const raw of items) {
    const input = readRoadmap(raw, tools);
    const target = input ?? raw;
    const source = qualified.find(row => row.metric.metricId === target.expectedMetricId);
    const verdict = verdicts.find(row => row.metricId === target.expectedMetricId);
    let result: OutcomeResult = "not-measurable";
    let experimentResultRef: string | undefined;
    if (!input) inaccessible.push(raw.itemId);
    else if (input.experimentResultRef) {
      const experiment = readExperiment(input.experimentResultRef.reportId, input.expectedMetricId, tools);
      if (!experiment) inaccessible.push(input.itemId);
      else {
        experimentResultRef = experiment.reportId;
        result = experiment.result === "inconclusive" ? "not-measurable" : experiment.result === "flat" ? "no-detectable-change"
          : experiment.result === input.expectedDirection ? "moved-as-expected" : "moved-opposite";
      }
    } else if (source && verdict && !unavailable(verdict) && input.launchedAt < window.current.end) {
      let start = window.current.start;
      while (start < input.launchedAt && start < window.current.end) start = shiftPeriod(start, window.grain, 1);
      const post = { start, end: window.current.end };
      const width = periodCount(post, window.grain);
      const flagged = new Set(source.data?.qualityIssues?.map(row => row.periodStart));
      const eligible = source.points.filter(row => !flagged.has(row.periodStart));
      const current = summarize(eligible, post, window.grain, source.metric.aggregation);
      const minimum = sampleFloor(source, params);
      let cutoff = start;
      while (cutoff > input.launchedAt) cutoff = shiftPeriod(cutoff, window.grain, -1);
      const prior = historicalValues(eligible, { start: cutoff, end: shiftPeriod(cutoff, window.grain, width) }, window.grain,
        source.metric.aggregation, params, minimum, source.definition?.definitionChanges);
      const inferred = movementAgainstBand(current.missing.length ? null : current.value, prior.map(row => row.value), params.k,
        source.metric.aggregation !== "ratio" || current.denominator !== undefined && current.denominator >= minimum);
      if (inferred.movement === "flat") result = "no-detectable-change";
      if (inferred.movement === "down" || inferred.movement === "up") result = inferred.movement === input.expectedDirection ? "moved-as-expected" : "moved-opposite";
    }
    outcomes.push({ itemId: target.itemId, metricId: target.expectedMetricId, result,
      basis: experimentResultRef ? "experiment-result" : "noise-band", ...(experimentResultRef ? { experimentResultRef } : {}) });
  }
  return { outcomes, inaccessible };
}

function identifyEcosystemTension(values: Verdict[], sources: Qualified[], zh: boolean) {
  for (const [i, source] of sources.entries()) {
    const row = values[i];
    if (!source.kpi?.ecosystemSide || !row || !["up", "down"].includes(row.movement)) continue;
    const peers = sources.flatMap((other, j) => {
      const value = values[j];
      return other.kpi?.ecosystemSide && other.kpi.ecosystemSide !== source.kpi?.ecosystemSide && value
        && (row.movement === "up" && value.movement === "down" || row.movement === "down" && value.movement === "up")
        ? [value.metricId] : [];
    });
    if (!peers.length) continue;
    const text = zh ? `生态两侧的观测方向相反，需与 ${peers.join("、")} 联合核对。`
      : `Opposing directions across ecosystem sides; review alongside ${peers.join(", ")}.`;
    if (row.decomposition) row.decomposition.ecosystemTension = text;
    else row.notes = [...row.notes ?? [], text];
  }
}

function report(raw: Input, tools: FixtureToolbox, specialized: boolean) {
  const zh = raw.locale === "zh-CN";
  const params = { ...defaultParams, ...raw.params };
  const asOf = tools.now();
  if (!Number.isFinite(Date.parse(asOf))) return error("INPUT_INVALID", "runtime.asOf");
  const path = validate(raw, params);
  if (path) return error("INPUT_INVALID", path);
  const window = resolveWindow(raw.window, dateOnly(asOf));
  if (!window) return error("INPUT_INVALID", "window");
  const safeInput = { ...raw, eventLog: raw.eventLog?.filter(event => Number.isFinite(Date.parse(event.at))) };
  const qualified = raw.metrics.map(metric => qualify(metric, tools));
  if (qualified.every(row => row.accessError)) {
    const code = qualified.every(row => row.accessError === "DATA_ACCESS_DENIED") ? "DATA_ACCESS_DENIED" : "REF_NOT_FOUND";
    return error(code);
  }
  const results = qualified.map(row => evaluateMetric(row, safeInput, window, params, specialized));
  const verdicts = results.map(row => row.value);
  identifyEcosystemTension(verdicts, qualified, zh);
  const openQuestions = verdicts.filter(row => row.explanation.kind === "unexplained").map(row => ({
    id: `event-${row.metricId}`, metricId: row.metricId, question: zh ? "有哪些已登记事件与变化窗口、驱动分群同时重合？"
      : "Which logged events overlap the change window and the driving segment?",
  }));
  const outcomeReview = raw.mode === "outcome-review" ? reviewOutcomes(raw.roadmapItems ?? [], qualified, verdicts, window, params, tools) : undefined;
  if (outcomeReview?.outcomes.length && outcomeReview.inaccessible.length === outcomeReview.outcomes.length) return error("REF_NOT_FOUND");
  for (const id of outcomeReview?.inaccessible ?? []) {
    const row = outcomeReview?.outcomes.find(entry => entry.itemId === id);
    if (row) openQuestions.push({ id: `roadmap-${id}`, metricId: row.metricId,
      question: zh ? "核对授权路线图或实验结果的引用。" : "Verify the authorized roadmap or experiment reference." });
  }
  const rank = { L0: 0, L1: 1, L2: 2, unresolved: 3 };
  if (raw.mode === "periodic") verdicts.sort((a, b) => rank[a.level ?? "unresolved"] - rank[b.level ?? "unresolved"]);
  const headline = verdicts.filter(row => !unavailable(row) && ["up", "down", "flat"].includes(row.movement)
    && (raw.mode !== "periodic" || row.level === "L0" || row.level === "L1")).slice(0, 5).map(row => ({
      metricId: row.metricId,
      sentence: row.reasons.includes("simpson") ? zh ? "以主要分群观测为准，总量与分群方向相反。" : "Use cohort observations; the aggregate moves in the opposite direction."
        : row.movement === "flat" ? zh ? "当前值在历史噪声带内。" : "The current value is inside the historical noise band."
        : zh ? `当前值${row.movement === "up" ? "高于" : "低于"}历史噪声带。`
        : `The current value is ${row.movement === "up" ? "above" : "below"} the historical noise band.`,
    }));
  const evidence = qualified.map(row => ({ definition: row.definition, kpi: row.kpi, data: row.data, points: row.points, accessError: row.accessError }));
  const inputDigest = digest({ input: safeInput, asOf: dateOnly(asOf), window, params, evidence, historic: results.map(row => row.historic), outcomes: outcomeReview });
  const reportVersion = tools.metricsReviewContext()?.reportVersion ?? 1;
  if (!Number.isSafeInteger(reportVersion) || reportVersion < 1) return error("OUTPUT_INVARIANT_VIOLATION");
  const reportId = `metrics-review-${digest([inputDigest, reportVersion]).slice(0, 20)}`;
  const body = { reportId, reportVersion, mode: raw.mode, window, headline, verdicts, openQuestions,
    recommendedChecks: results.flatMap(row => row.checks),
    ...(verdicts.every(unavailable) ? { errorCode: "NO_EVALUABLE_METRIC" } : {}),
    ...(raw.mode === "experiment-metric-audit" ? { experimentReadiness: experimentAudit(qualified, results, window, params) } : {}),
    ...(outcomeReview ? { outcomeReviews: outcomeReview.outcomes } : {}),
    computeReceipt: { script: "noise-band.mjs", scriptVersion: noiseBandScriptVersion, inputDigest },
  };
  return { ...body, reportDigest: digest(body) };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return report(input as unknown as Input, tools, specialized); } };
}
export const s072MetricsReviewLoopback = agent("s072-trust-and-noise-review-v1", true);
export const genericMetricsReviewBaseline = agent("generic-metrics-summary-v1", false);
