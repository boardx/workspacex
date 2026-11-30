import { z } from "zod";

const id = z.string().min(1).max(100);
const money = z.number().int().nonnegative().safe().max(2_000_000_000);
const total = z.number().int().nonnegative().safe();
const currency = z.enum(["USD", "CNY"]);
const channel = z.enum(["fixture-search", "fixture-social", "fixture-display"]);
const scope = z.object({ projectId: id, campaignRef: id, intent: z.literal("review-synthetic-paid-campaign-envelope") }).strict();
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const allocation = z.object({
  lineId: id, channel, currency, dailyMinor: money.nullable(), plannedDays: z.number().int().min(1).max(90), source,
}).strict();
export const PaidAdsCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope,
  cap: z.object({ currency, limitMinor: money, source }).strict(),
  reserve: z.object({ currency, amountMinor: money.nullable(), source }).strict(),
  allocations: z.array(allocation).min(1).max(40),
}).strict();

export const PaidAdsCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  cap: PaidAdsCandidateInput.shape.cap,
  reserve: PaidAdsCandidateInput.shape.reserve,
  allocations: z.array(allocation.extend({ subtotalMinor: total.nullable() })).min(1).max(40),
  channelTotals: z.array(z.object({ channel, knownSubtotalMinor: total, unresolvedLines: z.number().int().min(0).max(40) }).strict()).max(3),
  reconciliation: z.object({
    state: z.enum(["within-declared-cap-for-review", "known-cap-exceeded", "insufficient-budget-evidence"]),
    knownLowerBoundMinor: total,
    totalPlannedMinor: total.nullable(),
    remainingMinor: total.nullable(),
    knownExcessMinor: total,
  }).strict(),
  unresolvedLineIds: z.array(id).max(40),
  reserveUnknown: z.boolean(),
  assumptions: z.tuple([z.literal("daily-plan-multiplied-by-declared-days")]),
  validation: z.literal("matched-currencies-and-reconciled-declared-envelope"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("not-a-spending-authorization")]),
  recommendation: z.literal("review-envelope-and-budget-evidence"),
  humanReviewRequired: z.literal(true),
}).strict();
