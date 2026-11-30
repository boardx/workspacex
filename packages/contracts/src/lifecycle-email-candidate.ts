import { z } from "zod";

const id = z.string().min(1).max(100);
const caseId = z.string().regex(/^fixture-[1-9]\d{0,7}$/);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({
  projectId: id, sequenceRef: id, intent: z.literal("review-synthetic-lifecycle-sequence"),
}).strict();
const stage = z.enum(["entry-review", "progress-review"]);
const stagedContent = z.object({ stage, content: source }).strict();
const event = z.object({
  eventId: id, ordinal: z.number().int().min(1).max(100),
  kind: z.enum(["entry", "progress", "completion", "withdrawal"]), source,
}).strict();
const fixture = z.object({
  caseId,
  eligibility: z.enum(["declared-in-fixture", "unknown", "declined"]),
  coverage: z.enum(["complete-fixture", "partial-fixture"]),
  events: z.array(event).max(20),
}).strict();

export const LifecycleEmailCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, stages: z.array(stagedContent).length(2),
  fixtures: z.array(fixture).min(1).max(30),
}).strict();

export const LifecycleEmailCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  stages: LifecycleEmailCandidateInput.shape.stages,
  decisions: z.array(z.object({
    caseId,
    status: z.enum(["draft-stage-for-review", "held-for-review", "suppressed-in-fixture"]),
    reason: z.enum(["eligible-fixture-sequence", "withdrawal-recorded", "completion-recorded", "eligibility-declined",
      "eligibility-unknown", "partial-fixture-coverage", "missing-entry", "conflicting-event-sequence"]),
    proposedStage: stagedContent.nullable(),
    evaluatedEvents: z.array(event).max(20),
  }).strict()).min(1).max(30),
  assumption: z.literal("synthetic-sequence-events-and-stages-only"),
  validation: z.literal("checked-synthetic-order-and-suppression"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("no-mailing-authorization")]),
  recommendation: z.literal("review-stage-references-and-held-fixtures"),
  humanReviewRequired: z.literal(true),
}).strict();
