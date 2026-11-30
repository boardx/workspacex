import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const section = z.enum(["thesis", "risk", "assumptions", "countercase"]);
export const MemoEvidenceInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-memo-readiness"),
  citations: z.array(z.object({ section, ref: id, stance: z.enum(["present", "conflicting"]) }).strict()).max(40),
}).strict();
export const MemoEvidenceOutput = z.object({
  sections: z.array(z.object({
    section, refs: z.array(id).max(40), state: z.enum(["cited", "missing", "needs-reconciliation"]),
  }).strict()).length(4),
  humanReviewRequired: z.literal(true),
}).strict();
