import { z } from "zod";

const id = z.string().min(1).max(80);
const observation = z.object({
  unitPriceMinor: z.number().int().min(0).max(100_000_000).nullable(),
  units: z.number().int().min(0).max(1_000_000).nullable(),
  evidenceRef: id,
}).strict();
const row = z.object({ sku: id, actual: observation, baseline: observation }).strict();

export const VarianceAnalysisInput = z.object({
  syntheticOnly: z.literal(true),
  currency: z.enum(["CNY", "USD"]),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  baselineKind: z.enum(["budget", "forecast"]),
  rows: z.array(row).min(1).max(100),
}).strict();

const nullableMinor = z.number().int().nullable();
export const VarianceAnalysisOutput = z.object({
  scope: z.literal("price-volume-bridge-only"),
  currency: VarianceAnalysisInput.shape.currency,
  period: VarianceAnalysisInput.shape.period,
  baselineKind: VarianceAnalysisInput.shape.baselineKind,
  requiresReview: z.literal(true),
  rows: z.array(z.object({
    sku: id,
    actualEvidence: id,
    baselineEvidence: id,
    status: z.enum(["reconciled", "unknown"]),
    actualMinor: nullableMinor,
    baselineMinor: nullableMinor,
    deltaMinor: nullableMinor,
    priceEffectMinor: nullableMinor,
    volumeEffectMinor: nullableMinor,
    unknownInputs: z.array(z.enum(["actual.unitPriceMinor", "actual.units", "baseline.unitPriceMinor", "baseline.units"])),
  }).strict()).min(1).max(100),
}).strict();
