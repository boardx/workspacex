import { z } from "zod";

const id = z.string().min(1).max(80);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const text = z.string().min(1).max(500);
const block = z.object({ blockId: id, text }).strict();
const criterion = z.object({ criterionId: id, blockId: id, requiredText: text }).strict();
const standard = z.object({ standardId: id, standardVersion: id, criteria: z.array(criterion).max(50) }).strict();

export const SyntheticDocumentReviewInput = z.object({
  syntheticOnly: z.literal(true),
  artifactVersionId: id,
  contentHash: hash,
  expectedBlockIds: z.array(id).min(1).max(100),
  blocks: z.array(block).max(100),
  reviewStandard: standard.optional(),
}).strict();

export const SyntheticDocumentReviewOutput = z.object({
  scope: z.literal("exact-text-criteria-only"),
  artifactVersionId: id,
  contentHash: hash,
  reviewStandard: standard.pick({ standardId: true, standardVersion: true }),
  parseCoverage: z.number().min(0.95).max(1),
  notReviewed: z.array(id),
  criteria: z.array(z.object({
    criterionId: id, status: z.enum(["met", "not-met"]),
    anchor: z.object({ blockId: id, quote: z.string().max(500), absenceNote: text.optional() }).strict(),
  }).strict()).min(1),
}).strict();
