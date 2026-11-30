import { z } from "zod";

const id = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/u);
const date = z.string().length(10).date();
export const ClosePathCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  asOf: date,
  targetSignDate: date,
  workingDates: z.array(date).min(1).max(366),
  completionEvidenceIds: z.array(id).max(100),
  steps: z.array(z.object({
    rowId: id,
    responsibility: z.enum(["us", "them"]),
    dependsOn: z.array(id).max(20),
    durationDays: z.number().int().min(1).max(90).nullable(),
    status: z.enum(["open", "reported-done"]),
    completionEvidenceId: id.nullable(),
  }).strict()).min(1).max(50),
}).strict();

export const ClosePathCandidateOutput = z.object({
  mode: z.literal("synthetic-close-path-preflight"),
  feasibility: z.enum(["feasible", "infeasible", "indeterminate"]),
  targetSignDate: date,
  earliestSignDate: date.nullable(),
  rows: z.array(z.object({
    rowId: id, responsibility: z.enum(["us", "them"]),
    earliestFinish: date.nullable(),
    status: z.enum(["open", "done", "done-unverified"]),
    unresolved: z.enum(["missing-duration", "upstream-unresolved", "calendar-exhausted"]).nullable(),
  }).strict()).min(1).max(50),
  approvalGranted: z.literal(false),
  crmChangeProposals: z.array(z.never()).max(0),
}).strict();
