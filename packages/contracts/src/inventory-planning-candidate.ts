import { z } from "zod";

const id = z.string().min(1).max(100);
const quantity = z.number().int().min(0).max(1_000_000);
const day = z.number().int().min(1).max(31);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({ projectId: id, locationId: id, intent: z.literal("review-stock-coverage") }).strict();
const item = z.object({
  sku: id,
  unit: id,
  stock: z.object({ onHand: quantity.nullable(), reserved: quantity.nullable(), evidence: source }).strict(),
  planEvidence: source,
  demand: z.array(z.object({ day, units: quantity.nullable() }).strict()).max(31),
  receipts: z.array(z.object({
    receiptId: id, day, units: quantity, state: z.enum(["confirmed", "proposed"]),
  }).strict()).max(50),
}).strict();

export const InventoryPlanningCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, horizonDays: day, items: z.array(item).min(1).max(40),
}).strict();

export const InventoryPlanningCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  horizonDays: day,
  items: z.array(z.object({
    sku: id, unit: id,
    stockEvidence: source, planEvidence: source,
    openingAvailable: z.number().int().nullable(),
    days: z.array(z.object({
      day, demand: quantity.nullable(), confirmedReceipts: z.number().int().nonnegative(),
      proposedReceiptsExcluded: z.number().int().nonnegative(), projectedClosing: z.number().int().nullable(),
    }).strict()).min(1).max(31),
    firstKnownShortfallDay: day.nullable(),
    firstUnknownDay: day.nullable(),
    finding: z.enum(["known-shortfall", "insufficient-evidence", "covered-in-fixture"]),
    proposedAction: z.enum(["review-shortfall", "request-missing-stock-or-demand", "review-coverage"]),
  }).strict()).min(1).max(40),
  validation: z.literal("matched-sku-closed-day-bounds"),
  assumptions: z.tuple([z.literal("confirmed-arrival-before-same-day-demand")]),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("forecast-is-declared")]),
  humanReviewRequired: z.literal(true),
}).strict();
