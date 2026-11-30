import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const amount = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const observation = z.object({ value: amount, unit: id, basis: id, ref: id }).strict();

export const EarningsAssumptionsInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-earnings-preview"),
  metrics: z.array(z.object({
    id, prior: observation.nullable(), scenario: observation.nullable(),
  }).strict()).min(1).max(24),
}).strict();
export const EarningsAssumptionsOutput = z.object({
  checks: z.array(z.object({
    id, priorRef: id.nullable(), scenarioRef: id.nullable(),
    variance: z.number().int().min(-2_000_000_000).max(2_000_000_000).nullable(),
    status: z.enum(["comparable", "basis-mismatch", "needs-data"]),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
