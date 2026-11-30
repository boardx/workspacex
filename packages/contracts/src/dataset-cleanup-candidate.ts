import { z } from "zod";

const id = z.string().min(1).max(100);
const cellValue = z.union([z.string().max(150), z.number().finite().safe()]).nullable();
const rule = z.discriminatedUnion("operation", [
  z.object({ column: id, operation: z.literal("trim-text") }).strict(),
  z.object({ column: id, operation: z.literal("exact-integer-unit-conversion"),
    unit: z.enum(["meters-to-millimeters", "seconds-to-milliseconds", "kilograms-to-grams"]) }).strict(),
]);
const ruleRef = z.object({ rulesetId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const datasetRef = z.object({ datasetId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const inputRow = z.object({ rowId: id, cells: z.array(z.object({ column: id, value: cellValue }).strict()).min(1).max(8) }).strict();
export const DatasetCleanupInput = z.object({
  syntheticOnly: z.literal(true),
  dataset: datasetRef,
  ruleset: ruleRef,
  rules: z.array(rule).min(1).max(8),
  rows: z.array(inputRow).min(1).max(40),
}).strict();

const cell = z.object({
  column: id,
  original: cellValue,
  proposed: z.string().max(150).nullable(),
  operation: z.enum(["trim-text", "exact-integer-unit-conversion"]),
  unit: z.enum(["meters-to-millimeters", "seconds-to-milliseconds", "kilograms-to-grams"]).optional(),
  state: z.enum(["unchanged", "transformed", "missing", "rejected"]),
  reason: z.enum(["explicit-null", "blank-text", "expected-text", "expected-canonical-integer"]).optional(),
}).strict();
export const DatasetCleanupOutput = z.object({
  scope: z.literal("dataset-cleanup-preview"),
  dataset: datasetRef,
  ruleset: ruleRef,
  rows: z.array(z.object({ rowId: id, cells: z.array(cell).min(1).max(8) }).strict()).min(1).max(40),
  counts: z.object({
    unchanged: z.number().int().nonnegative(), transformed: z.number().int().nonnegative(),
    missing: z.number().int().nonnegative(), rejected: z.number().int().nonnegative(),
  }).strict(),
  requiresHumanReview: z.literal(true),
}).strict();
