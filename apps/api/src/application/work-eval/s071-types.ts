export type Metric = {
  metricId: string; metricRef?: { skill: "S072"; reportId: string }; column: string; numerator?: string; denominator?: string;
  kind: "proportion" | "mean" | "ratio"; baseline: number; sd?: number; unit: string; practicalThreshold: number;
  direction: "increase" | "decrease"; nonInferiorityMargin?: number;
};
export type Risk = "reversible-low" | "reversible-high" | "irreversible";
export type Input = {
  mode: "online-ab" | "cluster" | "switchback" | "usability-comparison";
  domainProfile?: "product" | "ux" | "learning";
  change: { summary: string; changeRisk: Risk; touchesPricing: boolean; isEstablishedPractice: boolean;
    sourceHypothesisRef?: { skill: "S074"; reportId: string; hypothesisId: string } };
  units: { randomizationUnit: string; analysisUnit: string; exposureTrigger: string; triggerRate?: number;
    analysisPopulation?: "triggered" | "all-assigned"; meanClusterSize?: number; icc?: number };
  interference: { sharedSupply: boolean; socialOrCollab: boolean; sharedInstructor: boolean; carryoverWashoutMinutes?: number };
  dataBinding: { unitKey: string; armColumn: string }; schedule: { plannedStartAt: string }; primarySided?: "two-sided" | "one-sided";
  metrics: { primary: Metric; guardrails: Metric[]; secondary?: Metric[] };
  traffic: { eligibleUnitsPerDay: number; trafficFraction: number; maxDurationDays: number; minDurationDays?: number;
    baselineRef?: { skill: "S157" | "S072"; reportId: string } };
  arms: { armId: string; isControl: boolean; weight: number }[];
  alpha?: number; power?: number; stopping?: { kind: "fixed-horizon" } | { kind: "group-sequential"; looks: number };
  requestedPeeking?: boolean; jurisdiction?: "CN" | "US" | "other"; participantsIncludeMinors?: boolean;
  fundingSource?: "us-federal" | "other" | "none" | "unknown";
};
export type TestArtifact =
  | { kind: "baseline"; skill: "S157" | "S072"; metricId: string; baseline: number; sd?: number }
  | { kind: "metric"; metricId: string; column: string; unit: string; metricKind: Metric["kind"] }
  | { kind: "hypothesis"; hypothesisIds: string[] };
export type ExperimentContext = {
  workflow?: "W031"; profile?: Input["domainProfile"]; algorithmOptOutProtected?: boolean;
  amendment?: { designId: string; fromVersion: number; afterUnblinding: boolean; reason: string };
};
export type Units = Pick<Input["units"], "randomizationUnit" | "analysisUnit" | "exposureTrigger"> & {
  design: "individual" | "cluster" | "switchback" | "geo" | "within-subject";
  clusterAdjustment?: { designEffect: number; icc: number; meanClusterSize: number }; carryoverWashoutMinutes?: number;
};
export type Rewrite = { from: string; to: string; why: string };
