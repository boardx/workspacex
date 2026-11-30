import { z } from "zod";
const signal = z.object({
  weight: z.number().int().min(1).max(10),
  points: z.number().int().min(0).max(10).nullable(),
}).strict();
const axis = z.array(signal).min(1).max(10);
export const TierGridInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-company-tier-grid"),
  fit: axis, engagement: axis, hardDisqualification: z.boolean(),
}).strict();
const scored = z.object({ score: z.number().min(0).max(10).nullable(), availableWeight: z.number().int().min(0).max(10) }).strict();
export const TierGridOutput = z.object({
  fit: scored, engagement: scored,
  tier: z.enum(["A", "B", "C", "deprioritize", "unscorable"]), humanReviewRequired: z.literal(true),
}).strict();
