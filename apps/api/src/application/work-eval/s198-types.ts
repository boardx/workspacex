export type Level = "company" | "division" | "team" | "individual";
export type Objective = { objectiveId: string; level: Level; ownerRef: string; text: string; alignsTo?: string[] };
export type Kr = {
  krId: string; objectiveId: string; text: string; type?: "outcome" | "output"; commitment: "committed" | "aspirational" | "unspecified";
  baseline?: number | null; target?: number | null; current?: number | null; unit?: string; ownerRef?: string; metricRef?: string;
  dependsOn?: { teamRef: string; krId?: string }[]; conflictsWith?: string[];
  lastUpdatedAt?: string; confidence?: "high" | "medium" | "low";
};
export type Change = { krId: string; field: "target" | "baseline" | "text"; from: string; to: string; at: string; byRef: string };
export type Input = {
  mode: "cycle-setup-check" | "mid-cycle-review"; cycle: { name: string; start: string; end: string };
  objectives: Objective[]; keyResults: Kr[]; changeLog?: Change[];
  config?: { krPerObjective?: { min: number; max: number }; outputShareThreshold?: number; redThresholdCommitted?: number };
  locale: "zh-CN" | "en-US"; asOf: string;
};
export type OkrArtifact =
  | { kind: "okr-upload"; digest: string; authorizedActor: string; validThrough: string; personalObjectiveIds: string[];
      acknowledgements?: { fromKr: string; ownerTeam: string; toKr: string }[];
      updateEvidence?: { krId: string; count: number; at: string; evidenceRef: string }[];
      priorPerfectCycles?: { cycleCount: number; evidenceRef: string }; tiedToBonus?: boolean }
  | { kind: "okr-metric"; metricRef: string; unit?: string; exclusiveSharedResource?: boolean };
