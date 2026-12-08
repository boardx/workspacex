import { z } from "zod";

const id = z.string().min(1).max(200);
const code = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/);

export const PilotIntake = z.object({
  action: z.literal("register"),
  sampleId: code,
  risk: z.enum(["routine", "high"]),
  policyRef: code.nullable(),
}).strict();
export const PilotDisposition = z.object({
  action: z.enum(["confirm_draft", "close_manual"]),
  sampleId: code,
  resolutionRef: code,
}).strict();
export const PilotCommand = z.union([PilotIntake, PilotDisposition]);
export type PilotCommand = z.infer<typeof PilotCommand>;
export type PilotIntake = z.infer<typeof PilotIntake>;

export const PilotEventKind = z.enum(["awaiting_review", "manual_required", "draft_confirmed", "manual_closed"]);
export type PilotEventKind = z.infer<typeof PilotEventKind>;
export const PilotEventReason = z.enum(["policy_available", "missing_policy", "high_risk", "review_confirmed", "manual_completed"]);
export type PilotEventReason = z.infer<typeof PilotEventReason>;

export const PilotEvent = z.object({
  id,
  sampleId: code,
  kind: PilotEventKind,
  reason: PilotEventReason,
  policyRef: code.nullable(),
  resolutionRef: code.nullable(),
  actorId: id,
  recordedAt: z.string().datetime(),
}).strict();
export type PilotEvent = z.infer<typeof PilotEvent>;

export const PilotLedger = z.object({
  batch: z.object({
    id, originRunId: id, bindingId: id, artifactVersionId: id, queue: id,
    sampleLimit: z.number().int().min(1).max(100), openedAt: z.string().datetime(),
    active: z.boolean(), stopped: z.boolean().optional(), canRegister: z.boolean(), canReview: z.boolean(),
  }).strict().nullable(),
  events: z.array(PilotEvent),
}).strict();
export type PilotLedger = z.infer<typeof PilotLedger>;

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.number().int().nonnegative();
export const PilotEvidence = z.object({
  digest,
  registered: count, draftsConfirmed: count, manualRequired: count, manualResolved: count, pending: count,
  eventIds: z.array(id),
  report: z.object({ bindingId: id, artifactVersionId: id, version: z.number().int().positive() }).strict().nullable(),
}).strict();
export type PilotEvidence = z.infer<typeof PilotEvidence>;

export const PilotDecisionChoice = z.enum(["submit_release_review", "collect_evidence", "stop"]);
export type PilotDecisionChoice = z.infer<typeof PilotDecisionChoice>;
export const PilotDecisionInput = z.object({
  choice: PilotDecisionChoice,
  reason: z.string().trim().min(1).max(1000),
  evidenceDigest: digest,
}).strict();
export type PilotDecisionInput = z.infer<typeof PilotDecisionInput>;
export const PilotDecision = z.object({
  id, batchId: id, choice: PilotDecisionChoice, reason: PilotDecisionInput.shape.reason,
  evidence: PilotEvidence, decidedBy: id, decidedAt: z.string().datetime(),
}).strict();
export type PilotDecision = z.infer<typeof PilotDecision>;
export const PilotAssessment = z.object({
  batch: z.object({ id, queue: id, active: z.boolean(), stopped: z.boolean(), canDecide: z.boolean() }).strict().nullable(),
  evidence: PilotEvidence.nullable(),
  decisions: z.array(PilotDecision),
  releaseReviewGaps: z.array(z.enum(["samples_missing", "dispositions_open", "report_not_accepted"])),
}).strict();
export type PilotAssessment = z.infer<typeof PilotAssessment>;

export const PilotErrorCode = z.enum([
  "pilot_input_invalid", "pilot_not_found", "pilot_not_reviewer", "pilot_batch_changed",
  "pilot_sample_limit", "pilot_sample_conflict", "pilot_invalid_disposition",
  "pilot_evidence_changed", "pilot_release_review_blocked", "pilot_batch_stopped",
]);

export const operations = {
  ledger: {
    method: "GET", path: "/projects/:projectId/consulting-pilot",
    in: z.object({ projectId: id, batchId: id.optional() }).strict(),
    out: PilotLedger,
  },
  assessment: {
    method: "GET", path: "/projects/:projectId/consulting-pilot/assessment",
    in: z.object({ projectId: id, batchId: id.optional() }).strict(),
    out: PilotAssessment,
  },
  decide: {
    method: "POST", path: "/projects/:projectId/consulting-pilot/:batchId/decisions",
    in: PilotDecisionInput,
    params: z.object({ projectId: id, batchId: id }).strict(),
    out: PilotDecision,
  },
  recordEvent: {
    method: "POST", path: "/projects/:projectId/consulting-pilot/:batchId/events",
    in: PilotCommand,
    params: z.object({ projectId: id, batchId: id }).strict(),
    out: PilotEvent,
  },
} as const;
