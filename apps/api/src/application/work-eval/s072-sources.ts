import type { FixtureToolbox } from "./fixture-tools";
import { validDate, validPoints } from "./s072-compute";
import type { Data, Definition, Input, Kpi, Metric, Params, Qualified, RoadmapItem } from "./s072-types";

export const error = (code: string, path?: string) => ({ error: { code, ...(path ? { path } : {}) } });
export const reference = (value: string) => /^[\w./:@-]{1,160}$/u.test(value);
export const defaultParams: Params = { baselinePeriods: 8, k: 3, minDenominator: 200, maxMissingRatio: .1, freshnessSlaHours: 24, eventWindowDays: 3 };

export function validate(input: Input, params: Params) {
  if (!Number.isInteger(params.baselinePeriods) || params.baselinePeriods < 6 || params.baselinePeriods > 52) return "params.baselinePeriods";
  if (!Number.isFinite(params.k) || params.k < 2 || params.k > 5) return "params.k";
  if (!Number.isFinite(params.minDenominator) || params.minDenominator < 1) return "params.minDenominator";
  if (!Number.isFinite(params.maxMissingRatio) || params.maxMissingRatio < 0 || params.maxMissingRatio > 1) return "params.maxMissingRatio";
  if (!Number.isFinite(params.freshnessSlaHours) || params.freshnessSlaHours < 0) return "params.freshnessSlaHours";
  if (!Number.isFinite(params.eventWindowDays) || params.eventWindowDays < 0) return "params.eventWindowDays";
  const metrics = new Set(input.metrics.map(row => row.metricId));
  if (metrics.size !== input.metrics.length) return "metrics";
  for (const [i, row] of input.metrics.entries()) {
    if (!reference(row.metricId) || !!row.series === !!row.dataSourceRef || !!row.activationDefinitionRef && !!row.definitionRef) return `metrics[${i}]`;
    if (row.series && !validPoints(row.series)) return `metrics[${i}].series`;
  }
  if (input.mode === "experiment-metric-audit") {
    if (input.metrics.filter(row => row.experimentRole === "primary").length !== 1
      || input.metrics.filter(row => row.experimentRole === "guardrail").length > 5
      || input.metrics.some(row => !row.experimentRole || !row.randomizationUnit?.trim())) return "metrics.experimentRole";
  }
  if (input.mode === "outcome-review" && (!input.roadmapItems?.length || input.roadmapItems.some(row =>
    !reference(row.itemId) || !metrics.has(row.expectedMetricId) || !validDate(row.launchedAt)))) return "roadmapItems";
  if (input.segmentDimensions && new Set(input.segmentDimensions).size !== input.segmentDimensions.length) return "segmentDimensions";
  return undefined;
}

function visible(tools: FixtureToolbox, ref: string, dataset = false) {
  return reference(ref) && tools.has(dataset ? "metrics.read" : "wx_knowledge_read") ? tools.readMetricsArtifact(ref, dataset) : [];
}
const unique = <T>(values: T[]) => values.length === 1 ? values[0] : undefined;

export function qualify(metric: Metric, tools: FixtureToolbox): Qualified {
  const dataSource = metric.dataSourceRef ? "server-data" as const : "caller-declared" as const;
  const denied = (accessError: Qualified["accessError"] = "REF_NOT_FOUND"): Qualified => ({ metric, points: [], dataSource, accessError });
  let data: Data | undefined;
  let definition: Definition | undefined;
  let kpi: Kpi | undefined;
  if (metric.dataSourceRef) {
    const { kind, id } = metric.dataSourceRef;
    if (!tools.has("metrics.read") && tools.metricsReviewContext()?.knownDataIds?.includes(id)) return denied("DATA_ACCESS_DENIED");
    data = unique(visible(tools, id, true).flatMap(row => row.kind === "data" && row.value.id === id
      && row.value.kind === kind && row.value.metricId === metric.metricId ? [row.value] : []));
    if (!data || !validPoints(data.points)) return denied();
  }
  const definitionRef = metric.definitionRef ?? metric.activationDefinitionRef;
  if (definitionRef) {
    const definitions = visible(tools, definitionRef.definitionId).flatMap(row => row.kind === "definition" && row.value.skill === definitionRef.skill
      && row.value.definitionId === definitionRef.definitionId ? [row.value] : []).sort((a, b) => b.version - a.version);
    const version = "version" in definitionRef ? definitionRef.version : definitions[0]?.version;
    definition = unique(definitions.filter(row => row.version === version));
    if (!definition) return denied();
  }
  if (metric.kpiRef) {
    const { kpiId } = metric.kpiRef;
    kpi = unique(visible(tools, kpiId).flatMap(row => row.kind === "kpi" && row.value.kpiId === kpiId ? [row.value] : []));
    if (!kpi) return denied();
  }
  return { metric, definition, kpi, data, points: data?.points ?? metric.series ?? [], dataSource };
}

export function readRoadmap(input: RoadmapItem, tools: FixtureToolbox) {
  if (!input.roadmapRef) return input;
  const id = input.roadmapRef.artifactId;
  const item = unique(visible(tools, id).flatMap(row => row.kind === "roadmap" && row.value.artifactId === id
    ? row.value.items.filter(item => item.itemId === input.itemId) : []));
  return item ? { ...item, experimentResultRef: input.experimentResultRef } : undefined;
}

export function readExperiment(ref: string, metricId: string, tools: FixtureToolbox) {
  return unique(visible(tools, ref).flatMap(row => row.kind === "experiment" && row.value.reportId === ref
    && row.value.metricId === metricId ? [row.value] : []));
}
