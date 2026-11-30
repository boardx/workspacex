import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const SectorPanelInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-sector-panel"), period: id,
  segments: z.array(z.object({
    id, period: id, weight: z.number().int().min(1).max(10_000),
    rateBps: z.number().int().min(-100_000).max(100_000).nullable(),
  }).strict()).min(1).max(24),
}).strict();
export const SectorPanelOutput = z.object({
  period: id, includedWeight: z.number().int().min(0).max(240_000),
  weightedRateBps: z.number().min(-100_000).max(100_000).nullable(),
  excluded: z.array(z.object({ id, reason: z.enum(["period-mismatch", "unknown-rate"]) }).strict()).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
