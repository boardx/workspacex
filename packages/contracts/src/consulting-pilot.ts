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
    active: z.boolean(), canRegister: z.boolean(), canReview: z.boolean(),
  }).strict().nullable(),
  events: z.array(PilotEvent),
}).strict();
export type PilotLedger = z.infer<typeof PilotLedger>;

export const PilotErrorCode = z.enum([
  "pilot_input_invalid", "pilot_not_found", "pilot_not_reviewer", "pilot_batch_changed",
  "pilot_sample_limit", "pilot_sample_conflict", "pilot_invalid_disposition",
]);

export const operations = {
  ledger: {
    method: "GET", path: "/projects/:projectId/consulting-pilot",
    in: z.object({ projectId: id, batchId: id.optional() }).strict(),
    out: PilotLedger,
  },
  recordEvent: {
    method: "POST", path: "/projects/:projectId/consulting-pilot/:batchId/events",
    in: PilotCommand,
    params: z.object({ projectId: id, batchId: id }).strict(),
    out: PilotEvent,
  },
} as const;
