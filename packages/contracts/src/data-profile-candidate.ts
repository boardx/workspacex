import { z } from "zod";

const id = z.string().min(1).max(100);
const count = z.number().int().min(0).max(400);
const value = z.number().finite().min(-1e12).max(1e12);
const source = z.object({
  datasetId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const metric = z.object({ name: id, values: z.array(value.nullable()).min(1).max(400) }).strict();
const basis = z.enum(["full", "sample"]);

export const DataProfileCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("profile"),
  source, basis,
  rowCount: count.min(1),
  grainKeys: z.array(z.number().int().min(0).max(1e9).nullable()).min(1).max(400),
  metrics: z.array(metric).min(1).max(8),
}).strict();

export const DataProfileCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  source, basis, rowCount: count.min(1),
  grain: z.object({
    status: z.enum(["verified", "refuted", "unverified"]),
    reason: z.enum(["full-no-repeats", "duplicate-observed", "missing-key", "sample-only"]),
    duplicateRowCount: count.nullable(),
  }).strict(),
  columns: z.array(z.object({
    name: id, basis,
    status: z.enum(["profiled", "suppressed-small-cell"]),
    numeric: z.object({
      missingCount: count.nullable(), zeroCount: count.nullable(), negativeCount: count.nullable(),
      p1: value, p5: value, p25: value, p50: value, p75: value, p95: value, p99: value,
    }).strict().nullable(),
  }).strict()).min(1).max(8),
  validation: z.literal("checked-row-alignment-grain-and-bounded-metrics"),
  assumptions: z.tuple([z.literal("synthetic-numeric-snapshot-only")]),
  riskFlags: z.tuple([z.literal("exploratory-descriptive-only")]),
  recommendation: z.literal("review-missingness-and-grain-before-aggregation"),
  humanReviewRequired: z.literal(true),
}).strict();
