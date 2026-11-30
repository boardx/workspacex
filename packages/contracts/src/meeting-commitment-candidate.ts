import { z } from "zod";

const id = z.string().min(1).max(120);
const dateTime = z.string().datetime({ offset: true });
const citation = z.object({ sourceId: id, versionId: id, citationAnchor: id, accessibleAt: dateTime }).strict();
const commitment = z.object({
  id,
  text: z.string().min(1).max(500),
  owner: z.enum(["us", "them"]),
  dueAt: dateTime.optional(),
  recordedStatus: z.enum(["open", "done", "unknown"]),
  ref: citation,
}).strict();

export const MeetingCommitmentInput = z.object({
  syntheticOnly: z.literal(true),
  meetingStage: z.literal("ongoing"),
  generatedAt: dateTime,
  meetingRef: z.object({ id, startAt: dateTime }).strict(),
  priorSummaryRefs: z.array(citation).max(20),
  commitments: z.array(commitment).max(100),
}).strict();

export const MeetingCommitmentOutput = z.object({
  scope: z.literal("prior-commitment-ledger"),
  meetingStage: z.literal("ongoing"),
  meetingRef: MeetingCommitmentInput.shape.meetingRef,
  generatedAt: dateTime,
  validUntil: dateTime,
  priorCommitments: z.array(commitment.omit({ recordedStatus: true }).extend({
    status: z.enum(["open", "done", "overdue", "unknown"]),
  })).max(100),
  coverageGaps: z.array(z.object({
    reason: z.literal("no-prior-summary"),
    detail: z.string(),
  }).strict()).max(1),
}).strict();
