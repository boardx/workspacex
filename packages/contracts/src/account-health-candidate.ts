import { z } from "zod";

const id = z.string().min(1).max(100);
const count = z.number().int().min(0).max(10000);
const evidence = z.object({ accountId: id, sourceRef: id }).strict();
const engagement = evidence.extend({ current: count, comparison: count });
const milestones = evidence.extend({ assessed: count, overdue: count });
const support = evidence.extend({ openPriorityOne: count, openEscalations: count, openPastSla: count });
const dimension = z.enum(["support", "value", "engagement"]);
const color = z.enum(["red", "amber", "green", "not-visible"]);

export const AccountHealthCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  accountId: id,
  engagement: engagement.nullable(),
  milestones: milestones.nullable(),
  support: support.nullable(),
}).strict();
export const AccountHealthCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  accountId: id,
  dimensions: z.array(z.object({
    dimension, color, sourceRef: id.nullable(), lowBase: z.boolean(),
  }).strict()).length(3),
  overall: z.enum(["red", "amber", "green", "insufficient-evidence"]),
  drivers: z.array(dimension).max(2),
  evidenceThin: z.boolean(),
  validation: z.literal("checked-evidence-scope-and-ordered-health-rules"),
  assumptions: z.tuple([z.literal("synthetic-adopted-account-aggregate-input")]),
  riskFlags: z.tuple([z.literal("review-only-partial-dimensions")]),
  recommendation: z.literal("review-current-evidence-and-missing-dimensions"),
  humanReviewRequired: z.literal(true),
}).strict();
