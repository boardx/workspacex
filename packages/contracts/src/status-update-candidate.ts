import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const id = z.string().min(1).max(120);
export const StatusUpdateCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  asOf: date,
  toleranceWorkingDays: z.number().int().min(0).max(365).nullable(),
  holidays: z.array(date).max(366),
  item: z.discriminatedUnion("state", [
    z.object({ state: z.literal("proposal"), id }).strict(),
    z.object({ state: z.literal("no-evidence"), id, stale: z.boolean() }).strict(),
    z.object({
      state: z.literal("snapshot"), id, evidenceRef: id,
      status: z.enum(["inbox", "todo", "in_progress", "review", "done"]),
      dueAt: date.nullable(), needsOwner: z.boolean(),
      findings: z.array(z.enum(["closure-unverified", "stale", "waiting-too-long"])).max(3),
    }).strict(),
  ]),
}).strict();

export const StatusUpdateCandidateOutput = z.object({
  itemId: id,
  status: z.enum(["unknown", "needs-human-judgment", "green", "yellow", "red"]),
  ruleId: z.enum(["SR-A0", "SR-A1", "SR-A2", "SR-A3", "SR-A4", "SR-A5", "SR-A6", "SR-A7", "SR-A8"]),
  reason: z.enum(["not-materialized", "no-evidence", "stale-evidence", "no-due-date", "tolerance-not-configured"]).nullable(),
  evidenceRef: id.nullable(),
  lateWorkingDays: z.number().int().nonnegative().nullable(),
}).strict();
