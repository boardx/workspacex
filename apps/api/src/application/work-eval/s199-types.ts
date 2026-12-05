export const elements = ["customerSegments", "valueProposition", "channels", "customerRelationships", "revenueStreams",
  "keyResources", "keyActivities", "keyPartners", "costStructure"] as const;
type Element = typeof elements[number];
type SourceKind = "document" | "interview-summary" | "financial-extract" | "s167-output" | "s008-output" | "s013-output";
export type Variable = "churn" | "cac" | "arpa" | "gross-margin";
type Period = { start: string; end: string };
type Cost = { amount: number; definition: string };
export type Acquisition = Cost & { newCustomers: number };
type Revenue = { stream: string; amount: number };
export type Cohort = { cohortStart: string; customersStart: number; customersByMonth: number[]; revenueByMonth?: number[];
  grossRetainedRevenueByMonth?: number[] };
export type Churn = { monthlyRate: number; ciLow?: number; ciHigh?: number; basisRef: string };
export type FinancialInput = { currency: string; period: Period; sourceRef: string; revenueByStream?: Revenue[]; cogs?: Cost;
  acquisitionCost?: Acquisition; cohorts?: Cohort[]; churn?: Churn; arpaMonthly?: number };
export type Input = {
  mode: "decompose" | "unit-economics" | "full"; subject: { name: string; kind: "existing-business" | "product-line" | "proposed-venture" };
  sources: { kind: SourceKind; ref: string; asOf: string }[]; financials?: FinancialInput;
  canvasHints?: Partial<Record<Element, string[]>>; sensitivity?: { variables?: Variable[]; swingPct?: number };
  locale: "zh-CN" | "en-US"; userRequest?: string;
};
export type RevenueStream = { stream: string; kind: "subscription" | "usage" | "transaction-fee" | "license" | "services" | "advertising" | "other";
  pricingUnit: string; billingCycle: string; deferredRecognition?: boolean; role: "principal" | "agent" | "unclear"; revenueBasis?: "recognized-revenue" | "gmv" };
type Fact = { element: Element; statement: string; evidenceState: "stated" | "evidenced" | "inferred"; anchor: string; testBy?: string };
export type ModelArtifact =
  | { kind: "model-source"; sourceKind: Exclude<SourceKind, "financial-extract">; subject: string; asOf: string;
      facts?: Fact[]; streams?: RevenueStream[]; rawText?: string[];
      repeat?: { complete: boolean; start?: string; end?: string; eligibleCustomers?: number; repeatTransactions?: number };
      consistency?: { left: string; right: string; leftAnchor: string; rightAnchor: string }[] }
  | { kind: "model-finance"; subject: string; asOf: string; currency: string; period: Period;
      revenueByStream: Revenue[]; reportingBasis: "recognized-revenue" | "gmv"; cogs?: Cost; variableDeliveryCost?: Cost;
      acquisitions: Acquisition[]; arpaMonthly?: number; cohorts?: Cohort[]; churn?: Churn; streams?: RevenueStream[] };
export type Finance = Extract<ModelArtifact, { kind: "model-finance" }>;
