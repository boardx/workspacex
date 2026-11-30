import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const date = z.string().date();
const status = z.enum(["not-started", "draft", "in-review", "final"]);
const material = z.object({
  materialId: id, ownerRole: id, status, docRef: id.nullable(),
}).strict();

export const BoardMeetingPreparationInput = z.object({
  compatibility: z.literal("S196-synthetic-readiness-v1"), syntheticOnly: z.literal(true),
  mode: z.literal("readiness-check"),
  meeting: z.object({ meetingId: id, date }).strict(),
  asOf: date,
  governanceProfile: z.object({ sourceRef: id, preReadCalendarDays: z.number().int().min(0).max(90) }).strict().nullable(),
  materials: z.array(material).max(40),
}).strict();

export const BoardMeetingPreparationOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), draftStatus: z.literal("draft"), sensitivity: z.literal("board-confidential"),
    meetingId: id, asOf: date,
    preReadDeadline: date.nullable(), deadlineSourceRef: id.nullable(),
    readAhead: z.array(material.extend({
      readiness: z.enum(["ready-for-review", "material-evidence-missing", "overdue", "due-today", "pending", "deadline-unknown"]),
    })).max(40),
    governanceChecks: z.tuple([z.object({ check: z.literal("predeliver-period"), state: z.literal("unknown") }).strict()]),
    limitations: z.tuple([z.literal("no-delivery-evidence"), z.literal("no-governance-determination")]),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.enum(["BOARD_INPUT_INVALID", "BOARD_MEETING_PAST"]) }).strict(),
]);
