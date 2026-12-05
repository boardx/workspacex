export type Scalar = string | number | null;
export type S022Snapshot = {
  sourceAccountRef: string; ownerId: string; fields: Record<string, Scalar>;
  contacts?: { contactRef: string; title?: string | null; engagedWithin90d?: boolean }[];
  openOpportunities?: { opportunityRef: string; stage: string; amount?: number | null; closeDate?: string | null }[];
  lastActivityAt?: string | null;
  inboundThreadRefs90d?: string[];
};
export type Lead = {
  leadRef: string; companyName?: string; emailDomain?: string; uscc?: string;
  firmographics?: { fields: Record<string, Scalar>; s021FactIds: Record<string, string[]> };
};
export type Disqualifier = { id: string; field: string; op: "eq" | "in"; value: string | string[] };
export type Icp = {
  icpVersion: string; industries: string[]; adjacentIndustries?: string[]; sizeBasis: "employees" | "annualRevenue";
  sizeRange: { min: number; max: number; currency?: "CNY" | "USD" };
  targetTitles: string[]; nearTitles?: string[]; hardDisqualifiers: Disqualifier[]; softDisqualifiers?: Disqualifier[];
};
export type SignalAxis = "fit" | "engagement";
export type Weights = Record<SignalAxis, Record<string, number>>;
export type Override = { axis: SignalAxis; signalId: string; field: string; weight: number;
  scoring: { when: string; points: number }[] };
export type Tier = "A" | "B" | "C" | "deprioritize" | "unscorable" | "fit-only";
export type Scope = { kind: "self" | "named-list" | "saved-view" | "team" | "account-refs";
  accountRefs?: string[]; savedViewRef?: string; teamId?: string };
export type Previous = { icpVersion: string; weights: Weights; tiers: { sourceAccountRef: string; tier: Tier }[] };
export type TieringInput = {
  mode: "book-tiering" | "account-check"; asOf: string; scope: Scope; leadCompanyKeys?: Lead[];
  accounts?: S022Snapshot[]; icpDefinition?: Icp; weights?: Partial<Weights>; signalOverrides?: Override[];
  cutoff?: number; minAxisCoverage?: number; fitCapOnHardDq?: number; hysteresisBand?: number;
  previousTiering?: Previous; jurisdiction?: "CN" | "US" | "mixed";
};
export type TieringFixture = {
  connectorState?: "ok" | "unavailable" | "denied"; actorId?: string;
  role?: "rep" | "manager" | "revops"; accounts?: S022Snapshot[]; allowedAccountRefs?: string[];
  teams?: Record<string, string[]>; views?: Record<string, string[]>;
  fieldMap?: Partial<Record<"industry" | "employeeCount" | "annualRevenue" | "revenueCurrency" | "companyName" | "emailDomain" | "uscc", string>>;
  upload?: { columns?: string[]; maxActivityAt?: string; minActivityAt?: string };
};
export type Row = {
  signalId: string; weight: number; state: "value" | "blank" | "not-queried";
  observed: Scalar; points: number; normalizedPoints: number;
};
export type Axis = { score: number | null; usedWeight: number; rows: Row[] };
export type Flag = { sourceRef: string; field: string; excerpt: string };
export type Gap = {
  sourceAccountRef: string; kind: "stale-high-tier" | "unscorable" | "ambiguous-match" | "no-account-record";
  detail: string; missingFields?: string[]; handoff?: "S034";
};
