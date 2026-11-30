import { z } from "zod";

const rating = z.number().int().min(1).max(10);
const factor = z.object({ value: rating, source: z.enum(["estimate", "assumed"]) }).strict();

export const SyntheticPrioritizationInput = z.object({
  syntheticOnly: z.literal(true),
  candidates: z.array(z.object({
    candidateId: z.string().min(1).max(80),
    impact: factor,
    confidence: factor,
    ease: factor.optional(),
  }).strict()).min(2).max(150),
}).strict();

export const SyntheticPrioritizationOutput = z.object({
  status: z.literal("proposed"),
  scope: z.literal("ice-scoring-only"),
  scores: z.array(z.object({
    candidateId: z.string(),
    confidenceUsed: rating,
    score: z.object({ value: z.number(), display: z.literal("band-only") }).strict(),
  }).strict()),
  unestimated: z.array(z.string()),
}).strict();
