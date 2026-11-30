import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const ask = z.object({
  askId: id, kind: z.enum(["product-steps", "resolution-status"]),
  quote: z.string().min(1).max(500),
  start: z.number().int().min(0).max(262144),
  end: z.number().int().min(1).max(262144),
}).strict();
export const SupportReplyCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  source: z.object({ versionId: id, sha256 }).strict(),
  asks: z.array(ask.omit({ quote: true, start: true, end: true })).min(1).max(2),
}).strict();
export const SupportReplyTrialRequest = z.object({
  compatibility: z.literal("S188-synthetic-reply-v1"),
  syntheticOnly: z.literal(true),
  projectId: id,
  source: SupportReplyCandidateInput.shape.source,
  asks: z.array(ask).min(1).max(2),
}).strict();
export const SupportReplyCandidateOutput = z.object({
  status: z.literal("draft"),
  source: SupportReplyCandidateInput.shape.source,
  channel: z.literal("email"),
  body: z.string().min(1),
  asks: z.array(z.object({ askId: id, disposition: z.literal("cannot-answer-yet"), reason: z.literal("approved-source-missing") }).strict()).min(1).max(2),
  factSlots: z.array(z.object({ slotId: id, source: z.literal("unfilled") }).strict()).min(1).max(2),
  commitments: z.array(z.never()).max(0),
  kbLinksUsed: z.array(z.never()).max(0),
  internalNotes: z.array(z.object({ kind: z.literal("unfilled-slot"), text: z.string().min(1) }).strict()).min(1).max(2),
  needsHumanReview: z.literal(true),
  sent: z.literal(false),
}).strict();

export const SupportDraftReadInput = z.object({ trialRunId: id, versionId: id, expectedSha256: sha256 }).strict();
export const SupportDraftReadOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({
    status: z.literal("read"),
    receipt: z.object({ trialRunId: id, versionId: id, sha256 }).strict(),
    draft: SupportReplyCandidateOutput,
  }).strict(),
]);
