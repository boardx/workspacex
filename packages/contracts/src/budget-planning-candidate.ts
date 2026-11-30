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

const sourceRef = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const BudgetPlanningSourceRequest = z.object({
  compatibility: z.literal("S080-project-budget-v1"),
  projectId: id,
  caps: sourceRef,
  allocations: sourceRef,
}).strict();
const context = BudgetPlanningInput.pick({ syntheticOnly: true, month: true, currency: true });
export const BudgetCapSource = context.extend({
  kind: z.literal("caps"), planCap: cap, centers: BudgetPlanningInput.shape.centers,
});
export const BudgetAllocationSource = context.extend({
  kind: z.literal("allocations"), allocations: BudgetPlanningInput.shape.allocations,
});
const receipt = sourceRef.extend({ artifactId: id });
const sources = z.object({ projectId: id, caps: receipt, allocations: receipt }).strict();
export const BoundBudgetPlanningInput = BudgetPlanningInput.extend({ sources });
export const BoundBudgetPlanningOutput = BudgetPlanningOutput.extend({ sources });
