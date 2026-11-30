import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const observation = z.object({
  period: id, unit: id, ref: id, amount: z.number().int().min(-1_000_000_000).max(1_000_000_000),
}).strict();
export const ResearchMarginInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-research-margin"),
  samples: z.array(z.object({
    id, revenue: observation.nullable(), operatingIncome: observation.nullable(),
  }).strict()).min(1).max(24),
}).strict();
export const ResearchMarginOutput = z.object({
  samples: z.array(z.object({
    id, revenueRef: id.nullable(), operatingIncomeRef: id.nullable(),
    marginBps: z.number().min(-10_000_000_000_000).max(10_000_000_000_000).nullable(),
    status: z.enum(["calculated", "missing-data", "basis-mismatch", "invalid-revenue"]),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
