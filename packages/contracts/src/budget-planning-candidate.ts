import { z } from "zod";

const id = z.string().min(1).max(100);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const amount = z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/);
const total = z.string().regex(/^(?:0|[1-9][0-9]{0,21})$/);
const cap = z.object({ minorUnits: amount.nullable(), evidenceId: id }).strict();
const center = z.object({ centerId: id, cap }).strict();
const allocation = z.object({ allocationId: id, centerId: id, minorUnits: amount.nullable(), evidenceId: id }).strict();
const state = z.enum(["within-cap", "over-cap", "unverifiable"]);

export const BudgetPlanningInput = z.object({
  syntheticOnly: z.literal(true),
  month,
  currency: z.enum(["CNY", "USD"]),
  planCap: cap,
  centers: z.array(center).min(1).max(30),
  allocations: z.array(allocation).min(1).max(100),
}).strict();

const assessment = z.object({
  state,
  cap,
  knownSubtotalMinorUnits: total,
  finalTotalMinorUnits: total.nullable(),
  knownOverageMinorUnits: total.nullable(),
  missingAllocationIds: z.array(id).max(100),
}).strict();
export const BudgetPlanningOutput = z.object({
  scope: z.literal("synthetic-budget-allocation-draft"),
  month,
  currency: BudgetPlanningInput.shape.currency,
  plan: assessment,
  centers: z.array(assessment.extend({
    centerId: id,
    allocations: z.array(allocation).max(100),
  })).min(1).max(30),
  validation: z.enum(["ready-for-review", "needs-resolution"]),
  requiresHumanReview: z.literal(true),
}).strict();
