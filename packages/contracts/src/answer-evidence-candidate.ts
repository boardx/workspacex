import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const text = z.string().min(1).max(1200);
export const AnswerEvidenceInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-short-answer-readiness"),
  answers: z.array(z.object({
    id, proposedAnswer: text,
    citation: z.object({ sourceId: id, revision: id, quote: text }).strict().nullable(),
  }).strict()).min(1).max(24),
  sources: z.array(z.object({ id, revision: id, excerpt: text }).strict()).max(24),
}).strict();
export const AnswerEvidenceOutput = z.object({
  answers: z.array(z.object({
    id, state: z.enum(["quote-verified", "missing-citation", "unknown-source", "revision-mismatch", "quote-mismatch"]),
    source: z.object({ id, revision: id }).strict().nullable(),
    offset: z.number().int().min(0).max(1199).nullable(),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
