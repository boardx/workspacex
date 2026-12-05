export const signalKinds = [
  "no-activity-30d", "champion-left", "signer-changed", "open-escalation", "usage-decline", "health-red", "health-amber",
  "non-renewal-notice-received", "price-increase-pending", "first-renewal", "expansion-in-flight", "multi-year-committed",
  "auto-renew-no-notice-window-passed", "renewal-reminder-not-sent", "action-deadline-passed",
] as const;
export type SignalKind = typeof signalKinds[number];
export type Signal = { kind: SignalKind; state: "present" | "absent" | "notVisible"; evidenceRef?: string; observedAt?: string };
export type ClaimedSignal = { contractId: string; kind: SignalKind; evidenceRef: string; observedAt: string; untrustedText?: string };
export type ObservedSignal = ClaimedSignal & { accountId: string; state: "present" | "absent"; channel: "crm.read" | "mail.search" | "chat.search" | "tracker.read" | "product.usage.read" };
export type Money = { amount: number; currency: string };
export type Period = { start: string; end: string };
export type Scope = { kind: "self" | "team" | "org"; ownerIds?: string[]; teamId?: string; accountIds?: string[] };
export type Mapping = { dateField: "contract.endDate" | "subscription.termEnd" | "opportunity.closeDate"; amountBasis: "ARR" | "TCV"; renewalOpportunityType?: string };
export type Contract = { contractId: string; accountId: string; ownerId: string; segment?: "enterprise" | "mid-market" | "smb";
  startDate: string; endDate: string; amount: number | null; currency: string; autoRenew: boolean | null; noticePeriodDays: number | null;
  termMonths: number; isFirstTerm: boolean; renewalOpportunityId?: string; sourceRecordRef: string; origin: "crm" | "uploaded" };
export type LinkedRenewal = { opportunityId: string; contractId: string; accountId: string; closeDate: string; stage: "early" | "quote" | "negotiation" | "won" | "lost";
  sourceRecordRef: string; readAt: string; amountBasis?: "ARR" | "TCV"; type?: string };
export type Health = { accountId: string; color: "green" | "amber" | "red"; s035RunRef: string };
export type Forecast = { s031RunRef: string; period: Period; deals: { opportunityId: string; sourceRecordRef: string; category: string;
  amount: Money | "blank"; originalAmount?: Money; closeDate: string; riskLine?: string }[] };
export type Input = {
  mode: "radar" | "forecast-overlay" | "account-brief"; scope: Scope; asOf: string; window?: { days?: number }; period?: Period;
  renewalSourceMapping?: Mapping; contracts: Contract[]; signals?: ClaimedSignal[]; healthResults?: Health[]; forecastDraftRef?: Forecast;
  leadDays?: { internal?: number; procurementCN?: number; procurementUS?: number }; jurisdiction?: "CN" | "US" | "other";
  reportingCurrency?: string; fxRateDate?: string;
};
export type RenewalFixture = {
  actorId?: string; role?: "sales" | "customer-success" | "manager"; teamOwners?: Record<string, string[]>; orgOwners?: string[];
  assignedAccounts?: string[]; workflowRunId?: string; records?: Contract[]; mapping?: Mapping; links?: LinkedRenewal[];
  observations?: ObservedSignal[];
  health?: (Health & { workflowRunId: string; observedAt: string })[];
  forecasts?: (Forecast & { workflowRunId: string })[];
  fx?: { date: string; currency: string; rates: Record<string, number> }[];
};
export type Verdict = "at-risk" | "needs-attention" | "on-track" | "insufficient-evidence";
