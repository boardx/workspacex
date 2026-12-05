export type Input = {
  mode: "qbr" | "mini-review"; accountRef: string; periodStart: string; periodEnd: string; meetingDate?: string;
  successPlan?: { planRef: string; goals: { goalId: string; statement: string }[] };
  healthResultRef?: string; renewalContext?: { s033Ref?: string }; vocRef?: string; commitmentsLedgerRef?: string;
  usageSummary?: { sourceRef: string }; supportSummary?: { sourceRef: string };
  roadmapItems?: { itemId: string; disclosureApproved: boolean }[];
  attendees?: { role: string; side: "customer" | "us" }[]; locale: "zh-CN" | "en-US";
};
export type TopicSource = "outstanding-promise" | "price-change" | "voc-negative" | "health-dimension" | "incident";
type Bound = { account: string; runId: string };
type Period = { start: string; end: string };
export type Goal = { goalId: string; statement: string; metricRef?: string; claimRef?: string };
export type Action = { action: string; customerOwnerRole: string; usOwnerRole: string; measure: string; numbers?: string[]; customerApproved: boolean };
export type Topic = { topic: string; source: TopicSource; who: string; points: string[] };
export type QbrArtifact =
  | { kind: "qbr-account"; account: string; assignedActors: string[]; executiveRemarks?: boolean }
  | (Bound & { kind: "qbr-plan"; goals: Goal[]; nextActions?: Action[] })
  | (Bound & Period & { kind: "qbr-goal-metric"; goalId: string; target: number; actual: number; previous?: number;
      direction: "higher-is-better" | "lower-is-better"; unit: string; customerApproved: boolean })
  | (Bound & Period & { kind: "qbr-claim"; goalId: string; statement: string;
      source: "customer-system" | "customer-verbatim" | "product-usage"; customerApproved: boolean; numbers: string[] })
  | (Bound & Period & { kind: "qbr-usage"; metrics: { metric: string; current: number; previous: number; unit: string; customerApproved: boolean }[] })
  | (Bound & Period & { kind: "qbr-support"; ticketsOpened: number; ticketsClosed: number; p1Count: number; csatAvg?: number; csatN?: number; customerApproved: boolean })
  | (Bound & { kind: "qbr-roadmap"; itemId: string; title: string; approvedBy?: "product" | "legal"; disclosureApproved: boolean; numbers?: string[] })
  | (Bound & { kind: "qbr-health" | "qbr-renewal" | "qbr-voc" | "qbr-ledger"; topics: Topic[]; actionBy?: string; });
export type GoalStatus = "met" | "partially-met" | "not-met" | "not-measurable";
