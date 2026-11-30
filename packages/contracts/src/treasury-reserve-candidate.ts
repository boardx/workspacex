import { z } from "zod";

const id = z.string().min(1).max(100);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const amount = z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/);
const total = z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/);
const observation = z.object({ minorUnits: amount.nullable(), evidenceId: id }).strict();
const row = z.object({
  month,
  unrestrictedCash: observation,
  restrictedCash: observation,
  reserveTarget: observation,
  facility: observation.extend({ access: z.enum(["available", "unavailable", "unknown"]) }),
}).strict();

export const TreasuryReserveInput = z.object({
  syntheticOnly: z.literal(true),
  currency: z.enum(["CNY", "USD"]),
  periods: z.array(row).min(1).max(12),
}).strict();
const state = z.enum(["covered", "shortfall", "unverifiable"]);
export const TreasuryReserveOutput = z.object({
  scope: z.literal("synthetic-reserve-coverage-draft"),
  currency: TreasuryReserveInput.shape.currency,
  periods: z.array(z.object({
    evidence: row,
    cashOnly: z.object({ status: state, headroomMinorUnits: total.nullable() }).strict(),
    knownAvailableFacilityMinorUnits: amount.nullable(),
    cashPlusFacility: z.object({ status: state, headroomMinorUnits: total.nullable() }).strict(),
  }).strict()).min(1).max(12),
  requiresHumanReview: z.literal(true),
}).strict();

const sourceRef = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const TreasuryReserveSourceRequest = z.object({
  compatibility: z.literal("S092-project-treasury-reserve-v1"),
  projectId: id,
  source: sourceRef,
}).strict();
const source = sourceRef.extend({ artifactId: id, projectId: id });
export const BoundTreasuryReserveInput = TreasuryReserveInput.extend({ source });
export const BoundTreasuryReserveOutput = TreasuryReserveOutput.extend({ source });
