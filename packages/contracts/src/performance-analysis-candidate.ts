import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const milliseconds = z.number().int().nonnegative().max(3_600_000);
const sample = z.object({ sampleId: id, latencyMs: milliseconds.nullable() }).strict();
const series = z.object({ evidenceRef: id, workloadRef: id, samples: z.array(sample).min(1).max(200) }).strict();
export const PerformanceAnalysisInput = z.object({
  syntheticOnly: z.literal(true),
  operation: id,
  budgetP95Ms: milliseconds.nullable(),
  baseline: series,
  candidate: series,
}).strict();

const summary = z.object({
  evidenceRef: id, workloadRef: id,
  known: z.number().int().nonnegative().max(200), missing: z.number().int().nonnegative().max(200),
  p50Ms: milliseconds.nullable(), p95Ms: milliseconds.nullable(),
}).strict();
export const PerformanceAnalysisOutput = z.object({
  scope: z.literal("synthetic-latency-comparison-draft"),
  operation: id,
  method: z.literal("nearest-rank"),
  baseline: summary,
  candidate: summary,
  p95DeltaMs: z.number().int().min(-3_600_000).max(3_600_000).nullable(),
  budgetP95Ms: milliseconds.nullable(),
  budgetStatus: z.enum(["within-budget", "over-budget", "unverifiable"]),
  blockers: z.array(z.enum(["workload-mismatch", "incomplete-samples", "fewer-than-20-samples", "missing-budget"])).max(4),
  requiresHumanReview: z.literal(true),
}).strict();
