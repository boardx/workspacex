import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const minutes = z.number().int().min(0).max(1_000_000).nullable();
export const UnitCapacityInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-aggregate-capacity"),
  groups: z.array(z.object({
    unit: id, period: id, demandMinutes: minutes, staffedMinutes: minutes, committedMinutes: minutes,
  }).strict()).min(1).max(32),
}).strict();
export const UnitCapacityOutput = z.object({
  groups: z.array(z.object({
    unit: id, period: id, netMinutes: minutes, balanceMinutes: z.number().int().min(-1_000_000).max(1_000_000).nullable(),
    status: z.enum(["headroom", "shortfall", "balanced", "unknown", "inconsistent"]),
  }).strict()).min(1).max(32),
  humanReviewRequired: z.literal(true),
}).strict();
