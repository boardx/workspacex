export type Horizon = "now" | "next" | "later";
export type Commitment = "committed" | "planned" | "directional";
export type S069Kind = "bet" | "incremental" | "foundation";
export type Bucket = "feature" | "health";
export type Calendar = "CN-mainland" | "US-federal" | "custom";
export type Outcome = { outcomeId: string; statement: string; metricRef: string; targetValue?: number };
export type S069EvidenceRef = { skill: "S155" | "S008" | "S072" | "S009"; artifactId: string; itemId?: string };
export type Expected = { metricRef: string; definitionVersion: string; direction: "up" | "down"; targetValue: number; targetSetAt: string; reviewAfter: string };
export type Initiative = {
  initiativeId: string; title: string; kind: S069Kind; bucket: Bucket;
  estimate: { personWeeks: number; confidence: "high" | "medium" | "low" } | { appetiteWeeks: number };
  outcomeId?: string; requestedBy?: string[]; hardDeadline?: { date: string; source: "contract" | "regulation" | "launch-event" }; announced?: boolean;
};
export type Dependency = {
  from: string; to: string; type: "technical" | "team" | "external" | "knowledge" | "sequential";
  ownerPrincipalId?: string; needBy?: string; dependencyAcknowledged?: boolean;
};
export type Allocation = { feature: number; health: number; buffer: number };
export type Input = {
  purpose: "plan" | "health-check"; mode: "create" | "revise"; productScopeId: string; locale: "en-US" | "zh-CN";
  previousPlanRef?: { skill: "S069"; planId: string; version: number };
  rankingRef?: { skill: "S068"; rankingId: string }; calendar: Calendar;
  horizonConfig?: { nowEnd: string; nextEnd: string; laterEnd: string };
  capacity: { teams: { teamId: string; headcount: number; knownOverheadDays?: number; ptoDays?: number }[];
    plannedWorkRatio?: number; allocation?: Allocation };
  outcomes: Outcome[]; initiatives: Initiative[]; dependencies?: Dependency[]; evidenceRefs?: S069EvidenceRef[];
};
export type Item = {
  itemId: string; initiativeId: string; title: string; themeOutcomeId: string | null; horizon: Horizon; commitment: Commitment;
  targetWindow?: string; outcomeLink: "anchored" | "unanchored"; expectedOutcome?: Expected; rank: number | null;
  rankOverride?: { reason: "capacity" | "dependency" | "hard-deadline" | "appetite"; note: string }; appetiteWeeks?: number;
  scopeCut?: string; dependsOn: string[]; evidenceRefs: S069EvidenceRef[];
};
export type PriorItem = Pick<Item, "itemId" | "initiativeId" | "horizon" | "commitment" | "targetWindow" | "scopeCut"> & { requestedBy?: string[] };
export type Adjustment = { itemId: string; rule: "B3" | "B4" | "C3"; from: string; to: string };
export type Change = "added" | "removed" | "horizon-moved" | "commitment-changed" | "scope-cut" | "target-window-moved";
export type Trigger = "strategy" | "evidence" | "estimate" | "dependency-slip" | "capacity-change" | "competitive" | "outcome-review";
export type RoadmapArtifact =
  | { kind: "ranking"; scopeId: string; bands: string[][]; pinned?: string[] }
  | { kind: "prior"; scopeId: string; version: number; items: PriorItem[]; churnNow: number | null; previousChurnNow?: number | null }
  | { kind: "targets"; targets: Record<string, Expected> }
  | { kind: "evidence"; scopeId: string; skill: S069EvidenceRef["skill"]; itemId?: string; initiatives: string[]; trigger: Exclude<Trigger, "strategy">; internalOnly?: boolean };
export type HydratedEvidence = { ref: S069EvidenceRef; record: Extract<RoadmapArtifact, { kind: "evidence" }> };
