export type Role = "champion" | "economic-buyer" | "legal" | "procurement" | "security" | "technical" | "other";
export type Evidence = { evidenceRef: string; kind: "transcript" | "email" | "customer-doc" | "crm-note" | "proposal"; quote: string; occurredAt: string };
export type Chain = { stepKey: string; label: string; standardTurnaroundDays?: number; visibility: "internal" };
export type Contact = { contactRef: string; displayName: string; role: Role; side: "customer" };
export type Calendar = { jurisdiction: "CN" | "US" | "other"; nonWorkingDates: string[]; workingDates?: string[]; customerFiscalYearEnd?: string };
export type Opportunity = { opportunityId: string; ownerId: string; accountId: string; stage: string; amount: number | null; currency: string;
  closeDate?: string; nextStep?: string; sourceRecordRef: string };
export type Row = {
  rowId: string; step: string; origin: "org-policy" | "customer-stated" | "known-gap";
  owner: { side: "us" | "customer" | "joint"; contactRef?: string; ownerUnnamed?: true };
  dependsOn: string[]; durationDays: number | null; durationBasis: "customer-stated" | "org-standard" | "unset";
  latestFinish: string | null; earliestFinish: string | null; totalFloatDays: number | null;
  status: "not-started" | "in-progress" | "done" | "done-unverified" | "on-track" | "at-risk" | "overdue";
  change?: "new" | "removed" | "unchanged" | "status-changed"; removalReason?: string;
  evidenceRefs: string[]; completionEvidenceRef?: string; visibility: "customer-shareable" | "internal";
};
export type PlanInput = {
  mode: "build" | "refresh"; opportunity: Opportunity; scope: { kind: "self" | "team"; teamId?: string };
  asOf: string; targetSignDate?: string; contactRoles: Contact[]; internalApprovalChain?: Chain[];
  evidence: Evidence[]; knownGaps?: { gapId: string; description: string; evidenceRef?: string }[];
  priorPlan?: { opportunityId: string; rows: Row[] }; calendar?: Calendar; outputs?: ("map" | "business-case")[];
};
export type ClosePlanFixture = {
  actorId: string; origin?: "chat" | "workflow"; teamOwners?: Record<string, string[]>;
  opportunities: (Opportunity & { contactRoles?: Contact[] })[];
  policy?: Chain[]; deniedEvidence?: string[];
};
