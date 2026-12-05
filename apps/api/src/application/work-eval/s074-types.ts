import type { WireFunnelStep } from "./s074/activation-wire.mjs";

export type Unit = "user" | "account";
export type Retention = { event: string; horizonDays: number; activeRule: "any" | { minCount: number } };
export type S074Candidate = { event: string; threshold: number; windowDays: number; accountRule?: { minUsers: number } };
export type Taxonomy = { event: string; description: string };
export type Consent = { preConsentEventsDropped: boolean | "unknown"; droppedShare?: number };
export type Test = { pValue: number; ciLow: number; ciHigh: number; alpha: number };
export type Experiment = {
  experimentId: string; arms: { armId: string; n: number; activated: number; retained: number | null }[];
  activationTest: Test; retentionTest: Test | null; retentionMatured: boolean;
};
export type Input = {
  mode: "define" | "diagnose" | "readout"; locale: "zh-CN" | "en-US"; jurisdiction?: "CN" | "US" | "other"; unit: Unit;
  dataset: { datasetRef: string; dataCutoff: string; subjectIdKind: "pseudonymous"; eventTaxonomy: Taxonomy[]; consentCoverage: Consent };
  retention?: Retention; candidates?: S074Candidate[]; funnelSteps?: WireFunnelStep[]; ordered?: boolean;
  timeBudgetMinutes?: number; segmentKeys?: string[]; activationDefinitionRef?: string; experimentResult?: Experiment; kMin?: number;
};
export type Event = { event: string; minute: number; pseudonym?: string };
export type S074Subject = { pseudonym: string; joinedAt: string; events: Event[]; segments?: Record<string, string>; sensitive?: boolean };
export type Dataset = {
  datasetRef: string; cutoff: string; unit: Unit; identityKind: "pseudonymous" | "raw";
  eventUnits: Record<string, Unit>; consent: Consent; excludedPreConsent?: number; diagnosisWindowDays?: number;
  subjects?: S074Subject[];
  segmentLabels?: Record<string, string[]>;
  /** Compact synthetic fixtures are expanded inside the data boundary. */
  groups?: (Omit<S074Subject, "pseudonym"> & { count: number })[];
};
export type Evidence = {
  coverage: number; retainedIfReached: number; retainedIfNot: number; lift: number; liftCi95: [number, number]; precision: number; recall: number; f1: number;
};
export type Definition = S074Candidate & { definitionId: string; kind: "aha" | "habit"; causalStatus: "correlational" | "experiment-supported";
  evidence: Evidence; retention: Omit<Retention, "activeRule"> };
export type ActivationArtifact =
  | { kind: "dataset"; value: Dataset }
  | { kind: "definition"; value: { unit: Unit; definition: Definition; retention: Retention } }
  | { kind: "experiment"; value: { unit: Unit; datasetRef: string; definitionId: string; retention: Retention; result: Experiment } };
export type Rejection = "bar-too-low" | "bar-too-high" | "small-cell" | "no-lift";
export type Scored = { candidate: S074Candidate; eligible: number; censored: number; evidence?: Evidence; reason?: Rejection };
export type FunnelRow = { funnelStepKey: string; reached: number | null; conversionFromPrev: number | null; medianMinutesFromStart: number | null;
  withinBudget?: number | null; stillOpen: number | null };
export type DropOff = { funnelStepKey: string; lost: number; score: number; segmentContrast: { key: string; worst: string; best: string; gapPp: number } | null };
export type SegmentRow = { key: string; label: string; funnelStepKey: string; eligible: number; reached: number; suppressed: boolean };
