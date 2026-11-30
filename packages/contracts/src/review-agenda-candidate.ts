import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const phase = z.enum(["evidence-review", "discussion", "correction-window", "record-review"]);
export const ReviewAgendaInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-review-template"),
  phases: z.array(z.object({ phase, guideRef: id.nullable() }).strict()).max(12),
}).strict();
export const ReviewAgendaOutput = z.object({
  checks: z.array(z.object({
    phase, position: z.number().int().min(0).max(11).nullable(),
    guideRef: id.nullable(), state: z.enum(["present", "missing", "uncited", "out-of-order"]),
  }).strict()).length(4),
  humanReviewRequired: z.literal(true),
}).strict();
