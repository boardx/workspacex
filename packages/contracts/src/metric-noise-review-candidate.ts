import { z } from "zod";

const id = z.string().min(1).max(120).regex(/\S/u);
const count = z.number().int().min(0).max(1_000_000_000);
const observation = z.object({
  periodId: id, shapeKey: id, definitionVersion: id, numerator: count, denominator: count,
}).strict();
const reason = z.enum(["no-definition", "definition-changed", "insufficient-sample", "no-baseline", "within-band", "outside-band"]);
export const MetricNoiseReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  metricId: id,
  definitionVersion: id.nullable(),
  current: observation,
  alignedHistory: z.array(observation).max(52),
  k: z.number().min(2).max(5).optional(),
  minDenominator: z.number().int().min(1).max(1_000_000).optional(),
}).strict();

const ratio = z.number().min(0).max(1);
export const MetricNoiseReviewCandidateOutput = z.object({
  mode: z.literal("synthetic-rate-noise-review"), metricId: id,
  currentRate: ratio.nullable(), historyUsed: z.array(id).max(52),
  verdict: z.enum(["caller-declared", "untrusted", "incomparable"]),
  reason, movement: z.enum(["up", "down", "flat", "not-evaluated", "insufficient-sample", "no-baseline"]),
  confidence: z.literal("low"),
  noiseBand: z.object({ center: ratio, mad: ratio, lower: z.number(), upper: z.number() }).strict().nullable(),
  cause: z.literal("not-assessed"),
}).strict();
