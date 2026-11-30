import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const opaqueSrgb = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const ratio = z.number().min(1).max(21);

export const ContrastReviewInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.literal("declared-srgb-contrast"),
  observations: z.array(z.object({
    id, foreground: opaqueSrgb.nullable(), background: opaqueSrgb.nullable(),
    requiredRatio: ratio, evidenceRef: id.nullable(),
  }).strict()).min(1).max(32),
}).strict();

export const ContrastReviewOutput = z.object({
  checks: z.array(z.object({
    id, requiredRatio: ratio, measuredRatio: ratio.nullable(), evidenceRef: id.nullable(),
    state: z.enum(["meets-threshold", "below-threshold", "missing-evidence"]),
  }).strict()).min(1).max(32),
  humanReviewRequired: z.literal(true),
}).strict();
