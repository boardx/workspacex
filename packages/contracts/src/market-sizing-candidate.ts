import { z } from "zod";

const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/);
const text = z.string().min(1).max(300);
const minor = z.number().int().min(0).max(1_000_000_000_000);
const amount = z.string().regex(/^(0|[1-9]\d{0,26})$/);
const basisPoints = z.number().int().min(0).max(10_000);
const scope = z.object({
  buyer: text, offering: text, geography: text, currency: z.enum(["CNY", "USD"]),
  baseYear: z.number().int().min(2000).max(2100), priceBasis: z.literal("nominal"),
  taxBasis: z.enum(["incl-tax", "excl-tax"]), denominatorId: key,
}).strict();
const evidence = z.object({
  sourceId: key, versionId: key, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: text,
  asOfYear: scope.shape.baseYear,
}).strict();
const alignment = scope.pick({ currency: true, priceBasis: true, taxBasis: true, denominatorId: true });
const shared = {
  coverageKey: key, evidence, basis: alignment,
};
const topComponent = z.object({
  ...shared,
  valueBasis: z.enum(["end-customer-spend", "vendor-revenue", "channel-revenue", "stock"]),
  annualMinor: minor,
}).strict();
const bottomSegment = z.object({
  ...shared,
  accounts: z.number().int().min(0).max(1_000_000),
  addressableBps: basisPoints,
  annualUnitsPerAccount: z.number().int().min(0).max(10_000),
  priceMinorPerUnit: minor,
}).strict();
export const MarketSizingCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  marketKind: z.literal("product-or-service"),
  marketDefinition: scope,
  topDown: z.array(topComponent).min(1).max(30),
  bottomUp: z.array(bottomSegment).min(1).max(30),
  tolerancePct: z.number().int().min(5).max(50),
  scopeDifferences: z.array(text).max(10),
  scenarios: z.array(z.object({
    scenarioId: key, serviceableBps: basisPoints, attainableShareBps: basisPoints,
    evidence: text, horizonYears: z.number().int().min(1).max(10),
    comparableMaxShareBps: basisPoints.nullable(), shareJustification: text.nullable(),
  }).strict()).min(2).max(5),
}).strict();
const range = z.tuple([amount, amount]);
export const MarketSizingCandidateOutput = z.object({
  marketDefinition: scope,
  verdict: z.literal("directional"),
  topDownTamMinor: amount,
  bottomUpTamMinor: amount,
  reconciliation: z.object({
    status: z.enum(["reconciled", "unreconciled"]),
    gapBasisPoints: z.number().int().min(0).max(20_000),
    tolerancePct: MarketSizingCandidateInput.shape.tolerancePct,
    scopeDifferences: MarketSizingCandidateInput.shape.scopeDifferences,
  }).strict(),
  scenarios: z.array(z.object({
    scenarioId: key, samRangeMinor: range, somRangeMinor: range.nullable(),
    horizonYears: z.number().int().min(1).max(10), notARevenueForecast: z.literal(true),
    shareStatus: z.enum(["declared-for-review", "unsupported-share"]),
    constraintBasis: text,
  }).strict()).min(2).max(5),
  sources: z.array(evidence).min(2).max(60),
  staleSourceIds: z.array(key).max(60),
  calculatorInputSha256: evidence.shape.sha256,
  sourceAuthorityVerified: z.literal(false),
  humanReviewRequired: z.literal(true),
}).strict();
