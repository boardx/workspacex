import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const count = z.number().int().min(0).max(100_000).nullable();
const amount = z.number().int().min(0).max(1_000_000_000).nullable();
export const PayrollAggregateInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-aggregate-documentation"),
  period: id, currency: id,
  reportedCount: count, reportedTotalMinor: amount,
  rows: z.array(z.object({
    id, period: id, currency: id, count, totalMinor: amount,
  }).strict()).min(1).max(24),
}).strict();
export const PayrollAggregateOutput = z.object({
  rowIssues: z.array(z.object({
    id, issues: z.array(z.enum(["basis-mismatch", "missing-count", "missing-total", "nonzero-total-with-no-count"])).min(1).max(3),
  }).strict()).max(24),
  expectedCount: z.number().int().min(0).max(2_400_000).nullable(),
  expectedTotalMinor: z.number().int().min(0).max(24_000_000_000).nullable(),
  status: z.enum(["matches-reported", "discrepancy", "needs-review"]),
  humanReviewRequired: z.literal(true),
}).strict();
