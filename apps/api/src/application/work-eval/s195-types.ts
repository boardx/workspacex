export type Dimension = "budget" | "headcount" | "roadmap" | "meetingTime";
type AssumptionType = "market" | "customer" | "competitor" | "capability" | "economics" | "regulatory";
type EvidenceKind = "s171-report" | "s008-brief" | "s013-scenarios" | "s155-review" | "document";
type Horizon = { start: string; end: string };
export type Input = {
  strategyDocs: { docRef: string; version: string; asOf: string }[]; horizon: Horizon; locale: "zh-CN" | "en-US";
  statedPriorities?: { id: string; statement: string; docRef: string }[];
  revealedAllocation?: Partial<Record<Dimension, { sourceRef: string }>>;
  evidenceRefs?: { kind: EvidenceKind; ref: string }[]; previousReviewRef?: string; userRequest?: string;
  rolloutReview?: { evidenceRef: string; policyRef?: string };
};
export type Paragraph = { anchor: string; text: string; part?: "diagnosis" | "policy" | "actions";
  scope?: string; choice?: { side: "upper" | "lower"; audience: "enterprise" | "small-business"; label: string } };
export type StrategyArtifact =
  | { kind: "strategy-document"; asOf: string; strategyId: string; paragraphs: Paragraph[];
      priorities: { id: string; label: string; anchor: string; targetShare?: number }[];
      assumptions: { id: string; label: string; type: AssumptionType; supports: string[]; testBy?: string }[];
      bets: { id: string; leadingIndicator?: string; killCriterion?: string; reviewDate?: string; owner?: string }[] }
  | { kind: "strategy-allocation"; strategyId: string; dimension: Dimension; horizon: Horizon;
      rows: { priorityId: string; amount: number; currency?: string }[]; origin: "caller-supplied" | "system-read" }
  | { kind: "strategy-evidence"; strategyId: string; sourceKind: EvidenceKind;
      findings: { assumptionId: string; state: "supported" | "contradicted"; certainty: "confirmed" | "probable" | "uncertain" }[] }
  | { kind: "strategy-prior"; strategyId: string; horizon: Horizon; contradictionIds: string[]; contradictedAssumptions: string[] }
  | { kind: "strategy-rollout-evidence"; strategyId: string; highRiskMisses: number }
  | { kind: "strategy-rollout-policy"; strategyId: string; pauseAtHighRiskMisses: number; manualFallbackWhenPaused: boolean };
export type Decision = { topic: string; whyNow: string; costOfNotDeciding: string; suggestedWorkflow: "W009" | "W003" | "none" };
