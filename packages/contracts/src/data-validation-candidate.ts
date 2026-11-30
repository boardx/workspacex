import { z } from "zod";

const columnName = z.string().min(1).max(100);
const cell = z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()]);

export const DataValidationCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  datasets: z.array(z.object({
    datasetId: z.string().min(1).max(100),
    primaryKey: z.array(columnName).min(1).max(10),
    requiredColumns: z.array(columnName).max(30),
    inlineRows: z.array(z.record(cell)).max(5000),
  }).strict()).min(1).max(20),
}).strict();

export const DataValidationCandidateOutput = z.object({
  gate: z.enum(["pass", "block"]),
  datasets: z.array(z.object({
    datasetId: z.string(),
    rowCount: z.number().int().nonnegative(),
    snapshotSha256: z.string().regex(/^[a-f0-9]{64}$/),
    rules: z.array(z.object({
      rule: z.enum(["required-value", "primary-key"]),
      column: z.string().nullable(),
      failureCount: z.number().int().nonnegative(),
      sampleRows: z.array(z.number().int().positive()).max(50),
    }).strict()),
  }).strict()),
}).strict();
