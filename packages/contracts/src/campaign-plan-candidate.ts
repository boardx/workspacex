import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const amounts = z.number().int().min(0).max(1_000_000_000);
export const CampaignPlanInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-campaign-plan"),
  budgetMinor: amounts, targetDays: z.number().int().min(1).max(500),
  phases: z.array(z.object({
    id, durationDays: z.number().int().min(1).max(30), estimatedCostMinor: amounts.nullable(),
    dependsOn: z.array(id).max(20),
  }).strict()).min(1).max(20),
}).strict();

export const CampaignPlanOutput = z.object({
  phaseWindows: z.array(z.object({ id, startDay: z.number().int().min(0), endDayExclusive: z.number().int().positive() }).strict()).min(1).max(20),
  totalDays: z.number().int().positive(),
  knownCostMinor: z.number().int().min(0),
  status: z.enum(["needs-revision", "needs-cost-input", "ready-for-review"]),
  missingCosts: z.array(id).max(20),
  exceedsBudget: z.boolean(),
  exceedsTargetDays: z.boolean(),
  humanReviewRequired: z.literal(true),
}).strict();
