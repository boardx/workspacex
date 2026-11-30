import { z } from "zod";

const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/);
const value = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const series = z.object({
  direction: z.enum(["higher-better", "lower-better"]),
  baseline: value.nullable(),
  observed: value.nullable(),
  sourceRef: key,
}).strict();

export const PilotCountermetricInput = z.object({
  syntheticOnly: z.literal(true), mode: z.literal("review-pilot"),
  pilotId: key, primary: series, counter: series.nullable(),
}).strict();
const check = z.object({
  sourceRef: key, directionalDelta: z.number().int().min(-2_000_000_000).max(2_000_000_000).nullable(),
}).strict();
export const PilotCountermetricOutput = z.object({
  pilotId: key,
  primary: check, counter: check.nullable(),
  observation: z.enum(["insufficient-data", "counter-metric-worse", "primary-not-improved", "review-checks-met"]),
  meetsStandardizeIf: z.union([z.literal(false), z.literal("cannot-assess")]),
  humanDecisionRequired: z.literal(true),
}).strict();
