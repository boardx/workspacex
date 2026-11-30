import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const StudySynthesisInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-study-synthesis"),
  questions: z.array(id).min(1).max(24),
  observations: z.array(z.object({
    question: id, sourceRef: id, sourceFamily: id, result: z.enum(["supports", "contradicts", "inconclusive"]),
  }).strict()).max(60),
}).strict();

export const StudySynthesisOutput = z.object({
  findings: z.array(z.object({
    question: id,
    status: z.enum(["converges", "one-family", "contested", "contrary-only", "inconclusive", "missing"]),
    supportingFamilies: z.array(id).max(60), contraryFamilies: z.array(id).max(60),
    references: z.array(id).max(60),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
