import { z } from "zod";

const id = z.string().min(1).max(120).regex(/\S/u);
const metric = z.enum(["participants", "experienceParticipants", "independentRootCount"]);
const count = z.number().int().min(0).max(10_000);
const threshold = {
  metric, numerator: count, denominator: z.number().int().min(5).max(10_000),
};
const label = z.string().min(1).max(200).optional();
const pass = z.object({ ...threshold, op: z.literal(">="), label }).strict();
const fail = z.object({ ...threshold, op: z.literal("<="), label }).strict();
const test = z.object({
  assumptionId: id,
  category: z.enum(["desirability-problem", "desirability-solution"]),
  method: z.literal("interview-past-behavior"),
  targetRung: z.enum(["said", "did-past", "did-now", "paid-or-committed"]),
  pass, fail,
  minSample: z.object({ unit: z.literal("participants"), n: z.number().int().min(5).max(10_000) }).strict(),
}).strict();
const receipt = z.object({
  assumptionId: id, targetRung: test.shape.targetRung,
  pass: pass.omit({ label: true }), fail: fail.omit({ label: true }), minSample: test.shape.minSample,
}).strict();
export const DiscoveryCriteriaCandidateInput = z.object({
  syntheticOnly: z.literal(true), tests: z.array(test).min(1).max(5),
}).strict();
export const DiscoveryCriteriaCandidateOutput = z.object({
  mode: z.literal("criteria-validation-only"),
  criteriaDigest: z.string().regex(/^[0-9a-f]{64}$/u),
  tests: z.array(receipt).min(1).max(5),
  researchStarted: z.literal(false),
  evidenceStatus: z.literal("not-evaluated"),
}).strict();
