export const roles = ["economic-buyer", "champion", "technical-evaluator", "user-lead", "procurement", "exec-sponsor"] as const;
export type Role = typeof roles[number];
export type Mode = "plan" | "opportunity-framing" | "deal-context" | "retention" | "expansion";
export type Evidence = {
  evidenceRef: string; kind: "transcript" | "email" | "customer-doc" | "qbr" | "public-filing";
  quote: string; occurredAt: string; speakerRole: "customer" | "seller" | "unknown";
  direction: "inbound" | "outbound" | "two-way"; contactRef?: string; buyingUnit?: string;
};
export type EvidenceRecord = Evidence & {
  role?: Role; goal?: boolean; appliesToProducts?: string[]; appliesToUnits?: string[];
  risk?: "competitor-incumbent" | "champion-change" | "org-change"; rejectsWhitespaceId?: string;
  timing?: { id: string; kind: "budget-cycle" | "tender"; date: string; buyingUnit: string; note: string };
};
export type Footprint = {
  id: string; sourceAccountId?: string; buyingUnit: string; product: string; quantity: number | null; unit: string; frameworkAgreement: boolean;
  termEnd: string | null; annualValue: { amount: number; currency: string } | null;
  basis: "crm" | "contract-upload" | "s021-internal-footprint" | "caller-declared"; sourceRef: string;
};
export type Contact = { contactRef: string; role: Role; buyingUnit: string };
export type Opportunity = {
  opportunityId: string; sourceAccountId?: string; buyingUnit: string; product: string; stage: string;
  closeDate: string | null; lastCustomerSideActivityAt: string | null;
};
export type Timing = {
  id: string; kind: "s021-signal" | "budget-cycle" | "tender" | "s033-renewal-window";
  sourceRef: string; date: string; buyingUnit: string | null; note: string;
};
export type ProductLine = { product: string; productLine: string };
export type PlanInput = {
  mode: Mode; accountId: string; hierarchy?: "this-account-only" | "with-children"; asOf: string;
  horizon?: "quarter" | "half" | "year"; jurisdiction?: "CN" | "US" | "other"; currency?: string;
  s021DossierRef?: string; s035ResultRef?: string; s033RadarRef?: string; opportunityId?: string;
  meetingRecordRef?: string; priorPlanRef?: string; productLineMap?: ProductLine[];
  uploadedRows?: { fileId: string; fileVersionId: string; kind: "footprint" | "opportunities" | "contacts" }[];
  evidence?: Evidence[]; claimedOwnerUserId?: string; claimedTeamId?: string; workflowRunRef?: string;
  tunables?: { goalFreshnessDays?: number; engagementWindowDays?: number; maxActions?: number };
};
export type Account = {
  id: string; tenantId: string; ownerId: string; teamId?: string; parentId?: string; rootUnit?: string;
  footprint?: Footprint[]; contacts?: Contact[]; opportunities?: Opportunity[];
  catalog?: { product: string; goalTerms: string[] }[];
};
export type Goal = {
  id: string; text: string; statedBy: "customer-person" | "customer-public-filing"; evidenceRefs: string[]; stale: boolean;
};
export type Hypothesis = { id: string; kind: "inferred-goal"; text: string; basedOn: string[] };
export type CoverageCell = { state: "covered" | "known-not-engaged" | "unknown"; contactRefs: string[]; evidenceRefs: string[] };
export type Coverage = { buyingUnit: string; roles: Record<Role, CoverageCell>; singleThreaded: boolean };
export type Factor = 0 | 1 | 2 | 3;
export type WhiteSpace = {
  id: string; buyingUnit: string; product: string;
  scores: { goalAlignment: Factor; accessPath: Factor; adjacency: Factor; timingSignal: Factor };
  scoreBasis: { goalAlignment: { ref: string | null }; accessPath: { coverageCell: string | null; footprintId?: string };
    adjacency: { footprintId: string | null; productLineRef?: string }; timingSignal: { signalRef: string | null } };
  total: number; status: "hypothesis" | "parked"; whyNot: string[]; evidenceRefs: string[];
};
export type Action = {
  id: string; type: "multithread" | "exec-sponsor-meeting" | "discovery-call" | "qbr" | "create-opportunity-proposal"
    | "handoff-to-s032" | "handoff-to-s036" | "retention-offer-review" | "crm-field-update-proposal";
  ownerId: string; dueBy: string; linkedTo: string[]; status: "proposed"; contentOriginated: boolean;
};
export type Prior = { asOf: string; whitespace: WhiteSpace[]; coverage: Coverage[];
  actions: { id: string; dueBy: string; linkedTo: string[]; status: "proposed" | "pending" | "completed" }[] };
export type Need = { buyingUnit: string; product: string; evidenceRefs: string[] };
export type PlanArtifact = { tenantId: string; accountId: string; runId?: string; payload:
  | { kind: "s021"; footprintStatus: "found" | "not-queried" | "blocked"; footprint?: Footprint[]; timing?: Timing[];
    organizationChanges?: { text: string; sourceRef: string }[] }
  | { kind: "s035"; resultId: string; accounts: { accountId: string; overall: "green" | "amber" | "red" | "insufficient-evidence";
    expansionReadiness?: "ready" | "conditional" | "blocked"; blockedBy?: string[] }[] }
  | { kind: "s033"; rows: { sourceRef: string; accountId: string; buyingUnit: string | null; renewalDate: string }[] }
  | { kind: "meeting"; need?: Need; evidence: EvidenceRecord[] }
  | { kind: "evidence"; evidence: EvidenceRecord }
  | { kind: "prior"; plan: Prior }
  | { kind: "upload"; rowsKind: "footprint" | "opportunities" | "contacts"; rows: (Footprint | Opportunity | Contact)[] } };
export type PlanFixture = {
  tenantId?: string; actorId?: string; managerTeams?: string[]; runId?: string; workflowAccountIds?: string[];
  crmState?: "ok" | "unavailable" | "denied" | "not-configured"; accounts?: Account[];
  draftFault?: "timing-and-adjacency" | "lowest-access-path";
};
