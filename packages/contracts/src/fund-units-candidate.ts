import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const quantity = z.number().int().min(0).max(1_000_000_000).nullable();
export const FundUnitsInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-fund-unit-reconciliation"),
  period: id, openingUnits: quantity, closingUnits: quantity,
  movements: z.array(z.object({
    id, kind: z.enum(["issued", "redeemed"]), units: quantity, evidenceRef: id.nullable(),
  }).strict()).max(32),
}).strict();
export const FundUnitsOutput = z.object({
  period: id, reportedClosingUnits: quantity,
  expectedClosingUnits: z.number().int().min(-32_000_000_000).max(33_000_000_000).nullable(),
  deltaUnits: z.number().int().min(-33_000_000_000).max(33_000_000_000).nullable(),
  missingMovementIds: z.array(id).max(32),
  status: z.enum(["matched", "discrepancy", "incomplete", "invalid-negative-balance"]),
  humanReviewRequired: z.literal(true),
}).strict();
