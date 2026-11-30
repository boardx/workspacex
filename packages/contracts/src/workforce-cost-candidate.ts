import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const amount = z.number().int().min(0).max(1_000_000).nullable();
export const WorkforceCostInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-workforce-cost-scenarios"),
  costLimitMinor: z.number().int().min(0).max(1_000_000_000_000),
  scenarios: z.array(z.object({
    id, regularHours: amount, regularRateMinor: amount, extraHours: amount, extraRateMinor: amount,
    fixedCostMinor: amount,
  }).strict()).min(1).max(24),
}).strict();
export const WorkforceCostOutput = z.object({
  scenarios: z.array(z.object({
    id, laborMinor: z.number().int().min(0).max(2_000_000_000_000).nullable(),
    totalMinor: z.number().int().min(0).max(2_000_001_000_000).nullable(),
    deltaToLimitMinor: z.number().int().min(-1_000_000_000_000).max(2_000_001_000_000).nullable(),
    state: z.enum(["within-limit", "above-limit", "incomplete"]),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
