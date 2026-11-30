import { z } from "zod";

const id = z.string().min(1).max(100);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const scenario = z.enum(["base", "downside"]);
const amount = z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/);
const units = z.string().regex(/^(?:0|[1-9][0-9]{0,8})$/);
const signedTotal = z.string().regex(/^(?:0|-?[1-9][0-9]{0,27})$/);
const observation = <T extends z.ZodTypeAny>(value: T) => z.object({ value: value.nullable(), evidenceId: id }).strict();
const driver = z.object({
  month, scenario,
  unitVolume: observation(units),
  unitPrice: observation(amount),
  variableCostPerUnit: observation(amount),
  fixedCost: observation(amount),
}).strict();

export const OperatingForecastInput = z.object({
  syntheticOnly: z.literal(true),
  currency: z.enum(["CNY", "USD"]),
  drivers: z.array(driver).min(1).max(24),
}).strict();
export const OperatingForecastOutput = z.object({
  scope: z.literal("synthetic-operating-forecast"),
  currency: OperatingForecastInput.shape.currency,
  rows: z.array(z.object({
    drivers: driver,
    revenueMinorUnits: signedTotal.nullable(),
    totalVariableCostMinorUnits: signedTotal.nullable(),
    operatingResultMinorUnits: signedTotal.nullable(),
    status: z.enum(["profit", "loss", "break-even", "unverifiable"]),
    missingDrivers: z.array(z.enum(["unitVolume", "unitPrice", "variableCostPerUnit", "fixedCost"])).max(4),
  }).strict()).min(1).max(24),
  requiresHumanReview: z.literal(true),
}).strict();

const sourceRef = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const OperatingForecastSourceRequest = z.object({
  compatibility: z.literal("S079-project-operating-forecast-v1"),
  projectId: id,
  source: sourceRef,
}).strict();
const source = sourceRef.extend({ artifactId: id, projectId: id });
export const BoundOperatingForecastInput = OperatingForecastInput.extend({ source });
export const BoundOperatingForecastOutput = OperatingForecastOutput.extend({ source });
