export type Category = "closed-won" | "commit" | "best-case" | "pipeline" | "omitted";
export type Bucket = "closedWon" | "commit" | "bestCase" | "pipeline";
export type ScopeKind = "self" | "team" | "org";
export type Period = { fiscalYear: number; quarter?: number; month?: number; start: string; end: string };
export type Opportunity = {
  opportunityId: string; ownerId: string; accountId: string; segment?: string; stage: string; forecastCategory?: string;
  amount: number | null; currency: string; closeDate: string; status: "open" | "won" | "lost"; nextStep?: string;
  lastActivityAt?: string; closeDateChangeCount?: number; sourceRecordRef: string;
};
export type SnapshotRow = { opportunityId: string; category: string; amount: number | null; closeDate: string; currency?: string };
export type StageRate = { stage: string; segment?: string; winRate: number; sampleSize: number; windowPeriods: number };
export type Input = {
  mode: "rollup" | "deal-impact";
  scope: { kind: ScopeKind; ownerIds?: string[]; teamId?: string };
  period: Period; amountField?: string; currency: string; fxRateDate?: string;
  categorySource: "native-field" | "stage-mapping"; stageToCategory?: Record<string, Exclude<Category, "closed-won">>;
  opportunities?: Opportunity[]; history?: { stageWinRates: StageRate[] };
  priorSnapshot?: { snapshotId: string; takenAt: string; opportunities: SnapshotRow[] };
  priorSubmissions?: { period: string; submittedCommit: number; actual: number }[];
  quota?: number; tolerancePct?: number; changedOpportunityId?: string; jurisdiction?: "CN" | "US" | "other";
};
export type ForecastFixture = {
  actorId?: string; origin?: "chat" | "workflow"; teamOwners?: Record<string, string[]>; orgOwners?: string[];
  historicalOwners?: Record<string, string>;
  crm?: { state: "ok" | "unavailable"; opportunities: Opportunity[]; amountField?: string; history?: { stageWinRates: StageRate[] } };
  fx?: { date: string; currency: string; rates: Record<string, number> }[];
};
export type FinanceRow = {
  id: string; category: Category; closeDate: string; amount: bigint | null; eligible: boolean; lost?: boolean;
};
export type BridgeKind = "moved-up" | "moved-down" | "slipped-out" | "added" | "won" | "lost" | "missing-from-source" | "amount-changed";
