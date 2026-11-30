import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const count = z.number().int().min(0).max(1_000_000).nullable();

export const FunnelHandoffInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.literal("offline-funnel-handoffs"),
  window: id,
  handoffs: z.array(z.object({
    fromStage: id, toStage: id, sent: count, received: count, evidenceRef: id.nullable(),
  }).strict()).min(1).max(32),
}).strict();

export const FunnelHandoffOutput = z.object({
  window: id,
  handoffs: z.array(z.object({
    fromStage: id, toStage: id, evidenceRef: id.nullable(),
    delta: z.number().int().min(-1_000_000).max(1_000_000).nullable(),
    state: z.enum(["reconciled", "receipts-below-sends", "receipts-above-sends", "missing-evidence"]),
  }).strict()).min(1).max(32),
  humanReviewRequired: z.literal(true),
}).strict();
