import type { SynthesisFinding } from "./s064-types";

export type DirectionInput = { source: "S065"; mapId: string; version: number; oppId: string } | { source: "caller"; text: string };
export type S067Ref = { documentId: string; versionId: string };
export type Constraint = { text: string; kind: "hard" | "soft" };
export type Input = {
  mode: "draft" | "revise" | "readiness";
  frameRef?: { skill: "S064"; frameId: string; version?: number };
  direction?: DirectionInput;
  prdRef?: S067Ref;
  changeRequest?: string;
  priorityRef?: { skill: "S068"; proposalId: string; version: number };
  kpiRefs?: { skill: "S162"; kpiId: string; goalId: string }[];
  evidenceRefs?: { skill: "S063"; synthesisId: string }[];
  constraints?: Constraint[];
  targetPlatforms?: string[];
  locale: "zh-CN" | "en-US";
  market?: "CN" | "US" | "global";
};
export type Goal = { goalId: string; outcome: string; kpiRef?: string; metricPending: boolean };
export type Direction = { source: "S065" | "caller"; ref?: string; text: string };
export type Rationale = { kind: "evidence"; findingIds: string[]; ceiling: SynthesisFinding["assertionCeiling"] }
  | { kind: "frame-struggle"; index: number } | { kind: "assumption" };
export type Criterion = {
  criterionId: string; given: string; when: string; then: string;
  polarity: "positive" | "negative"; verifiableBy: "e2e" | "unit" | "manual-check" | "analytics"; goalId?: string;
};
export type Requirement = {
  requirementId: string; text: string; rationale: Rationale;
  story?: { text: string; check: { specificActor: boolean; noUiWidget: boolean; hasBenefit: boolean; notInternal: boolean; small: boolean } };
  changeKind?: "new" | "reworded" | "semantics-changed"; flags: "implementationLeak"[]; acceptance: Criterion[];
};
export type NonGoal = { text: string; reason: "low-impact" | "too-complex" | "separate-initiative" | "premature" | "frame-excluded" };
export type Retired = { requirementId: string; reason: string; retiredInVersion: string };
export type Question = { questionId: string; text: string; owner: "engineering" | "design" | "legal" | "data" | "stakeholder"; blocking: boolean };
export type Invocation = { kind: "workflow"; workflowId: "W029" | "W030"; runId: string } | { kind: "chat"; agentVersionId: string };
export type S067Snapshot = {
  documentId: string; versionId: string; problem: { frameRef: string; text: string }; direction: Direction;
  goals: Goal[]; nonGoals: NonGoal[]; requirements: Requirement[]; retired: Retired[];
  constraints: Constraint[]; openQuestions: Question[]; timelineImpact?: string; targetPlatforms?: string[]; market?: Input["market"];
};
export type PrdArtifact =
  | { kind: "prd"; value: S067Snapshot }
  | { kind: "kpi"; value: { kpiId: string; goalId: string; outcome: string } }
  | { kind: "scope-approval"; value: S067Ref & { changeDigest: string; status: "approved" | "denied" } };
export type Blocker = { kind: "blocking-question" | "vague-criterion" | "implementation-leak" | "no-criterion" | "metric-pending"; ref: string };
export type DraftContext = {
  actor: string;
  zh: boolean;
  constraints: Constraint[];
  evidence: { id: string; finding: SynthesisFinding }[];
  struggles: { text: string; grounding: Rationale }[];
};
