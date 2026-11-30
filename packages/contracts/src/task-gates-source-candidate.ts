import { z } from "zod";
import { MeetingNotesInput, RevisedMeetingNotesOutput } from "./meeting-notes-candidate";
import { SyntheticTaskGatesOutput } from "./task-gates-candidate";

const id = z.string().min(1).max(80);
const evidence = RevisedMeetingNotesOutput.shape.commitmentCandidates.element.shape.evidence.element;
const preview = SyntheticTaskGatesOutput.omit({ candidates: true, excluded: true });
export const MeetingNotesReceipt = z.object({
  trialRunId: id, versionId: id, expectedSha256: MeetingNotesInput.shape.source.shape.sha256,
}).strict();
export const TaskGatesSourceRequest = z.object({
  compatibility: z.literal("S017-s006-draft-v1"), projectId: id, meetingReceipt: MeetingNotesReceipt,
}).strict();
export const TaskGatesSourceInput = z.object({ meetingReceipt: MeetingNotesReceipt, notes: RevisedMeetingNotesOutput }).strict();
export const TaskGatesSourceOutput = preview.extend({
  status: z.literal("pending-human-review"),
  source: MeetingNotesInput.shape.source,
  meetingReceipt: MeetingNotesReceipt,
  candidates: z.array(SyntheticTaskGatesOutput.shape.candidates.element.extend({
    requiresConfirmation: z.literal(true), evidence,
  })),
  excluded: z.array(SyntheticTaskGatesOutput.shape.excluded.element.extend({ evidence })),
});

export const TaskGatesDraftReadInput = MeetingNotesReceipt;
export const TaskGatesDraftReadOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({ status: z.literal("read"), receipt: TaskGatesDraftReadInput, draft: TaskGatesSourceOutput }).strict(),
]);

/** Read-only alternative on the existing private Chat draft tool. */
export const W002TrialProgressInput = z.object({
  requestId: z.string().uuid(),
  notesTrialId: TaskGatesDraftReadInput.shape.trialRunId,
  includeDraft: z.boolean().optional().describe("When the exact checkpoint is ready, return its authorized saved draft instead of progress only."),
}).strict();
/** The model-facing tool declaration stays an object for provider compatibility. */
export const TaskGatesPrivateChatModelInput = TaskGatesDraftReadInput.partial().extend({
  progress: W002TrialProgressInput.optional(),
}).strict();
export const TaskGatesPrivateChatInput = z.union([
  TaskGatesDraftReadInput,
  z.object({ progress: W002TrialProgressInput }).strict(),
]);
export const W002TrialProgress = z.object({
  status: z.literal("progress"),
  stage: z.enum(["notes", "gates"]),
  state: z.enum(["not-queued", "queued", "running", "failed", "pending-human-review"]),
}).strict();
export const TaskGatesPrivateChatOutput = z.union([TaskGatesDraftReadOutput, W002TrialProgress]);
