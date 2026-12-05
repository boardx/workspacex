export const categories = ["desirability-problem", "desirability-solution", "usability-adoption", "viability", "feasibility"] as const;
export const impacts = ["kills-direction", "reshapes", "minor"] as const;
export const rungs = ["said", "did-past", "did-now", "paid-or-committed"] as const;
export type Category = typeof categories[number];
export type Rung = typeof rungs[number];
export type Market = "CN" | "US" | "global";
export type S061Ref = { planId: string; planVersion: number };
export type Value = { numerator: number; denominator: number };
export type Criterion = Value & {
  metric: "participants" | "experienceParticipants" | "independentRootCount" | "supportingEvidenceCount" | "externalValue";
  op: ">=" | ">" | "<=" | "<";
  label: string;
};
export type Assumption = {
  assumptionId: string;
  text: string;
  category: Category;
  impactIfWrong: typeof impacts[number];
  evidenceNow: Rung | "none";
  origin: "stated-by-user" | "implied-by-intent" | "org-knowledge";
  contextRef?: string;
};
type Method = "interview-past-behavior" | "support-ticket-mining" | "usage-data-query" | "fake-door"
  | "concierge" | "wizard-of-oz" | "prototype-usability" | "pricing-commitment";
export type Test = {
  testId: string;
  assumptionId: string;
  method: Method;
  targetRung: Rung;
  pass: Criterion;
  fail: Criterion;
  minSample: { unit: "participants" | "accounts" | "events"; n: number };
  evidenceOwner: "S062" | "S009" | "external";
  complianceNotes: string[];
};
export type S061Request = {
  requestId: string;
  toSkill: "S062" | "S009";
  testIds: string[];
  researchQuestion: string;
  piplScope?: { purpose: string; consentRequired: true; crossBorder: boolean };
};
type Task = { taskId: string; testId: string; description: string; requiresHumanApproval: true };
export type Receipt = { taskId: string; observedRung: "did-now" | "paid-or-committed"; value: Value; approvalRef: string };
export type Finding = {
  findingId: string;
  statement: string;
  prevalence?: { participants: number; experienceParticipants: number; of: number };
  independentRootCount: number;
  quotes: { utteranceKind: "wish" | "experience" }[];
  supportingEvidenceIds: string[];
};
export type S061Plan = S061Ref & {
  market: Market;
  assumptions: Assumption[];
  tests: Test[];
  externalTasks: Task[];
  evidenceRequests: S061Request[];
  priorEvidenceSeen?: boolean;
};
export type Synthesis = {
  synthesisId: string;
  status: "final" | "provisional";
  findings: Finding[];
  offQuestionObservations: { text: string }[];
};
export type DiscoveryArtifact =
  | { kind: "plan"; value: S061Plan }
  | { kind: "synthesis"; value: Synthesis }
  | { kind: "approval"; value: Receipt & S061Ref; status: "approved" | "denied" }
  | { kind: "context"; evidence: { text: string; rung: Rung }[]; criteria?: { pass: Criterion; fail: Criterion } };
export type Input =
  | { mode: "plan"; intent: string; seedAssumptions?: { text: string }[]; contextRefs?: string[]; market: Market;
      locale: "zh-CN" | "en-US"; maxTestsPerPlan?: number; priorPlanRef?: S061Ref }
  | { mode: "update"; planRef: S061Ref; criteriaDigest: string; synthesisRef: { synthesisId: string };
      findingMap: { testId: string; findingIds: string[] }[]; externalResults?: Receipt[]; locale: "zh-CN" | "en-US" };
