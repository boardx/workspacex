import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const stage = z.enum(["exploration", "refinement", "final"]);
const finding = z.object({
  id, anchor: id, severity: z.number().int().min(0).max(4), kind: z.enum(["observed", "inferred"]),
}).strict();
export const CritiqueTriageInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-design-observation-triage"),
  stage, observations: z.array(finding).max(40),
}).strict();
export const CritiqueTriageOutput = z.object({
  stage,
  findings: z.array(finding).max(40), deferred: z.array(finding).max(40),
  hypotheses: z.array(finding).max(40), humanReviewRequired: z.literal(true),
}).strict();
