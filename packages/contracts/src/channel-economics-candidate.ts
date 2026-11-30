import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const amount = z.number().int().min(0).max(1_000_000_000);
export const ChannelEconomicsInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-channel-economics"),
  budgetMinor: amount, efficiencyCeilingMinor: amount,
  channels: z.array(z.object({
    id, plannedSpendMinor: amount, projectedConversions: z.number().int().min(0).max(1_000_000).nullable(),
    assumptionRef: id.nullable(),
  }).strict()).min(1).max(24),
}).strict();

export const ChannelEconomicsOutput = z.object({
  plannedSpendMinor: z.number().int().min(0).max(24_000_000_000),
  budgetRemainingMinor: z.number().int().min(-24_000_000_000).max(1_000_000_000),
  channels: z.array(z.object({
    id, assumptionRef: id.nullable(), costPerConversionMinor: z.number().min(0).max(1_000_000_000).nullable(),
    status: z.enum(["within-ceiling", "above-ceiling", "no-projected-conversions", "missing-assumption"]),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
