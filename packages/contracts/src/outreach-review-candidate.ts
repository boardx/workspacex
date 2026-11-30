import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const OutreachReviewInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-outreach-readiness"),
  policy: z.enum(["reviewable-fixture", "blocked", "unknown"]),
  steps: z.array(z.object({
    id, day: z.number().int().min(0).max(30), channel: z.enum(["email", "message"]),
    hookRef: id.nullable(),
  }).strict()).min(1).max(4),
}).strict();
export const OutreachReviewOutput = z.object({
  steps: z.array(z.object({
    id, state: z.enum(["blocked", "unknown-policy", "missing-hook", "ready-for-human-review"]),
  }).strict()).min(1).max(4),
  humanReviewRequired: z.literal(true),
}).strict();
