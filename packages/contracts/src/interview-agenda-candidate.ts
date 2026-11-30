import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const question = z.object({
  id, objective: id, kind: z.enum(["open-ended", "leading", "confirmatory"]),
  minutes: z.number().int().min(1).max(30),
}).strict();
export const InterviewAgendaInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-interview-agenda"),
  minutesAvailable: z.number().int().min(1).max(120),
  consentBriefingMinutes: z.number().int().min(0).max(30),
  objectives: z.array(id).min(1).max(16), questions: z.array(question).max(24),
}).strict();
export const InterviewAgendaOutput = z.object({
  openQuestionIds: z.array(id).max(24), excludedQuestionIds: z.array(id).max(24),
  objectivesWithoutOpenPrompt: z.array(id).max(16),
  durationMinutes: z.number().int().min(0).max(750),
  overflowMinutes: z.number().int().min(0).max(750),
  status: z.enum(["ready-for-facilitator-review", "needs-revision"]),
  humanReviewRequired: z.literal(true),
}).strict();
