export type Range = { start: string; end: string };
export type Grain = "day" | "week" | "month";
export type S072Window = { current: Range; comparison: Range; grain: Grain };
export type Point = { periodStart: string; value: number; numerator?: number; denominator?: number; segment?: Record<string, string> };
export type Metric = {
  metricId: string;
  kpiRef?: { skill: "S162"; kpiId: string };
  definitionRef?: { skill: "S166"; definitionId: string; version: number };
  activationDefinitionRef?: { skill: "S074"; definitionId: string };
  aggregation: "ratio" | "mean" | "count" | "cumulative";
  series?: Point[];
  dataSourceRef?: { kind: "report" | "query"; id: string };
  experimentRole?: "primary" | "guardrail";
  randomizationUnit?: string;
};
export type Event = { eventId: string; at: string; kind: "release" | "incident" | "campaign" | "definition-change" | "holiday" | "other";
  scope?: Record<string, string>; sourceRef?: string };
export type RoadmapItem = { itemId: string; roadmapRef?: { skill: "S069"; artifactId: string }; expectedMetricId: string;
  expectedDirection: "up" | "down"; launchedAt: string; experimentResultRef?: { skill: "S161"; reportId: string } };
export type Input = {
  mode: "periodic" | "experiment-metric-audit" | "outcome-review";
  window: Omit<S072Window, "comparison"> & { comparison?: Range };
  metrics: Metric[];
  segmentDimensions?: string[];
  eventLog?: Event[];
  roadmapItems?: RoadmapItem[];
  params?: Partial<Params>;
  locale: "zh-CN" | "en-US";
  market?: "CN" | "US" | "global";
};
export type Params = { baselinePeriods: number; k: number; minDenominator: number; maxMissingRatio: number;
  freshnessSlaHours: number; eventWindowDays: number };
export type Definition = { skill: "S166" | "S074"; definitionId: string; version: number; unit: string; action?: string;
  definitionChanges?: string[]; taxBasis?: "inclusive" | "exclusive"; precedingTaxBasis?: "inclusive" | "exclusive" };
export type Kpi = { kpiId: string; level: "L0" | "L1" | "L2"; direction: "up" | "down" | "band";
  thresholds?: { minSampleSize?: number; warning?: number; lower?: number; upper?: number };
  target?: { value: number }; parentKpiId?: string; ecosystemSide?: string };
export type Data = { id: string; kind: "report" | "query"; metricId: string; points: Point[];
  qualityIssues?: { periodStart: string; kind: "stale" | "incomplete" }[];
  comparisonCalendars?: { currentStart: string; range: Range; alignment: "lunar" | "calendar" }[] };
export type MetricsArtifact =
  | { kind: "definition"; value: Definition }
  | { kind: "kpi"; value: Kpi }
  | { kind: "data"; value: Data }
  | { kind: "roadmap"; value: { artifactId: string; items: Omit<RoadmapItem, "experimentResultRef" | "roadmapRef">[] } }
  | { kind: "experiment"; value: { reportId: string; metricId: string; result: "up" | "down" | "flat" | "inconclusive" } };
export type Movement = "up" | "down" | "flat" | "no-baseline" | "insufficient-sample" | "not-evaluated";
export type VerdictKind = "healthy" | "watch" | "concern" | "incomparable" | "untrusted";
export type S072Reason = "no-definition" | "definition-changed" | "stale" | "incomplete" | "out-of-band-bad"
  | "out-of-band-good" | "wow-yoy-conflict" | "below-threshold" | "simpson" | "vanity-risk";
export type Explanation = { kind: "temporally-associated"; eventIds: string[]; text: string; sources: { eventId: string; sourceRef: string }[] } | { kind: "unexplained" | "not-needed" };
export type Decomposition = { dimension: string; primaryDriver: "rate" | "mix-shift" | "mixed";
  segments: { key: string; rateContribution: number; mixContribution: number }[];
  simpsonFlag: boolean; ecosystemTension?: string };
export type Verdict = { metricId: string; level?: Kpi["level"]; definition: { ref: string | null; version: number | null; source: Definition["skill"] | "caller-declared" | "none" };
  verdict: VerdictKind; reasons: S072Reason[]; current: number | null; comparisonWoW: number | null; comparisonYoY: number | null; target: number | null;
  movement: Movement; noiseBand?: { low: number; high: number; periods: number; k: number };
  decomposition?: Decomposition; additionalDecompositions?: Decomposition[]; explanation: Explanation;
  confidence: "high" | "medium" | "low"; dataSource: "server-data" | "caller-declared"; notes?: string[];
  missingDates?: string[]; definitionChangedAt?: string[]; comparisonAlignment?: "lunar" | "calendar" | "not-available" };
export type Check = { metricId: string; action: "investigate-segment" | "verify-instrumentation" | "request-definition-fix" | "run-experiment" | "escalate-to-owner"; detail: string };
export type Qualified = { metric: Metric; definition?: Definition; kpi?: Kpi; data?: Data; points: Point[];
  dataSource: Verdict["dataSource"]; accessError?: "REF_NOT_FOUND" | "DATA_ACCESS_DENIED" };
