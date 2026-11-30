import { z } from "zod";

const id = z.string().min(1).max(80);
const locator = z.object({ versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const evidence = z.object({ kind: z.literal("notes-line"), id, quote: z.string().min(1).max(500) }).strict();

export const MeetingNotesTrialRequest = z.object({
  compatibility: z.literal("S006-project-notes-v1"),
  projectId: id,
  source: locator,
}).strict();

export const MeetingNotesInput = z.object({
  materialKind: z.literal("notes"),
  source: locator.extend({ projectId: id, artifactId: id }),
  text: z.string().min(1).max(16000),
}).strict();

export const MeetingNotesOutput = z.object({
  scope: z.literal("annotated-notes-only"),
  materialKind: z.literal("notes"),
  source: MeetingNotesInput.shape.source,
  decisions: z.array(z.object({
    decisionId: id, statement: z.string(),
    decisionState: z.enum(["recorded-in-notes", "proposed", "conditional"]), condition: z.string().optional(),
    evidence: z.array(evidence).length(1),
  }).strict()),
  commitmentCandidates: z.array(z.object({
    candidateId: id, relatedDecisionId: id, utterance: z.string(), dueAsStated: z.null(),
    requiresConfirmation: z.literal(true), side: z.literal("unknown"),
    evidence: z.array(evidence).length(1),
  }).strict()),
  unresolvedItems: z.array(z.object({ reason: z.literal("unclassified-notes-line"), evidence }).strict()),
  deliveryState: z.literal("draft-not-sent"),
  distributionHint: z.literal("author-only"),
}).strict();

export const RevisedMeetingNotesOutput = MeetingNotesOutput.extend({
  decisions: z.array(MeetingNotesOutput.shape.decisions.element.extend({ supersedes: id.optional() })),
});
