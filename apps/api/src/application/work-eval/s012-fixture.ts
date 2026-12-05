import type { Certainty, Reversibility } from "./s012-decision-policy";

export type Governance = "individual" | "committee" | "board" | "party-committee-collective";
export type BriefProfile = "executive" | "decision-science" | "process-change" | "requirements";
export type S012Omission = "unauthorized" | "expired" | "withdrawn" | "insufficient-certainty" | "citation-reverify-failed";
export type EvidenceBasis = { kind: "claim" | "finding" | "assumption"; id: string };
export type Assessment = {
  optionId: string;
  criterionId: string;
  rating: "better" | "same" | "worse";
  basis: EvidenceBasis;
  loadBearing?: boolean;
  utility?: number;
};
export type DecisionAssumption = {
  assumptionId: string;
  text: string;
  loadBearing: boolean;
  optionId: string;
  ifFalse?: string;
  howToTest?: string;
  testDays?: number;
  testCost?: number;
};
export type ReviewTrigger = { metric: string; threshold: string; checkBy: string };
export type DecisionArtifact =
  | { kind: "claims"; claims: {
    claimId: string; sourceIds: string[]; condition?: string; certainty: Certainty;
    allowedAssertion: "state" | "likely" | "preliminary" | "hypothesis-only" | "omit";
    unverified?: boolean;
  }[] }
  | { kind: "findings"; findings: { findingId: string; sourceId: string; confidence: "high" | "medium" | "low" }[] }
  | { kind: "citation"; deniedAudience?: string[]; state?: "expired" | "withdrawn" | "citation-reverify-failed" }
  | { kind: "risk"; risks: { level: string; appliesToOptionIds: string[] }[] }
  | { kind: "prior"; options: { optionId: string; reviewTrigger: ReviewTrigger; killCriteria?: string }[];
    screenedOut: { optionId: string }[]; recommendation: { optionId: string | null }; assumptions: DecisionAssumption[];
    authorizedInterrupt?: { requestId: string; selectedOptionId: string } };
export interface DecisionBriefFixture {
  authorizationAvailable?: boolean;
  deniedProjects?: string[];
  verifiedAudience?: string[];
  projectRoles?: Record<string, "member" | "facilitator" | "groupLead" | "observer">;
  governance?: Governance;
  profile?: BriefProfile;
  scopeExcludes?: string;
  reversibility?: { level: Reversibility; reason: string };
  baselineCost?: string;
  costOfDelay?: { detail: string; maxWaitDays: number; maxTestCost: number };
  sandboxAvailable?: boolean;
  compatibleOptions?: [string, string][];
  assessments?: Assessment[];
  assumptions?: DecisionAssumption[];
  numericConstraints?: {
    constraintId: string;
    maximum: number;
    valuesByOption: Record<string, number>;
  }[];
  constraintChecks?: { optionId: string; constraintId: string; outcome: "satisfied" | "violated" }[];
  reviewTriggers?: Record<string, ReviewTrigger>;
}
