import { z } from "zod";

const id = z.string().min(1).max(100);
const day = z.number().int().min(1).max(90);
const units = z.number().int().min(0).max(1_000_000);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({ projectId: id, siteId: id, intent: z.literal("review-procurement-coverage") }).strict();
const need = z.object({ needId: id, sku: id, unit: id, neededBy: day, quantity: units.nullable() }).strict();
const commitment = z.object({
  commitmentId: id, sku: id, unit: id, availableOn: day, quantity: units, state: z.enum(["committed", "proposed"]),
}).strict();
const policy = z.object({ sku: id, unit: id, reviewLeadDays: z.number().int().min(0).max(90).nullable() }).strict();

export const ProcurementPlanningCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  scope,
  sources: z.object({ needs: source, commitments: source, planningPolicy: source }).strict(),
  commitmentCoverage: z.enum(["complete", "unknown"]),
  needs: z.array(need).min(1).max(60),
  commitments: z.array(commitment).max(60),
  policy: z.array(policy).max(60),
}).strict();

export const ProcurementPlanningCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  scope,
  sources: ProcurementPlanningCandidateInput.shape.sources,
  lines: z.array(need.extend({
    allocations: z.array(z.object({ commitmentId: id, quantity: units }).strict()).max(60),
    uncoveredQuantity: units.nullable(),
    reviewByDay: z.number().int().min(-89).max(90).nullable(),
    finding: z.enum(["covered-by-commitments", "uncovered-for-review", "insufficient-evidence"]),
    unknowns: z.array(z.enum(["need-quantity-unknown", "earlier-need-unresolved", "commitment-coverage-unknown", "lead-time-unknown"])).max(4),
  })).min(1).max(60),
  excludedProposedCommitmentIds: z.array(id).max(60),
  assumptions: z.tuple([z.literal("need-quantity-already-net-of-stock"), z.literal("allocate-earliest-due-first")]),
  validation: z.literal("matched-sku-and-unit-before-allocation"),
  riskFlags: z.tuple([z.literal("source-authority-unverified")]),
  recommendedAction: z.literal("review-evidence-and-uncovered-needs"),
  humanReviewRequired: z.literal(true),
}).strict();
