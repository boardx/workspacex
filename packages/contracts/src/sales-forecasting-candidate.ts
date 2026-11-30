import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
const currency = z.enum(["USD", "CNY"]);
const jurisdiction = z.enum(["US", "CN"]);
const stage = z.enum(["qualified", "proposal", "negotiation", "committed"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const amount = z.number().int().min(0).max(1_000_000_000);
const probability = z.number().int().min(0).max(10_000);
const total = z.number().int().min(0).max(50_000_000_000);
const scope = z.object({ projectId: id, periodId: id, jurisdiction, currency }).strict();

export const SalesForecastingCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("estimate-weighted-pipeline"),
  scope,
  snapshot: z.object({
    source, periodId: id,
    opportunities: z.array(z.object({ opportunityId: id, stage, currency: currency.nullable(), amountMinor: amount.nullable(), anchor: id }).strict()).max(50),
  }).strict(),
  policy: z.object({
    source, jurisdiction,
    probabilities: z.array(z.object({ stage, probabilityBasisPoints: probability, anchor: id }).strict()).min(1).max(4),
  }).strict(),
}).strict();

export const SalesForecastingCandidateOutput = z.object({
  summary: z.enum(["pending-forecast-review", "blocked-overlay"]),
  scope,
  evidence: z.object({ snapshot: source, policy: source }).strict(),
  artifact: z.object({
    rows: z.array(z.object({
      opportunityId: id, sourceAnchor: id, policyAnchor: id.nullable(), weightedMinor: amount.nullable(),
      status: z.enum(["weighted", "amount-unknown", "currency-unknown", "currency-mismatch", "probability-unknown"]),
    }).strict()).max(50),
    knownWeightedSubtotalMinor: total.nullable(),
    pipelineEstimateMinor: total.nullable(),
  }).strict(),
  assumptions: z.tuple([z.literal("synthetic-stage-weights-with-line-rounding")]),
  unknowns: z.array(id).max(50),
  riskFlags: z.array(z.enum(["incomplete-pipeline", "mixed-currency"])).max(2),
  recommendedActions: z.array(z.enum(["select-matching-policy", "reconcile-unweighted-opportunities", "review-weighted-estimate"])).max(2),
  validation: z.object({ overlayMatches: z.boolean(), coverageComplete: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
