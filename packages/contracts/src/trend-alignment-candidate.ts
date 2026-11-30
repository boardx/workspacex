import { z } from "zod";

const id = z.string().min(1).max(100);
const month = z.string().regex(/^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$/);
const value = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const evidence = z.object({
  sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id,
}).strict();
const periodRange = z.object({ from: month, to: month }).strict();
const series = z.object({
  seriesId: id, measure: id, unit: id, aggregation: z.enum(["sum", "mean", "last", "rate"]),
  frequency: z.literal("monthly"), timezone: z.literal("UTC"), evidence,
}).strict();
const definitionBreak = z.object({ effectiveFrom: month, kind: z.literal("definition-change"), evidence }).strict();

export const TrendAlignmentCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  question: z.string().min(1).max(300),
  projectId: id,
  series,
  window: periodRange,
  monthly: z.array(z.object({ period: month, value: value.nullable() }).strict()).max(120),
  definitionBreaks: z.array(definitionBreak).max(10),
}).strict();

export const TrendAlignmentCandidateOutput = z.object({
  projectId: id,
  series,
  observations: periodRange.extend({
    observedPeriods: z.number().int().min(0).max(120),
    missingPeriods: z.array(month).max(120),
  }),
  comparableSegment: periodRange.extend({
    missingPeriods: z.array(month).max(120),
    expectedPeriods: z.number().int().min(1).max(120),
  }),
  definitionBreaks: TrendAlignmentCandidateInput.shape.definitionBreaks,
  seasonalMethod: z.enum(["yoy-only", "none"]),
  comparisons: z.array(z.object({
    period: month, priorYearPeriod: month, currentValue: value, priorYearValue: value,
    delta: z.number().int().min(-2_000_000_000).max(2_000_000_000),
  }).strict()).max(108),
  preparationStatus: z.enum(["comparisons-prepared", "insufficient-length", "too-many-missing"]),
  persistence: z.literal("indeterminate"),
  allowedAssertion: z.literal("omit"),
  trendTest: z.object({ notRun: z.literal("inference-not-implemented") }).strict(),
  sourceAuthorityVerified: z.literal(false),
}).strict();
