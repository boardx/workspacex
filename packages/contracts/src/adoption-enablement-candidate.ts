import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const topics = z.enum(["permitted-use", "privacy", "review-and-escalation", "safe-practice", "assessment"]);
const sessionModule = z.object({ id, minutes: z.number().int().min(1).max(120), topic: topics, guideRef: id.nullable() }).strict();

export const AdoptionEnablementInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.literal("facilitated-training"),
  minutesAvailable: z.number().int().min(1).max(240),
  modules: z.array(sessionModule).max(24),
}).strict();

export const AdoptionEnablementOutput = z.object({
  scope: z.literal("facilitated-training-draft"),
  agenda: z.array(sessionModule).max(24),
  durationMinutes: z.number().int().min(0).max(2880),
  overByMinutes: z.number().int().min(0).max(2880),
  uncoveredTopics: z.array(topics).max(4),
  modulesMissingGuides: z.array(id).max(24),
  status: z.enum(["ready-for-facilitator-review", "needs-revision"]),
  humanReviewRequired: z.literal(true),
}).strict();
