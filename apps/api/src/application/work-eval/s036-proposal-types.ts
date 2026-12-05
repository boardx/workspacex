export type Tier = "none" | "manager" | "deal-desk" | "finance-exec" | "out-of-policy";
export type Source = { kind: "rfp-document"; fileId: string; fileVersionId: string }
  | { kind: "discovery-evidence"; evidenceRef: string; quote: string } | { kind: "caller-stated"; text: string };
export type Input = { mode: "new-deal" | "expansion"; opportunityId: string; accountId: string; locale: "zh-CN" | "en-US";
  jurisdiction: "CN" | "US"; procurementContext: "commercial" | "cn-public-tender" | "us-federal" | "us-state-local";
  requirementsSource: Source[]; requestedLines: { sku: string; quantity: number; requestedNetUnitPrice?: number; termMonths: number }[];
  closePlanRef?: { planId: string; version: number }; currentContractRef?: { contractId: string };
  requestedTerms?: { topic: string; text: string; sourceRef?: string }[]; roadmapDisclosureApproved?: boolean; currency: string };
export type CatalogEntry = { sku: string; unit: string; listUnitPrice: number; currency: string; cycleMonths: number; taxBasis: "ex-tax" | "tax-inclusive";
  replacesSku?: string; renewalCarry?: boolean; description?: string };
export type Catalog = { version: string; verified: boolean; entries: CatalogEntry[]; billingFrequency: "monthly" | "quarterly" | "annual" | "upfront";
  paymentTermsDays: number; taxRate?: number };
export type Content = { reqId: string; reqText: string; ref: string; version: string; state: "ga" | "partial" | "roadmap" | "unsupported";
  response: string; gap?: string; workaround?: string; approved: boolean; proof?: { text: string; referenceable: boolean } };
export type Contract = { contractId: string; accountId: string; currency: string; items: { sku: string; unitPrice: number; quantity: number }[] };
export type ProposalFixture = {
  actorId: string; role?: "sales" | "customer-success"; opportunity?: { opportunityId: string; accountId: string; ownerId: string; csmId?: string };
  catalog?: Catalog; bands?: { version: string; items: { ceiling: number; tier: Exclude<Tier,"out-of-policy"> }[] };
  content?: Content[]; closePlans?: { planId: string; version: number; opportunityId: string; points: { id: string; text: string; status: "evidenced" | "to-validate"; evidenceRefs: string[] }[] }[];
  contracts?: Contract[]; validityDays?: number; allowedRoadmapRefs?: string[]; competitors?: string[];
  standardTerms?: Record<string,{ text: string; owner: "legal" | "finance" | "security" | "product" }>;
  scope?: { item: string; reqIds?: string[]; skus?: string[] }[];
};
export type Requirement = { reqId: string; text: string; mandatory: boolean; source: { kind: Source["kind"]; ref: string };
  response: "comply" | "partial" | "roadmap" | "no-bid" | "needs-sme"; responseText: string;
  gap?: string; workaround?: string; claimIds: string[]; visibility: "customer" | "internal" };
export type Claim = { claimId: string; text: string; sourceKind: "approved-content" | "customer-evidence" | "close-plan-point" | "caller-provided" | "none";
  sourceRef: string | null; sourceVersion?: string; referenceable?: boolean; visibility: "customer" | "internal" | "placeholder" };
