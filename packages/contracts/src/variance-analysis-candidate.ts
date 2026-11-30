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

const sourceRef = z.object({
  versionId: z.string().min(1).max(160),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
const sourceReceipt = sourceRef.extend({ artifactId: z.string().min(1).max(160) });
const sideFields = {
  syntheticOnly: z.literal(true),
  currency: VarianceAnalysisInput.shape.currency,
  period: VarianceAnalysisInput.shape.period,
  observations: z.array(observation.extend({ sku: id })).min(1).max(100),
};
export const VarianceActualSource = z.object({ ...sideFields, kind: z.literal("actual") }).strict();
export const VarianceBaselineSource = z.object({ ...sideFields, kind: VarianceAnalysisInput.shape.baselineKind }).strict();
export const VarianceSourceTrialRequest = z.object({
  compatibility: z.literal("S085-project-sources-v1"),
  projectId: z.string().min(1).max(160),
  actual: sourceRef,
  baseline: sourceRef,
}).strict();
const sources = z.object({ actual: sourceReceipt, baseline: sourceReceipt }).strict();
export const BoundVarianceAnalysisInput = VarianceAnalysisInput.extend({ sources });
export const BoundVarianceAnalysisOutput = VarianceAnalysisOutput.extend({ sources });
