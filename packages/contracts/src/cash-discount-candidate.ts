import { z } from "zod";
const value = z.number().int().min(-1_000_000_000).max(1_000_000_000).nullable();
const period = z.number().int().min(1).max(16);
export const CashDiscountInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-discounted-cash-flow"),
  periods: z.array(z.object({ period, cashFlowMinor: value, discountBps: z.number().int().min(1).max(10000).nullable() }).strict()).min(1).max(16),
}).strict();
export const CashDiscountOutput = z.object({
  periods: z.array(z.object({
    period, presentValueMinor: z.number().int().min(-1_000_000_000).max(1_000_000_000).nullable(),
  }).strict()).min(1).max(16),
  totalPresentValueMinor: z.number().int().min(-16_000_000_000).max(16_000_000_000).nullable(),
  missingPeriods: z.array(period).max(16), humanReviewRequired: z.literal(true),
}).strict();
