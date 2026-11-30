import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const value = z.number().int().min(0).max(1_000_000_000).nullable();
export const PortfolioCheckInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-portfolio-concentration"), snapshot: id,
  groups: z.array(z.object({
    id, valueMinor: value, comparisonCeilingBps: z.number().int().min(0).max(10_000),
  }).strict()).min(1).max(32),
}).strict();
export const PortfolioCheckOutput = z.object({
  snapshot: id, totalMinor: z.number().int().min(0).max(32_000_000_000).nullable(),
  groups: z.array(z.object({
    id, weightBps: z.number().min(0).max(10_000).nullable(),
    status: z.enum(["within-input-ceiling", "above-input-ceiling", "zero-total", "incomplete-snapshot"]),
  }).strict()).min(1).max(32),
  humanReviewRequired: z.literal(true),
}).strict();
