import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const magnitude = z.number().int().min(-1_000_000_000).max(1_000_000_000).nullable();
const peer = z.object({ id, currency: id, window: id, enterpriseValue: magnitude, revenue: magnitude }).strict();
export const ComparableMultiplesInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-comparable-multiples"),
  currency: id, window: id, peers: z.array(peer).min(1).max(24),
}).strict();
export const ComparableMultiplesOutput = z.object({
  peers: z.array(z.object({
    id, multiple: z.number().min(0).max(1_000_000_000).nullable(),
    status: z.enum(["calculated", "basis-mismatch", "missing-data", "invalid-amount"]),
  }).strict()).min(1).max(24),
  median: z.number().min(0).max(1_000_000_000).nullable(),
  includedCount: z.number().int().min(0).max(24), humanReviewRequired: z.literal(true),
}).strict();
