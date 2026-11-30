import { z } from "zod";

export const ExperimentSizeCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  baseline: z.number().gt(0).lt(1),
  practicalMde: z.number().min(0.000001).max(0.9),
  direction: z.enum(["increase", "decrease"]),
  alpha: z.literal(0.05),
  power: z.literal(0.8),
  analysisPopulation: z.enum(["triggered", "all-assigned"]),
  triggerRate: z.number().min(0.01).max(1),
  eligibleUnitsPerDay: z.number().int().min(1).max(100_000_000),
  trafficFraction: z.number().min(0.0001).max(1),
  minDurationDays: z.number().int().min(1).max(365),
  maxDurationDays: z.number().int().min(7).max(365),
}).strict();
export const ExperimentSizeCandidateOutput = z.object({
  mode: z.literal("synthetic-two-proportion-sizing"),
  status: z.enum(["sizing-preview", "infeasible-within-duration"]),
  alpha: z.literal(0.05), power: z.literal(0.8),
  dilutionFactor: z.number().min(0.01).max(1),
  effectiveMde: z.number().min(0.000001).max(0.9),
  samplePerArm: z.number().int().positive().safe(),
  requiredDurationDays: z.number().int().positive().safe(),
  experimentStarted: z.literal(false),
}).strict();
