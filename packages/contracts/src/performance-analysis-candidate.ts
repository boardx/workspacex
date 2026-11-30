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

const sourceId = z.string().min(1).max(160);
const sourceRef = z.object({ versionId: sourceId, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const PerformanceAnalysisSourceRequest = z.object({
  compatibility: z.literal("S181-project-latency-comparison-v1"),
  projectId: sourceId,
  baseline: sourceRef,
  candidate: sourceRef,
  budget: sourceRef,
}).strict();
const context = PerformanceAnalysisInput.pick({ syntheticOnly: true, operation: true });
export const PerformanceSeriesSource = context.extend({
  kind: z.enum(["baseline", "candidate"]),
  workloadRef: id,
  samples: series.shape.samples,
});
export const PerformanceBudgetSource = context.extend({
  kind: z.literal("budget"),
  workloadRef: id,
  budgetP95Ms: PerformanceAnalysisInput.shape.budgetP95Ms,
});
const receipt = sourceRef.extend({ artifactId: sourceId });
const sources = z.object({ projectId: sourceId, baseline: receipt, candidate: receipt, budget: receipt }).strict();
const boundSeries = series.extend({ evidenceRef: sourceId });
const boundSummary = summary.extend({ evidenceRef: sourceId });
export const BoundPerformanceAnalysisInput = PerformanceAnalysisInput.extend({
  sources, baseline: boundSeries, candidate: boundSeries,
});
export const BoundPerformanceAnalysisOutput = PerformanceAnalysisOutput.extend({
  sources, baseline: boundSummary, candidate: boundSummary,
});
