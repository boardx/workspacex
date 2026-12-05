export type S189Reason = "bug-beyond-support" | "multi-customer-pattern" | "churn-threat" | "sla-breach" | "security" | "data-loss" | "commercial-blocker";
export type S189Kind = "functional" | "hierarchical";
type Direction = "inbound" | "outbound" | "internal";
export type Money = { amount: number; currency: string };
export type Risk = "none" | "possible" | "confirmed";
export type Input = {
  mode: "support-escalation" | "renewal-blocker"; subject: { ticketIds: string[]; accountRefs: string[] };
  reason: S189Reason; declaredBy?: { userId: string; note?: string }; triageRefs?: string[];
  rootCause?: { s011Ref: string; status: "confirmed" | "probable" | "unknown" };
  thread: { messageId: string; direction: Direction; at: string; text: string }[];
  renewalContext?: { s033Ref: string; contractIds: string[]; actionBy: string };
  escalationMatrixRef?: string; locale: "zh-CN" | "en-US"; asOf: string;
};
type Bilingual = { "zh-CN": string; "en-US": string };
export type Reproduction = { step: string; verifiedBy: "support-reproduced" | "customer-reported" | "unverified" };
export type Route = { reason: S189Reason; kind: S189Kind; area: string; to: string };
export type S189Plan = { ask: Bilingual; needBy: string; requiredReasons: S189Reason[]; notifyHierarchy?: boolean };
export type EscalationArtifact =
  | { kind: "escalation-account"; accountId: string; contractRefs?: string[] }
  | { kind: "escalation-ticket"; ticketId: string; accountId: string; area?: string; users?: number;
      slaStatus?: string; dataRisk?: Risk; plan?: S189Plan; manualReasons?: { actorId: string; reason: S189Reason }[] }
  | { kind: "escalation-triage"; runId: string; ticketId: string; triggers: string[] }
  | { kind: "escalation-thread"; ticketId: string; messageId: string; direction: Direction; at: string; body: string;
      attempts?: { action: Bilingual; result: Bilingual }[]; steps?: Reproduction[];
      promise?: { text: Bilingual; dueBy?: string; state: "open" | "kept" | "superseded" } }
  | { kind: "escalation-contract"; accountId: string; contractId: string; amount: Money }
  | { kind: "escalation-renewal"; runId: string; accountId: string; contractIds: string[]; actionBy: string;
      blocksRenewal: "yes" | "no" | "unknown"; plan?: S189Plan; arrExposure?: Money }
  | { kind: "escalation-rca"; runId: string; ticketIds: string[]; status: "confirmed" | "probable" | "unknown" }
  | { kind: "escalation-matrix"; routes: Route[] };

export type Ticket = Extract<EscalationArtifact, { kind: "escalation-ticket" }>;
export type S189Message = Extract<EscalationArtifact, { kind: "escalation-thread" }> & { ref: string };
