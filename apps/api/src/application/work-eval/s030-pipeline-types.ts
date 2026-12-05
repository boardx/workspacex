export type ScopeKind = "self" | "team" | "org" | "record-set";
export type Scope = { kind: ScopeKind; teamId?: string; ownerIds?: string[]; recordIds?: string[] };
export type S030Window = { start: string; end: string };
export type Money = { amount: number; currency: string };
export type EvidenceKind = "field" | "document" | "meeting-note" | "email";
export type Criterion = { id: string; label: string; evidenceKind: EvidenceKind; field?: string };
export type Stage = {
  name: string; order: number; terminal?: "won" | "lost"; procurementRegime?: "public-tender" | "standard";
  exitCriteria: Criterion[];
};
export type StageModel = { stages: Stage[]; qualificationFramework?: { name: "MEDDICC" | "BANT" | "custom"; elements: { id: string; label: string }[] } };
export type Evidence = { criterionId: string; ref: string; excerpt: string; observedAt: string };
export type StageEntry = { stage: string; enteredAt: string };
export type CloseEvent = { changedAt: string; from: string; to: string };
export type Opportunity = {
  opportunityId: string; sourceRecordRef: string; ownerId: string; accountId: string; stage: string;
  amount: number | null; currency: string; closeDate: string; createdAt: string; status: "open" | "won" | "lost";
  stageHistory?: StageEntry[]; closeDateHistory?: CloseEvent[]; closeDateChangeCount?: number;
  lastActivityAt?: string; nextStep?: string; contactRoles?: { contactRef: string; role?: string }[];
  evidence?: Evidence[];
};
export type SnapshotRow = Pick<Opportunity, "opportunityId" | "stage" | "closeDate" | "amount">;
export type Closed = {
  opportunityId: string; stageHistory: StageEntry[]; outcome: "won" | "lost"; amount: number | null;
  closedAt: string; currency?: string;
};
export type Hygiene = { sourceRecordRef: string; verdict: "usable" | "usable-with-caveats" | "quarantine"; ruleIds: string[] };
export type Forecast = { opportunityId: string; category: string; amount: Money | "blank" };
export type ReviewInput = {
  mode: "weekly" | "forecast-challenge"; asOf: string; window?: S030Window;
  period?: S030Window & { fiscalYear: number; quarter?: 1 | 2 | 3 | 4 }; scope: Scope;
  stageModel?: StageModel; opportunities?: Opportunity[];
  priorSnapshot?: { snapshotId: string; takenAt: string; opportunities: SnapshotRow[] };
  closedHistory?: Closed[];
  baseline?: { stageMedianDays?: Record<string, { median: number; n: number }> };
  hygieneReport?: { reportRef: string; recordVerdicts: Hygiene[] };
  forecastDraft?: { draftRef: string; deals: Forecast[] };
  evidenceFreshDays?: number; focusLimit?: number; jurisdiction?: "CN" | "US" | "other";
};
export type PipelineFixture = {
  actorId: string; origin: "chat" | "workflow"; teamOwners?: Record<string, string[]>; orgOwners?: string[];
  crm?: { state: "ok" | "unavailable"; opportunities: Opportunity[]; stageModel?: StageModel };
  historicalOwners?: Record<string, string>;
};
export type PipelineDoc = { opportunityId: string; criterionId: string; kind: Exclude<EvidenceKind, "field"> };
export type Movement = "advancing" | "steady" | "stalled" | "slipping" | "regressed" | "insufficient-data";
export type AgingBasis = "stage-entry" | "created-date";
export type CriterionResult = { criterionId: string; state: "confirmed" | "assumed" | "unknown"; evidenceRef?: string; excerpt?: string };
export type Deal = {
  opportunityId: string; sourceRecordRef: string; ownerId: string; stage: string; amount: Money | "blank"; closeDate: string;
  movement: Movement; movementBasis: string[]; agingBasis: AgingBasis; criteria: CriterionResult[]; evidenceGap: string[];
  hygieneVerdict?: Omit<Hygiene, "sourceRecordRef">; lastActivityAt?: string;
};
export type ReviewedDeal = { input: Opportunity; deal: Deal; daysInStage: number };
