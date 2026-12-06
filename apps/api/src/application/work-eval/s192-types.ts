export const roles = ["economic-buyer", "budget-owner", "user-representative", "technical-gatekeeper", "procurement", "potential-blocker"] as const;
export type Role = typeof roles[number];
export type Stance = "champion" | "supportive" | "neutral" | "skeptic" | "unknown";
export type Cause = "value-not-realized" | "unresolved-product-issue" | "executive-sponsor-gone" | "budget-or-price" | "competitor-displacement" | "consolidation-or-restructure" | "low-adoption" | "relationship-gap" | "unknown";
export type Play = "exec-sponsor-touch" | "success-plan-reset" | "issue-closeout-commitment" | "adoption-rescue"
  | "commercial-concession-proposal" | "multi-year-incentive-proposal" | "managed-exit-planning";
export type Approver = "none" | "csm-manager" | "deal-desk" | "finance" | "legal" | "engineering-lead";
export type Input = {
  accountRef: string; contractId: string; s033Ref: string; s035Ref?: string; s189Refs?: string[]; s193Ref?: string;
  stakeholderEvidence?: { role: Role; contactRef?: string; stance: Stance; evidenceRef: string }[];
  commercialGuardrails?: { maxDiscountPct?: number; policyRef?: string };
  engineeringCommitments?: { issueRef: string; committedFixBy?: string; confirmedBy: string }[];
  callerNotes?: string[]; asOf: string; locale: "zh-CN" | "en-US"; jurisdiction?: "CN" | "US" | "other";
};
type Contract = { account: string; contractId: string };
type Bound = Contract & { runId: string };
type Renewal = { verdict: "on-track" | "at-risk" | "needs-attention"; verdictTriggers: string[]; actionBy: string; sponsorVacated?: boolean };
export type SaveArtifact =
  | (Contract & { kind: "save-contract"; assignedActors: string[]; approvalPolicyRef?: string; terminationTermsVerified?: boolean })
  | { kind: "save-renewal"; runId: string; renewals: (Contract & Renewal)[] }
  | (Bound & { kind: "save-escalation"; status: "open" | "closed"; issueRef?: string; reason: "product-defect" | "other" })
  | (Bound & { kind: "save-health"; causes: Extract<Cause, "low-adoption" | "value-not-realized" | "relationship-gap">[] })
  | (Bound & { kind: "save-voc"; quoteKind: "verbatim-spoken" | "verified-written" | "summary"; speakerSide: "customer" | "us";
      causes: Extract<Cause, "competitor-displacement" | "budget-or-price" | "consolidation-or-restructure">[] })
  | (Bound & { kind: "save-stakeholder"; role: Role; stance: Stance; contactRef?: string })
  | (Bound & { kind: "save-commitment"; issueRef: string; confirmedBy: string; registeredApprovers: string[];
      committedFixBy: string; approved: boolean })
  | (Bound & { kind: "save-policy"; approvers: Partial<Record<Play, Approver>>; maxDiscountPct?: number; allowsMultiYear?: boolean });
