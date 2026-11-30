import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const stage = z.enum(["intake", "review", "awaiting-decision", "closed"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const transition = z.object({ from: stage, to: stage }).strict();
const event = transition.extend({
  sequence: z.number().int().positive().max(1000),
  occurredOn: z.string().date(),
  source,
  anchor: id,
});

export const MatterManagementCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("review-supplied-matter-timeline"),
  scope: z.object({ projectId: id, matterId: id, jurisdiction: overlay }).strict(),
  history: z.object({
    source, matterId: id, reportedStage: stage.nullable(), events: z.array(event).max(50),
  }).strict(),
  checklist: z.object({
    source, jurisdiction: overlay, initialStage: stage, allowedTransitions: z.array(transition).min(1).max(12),
  }).strict(),
}).strict();

export const MatterManagementCandidateOutput = z.object({
  scope: MatterManagementCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  evidence: z.object({ history: source, checklist: source }).strict(),
  timeline: z.array(z.object({
    event,
    status: z.enum(["sequence-gap", "stage-discontinuity", "date-regression", "transition-not-listed", "consistent", "unverified-after-gap"]),
  }).strict()).max(50),
  stageCheck: z.object({
    reportedStage: stage.nullable(),
    evidencedThroughStage: stage.nullable(),
    reproducedStage: stage.nullable(),
    status: z.enum(["matches", "disagrees", "missing-report", "incomplete-history", "blocked-overlay"]),
  }).strict(),
  assumptions: z.tuple([z.literal("synthetic-history-review-only")]),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "reconcile-event-history", "confirm-reported-stage"])).max(3),
  validation: z.object({ overlayMatches: z.boolean(), completeHistory: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
