import { z } from "zod";

const id = z.string().min(1).max(200);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const ReleaseRole = z.enum(["business", "it"]);
export type ReleaseRole = z.infer<typeof ReleaseRole>;

export const ReleasePacketInput = z.object({
  evidenceDigest: digest,
  itReviewerId: id,
  firstWaveLimit: z.number().int().min(1).max(100),
  opensAt: z.string().datetime(),
  closesAt: z.string().datetime(),
  rollbackRef: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/),
}).strict().refine(value => Date.parse(value.opensAt) < Date.parse(value.closesAt), { path: ["closesAt"] });
export type ReleasePacketInput = z.infer<typeof ReleasePacketInput>;

export const ReleaseSignoffInput = z.object({
  packetDigest: digest,
  decision: z.enum(["approve", "return"]),
  reason: z.string().trim().max(1000).optional(),
}).strict().refine(value => value.decision === "approve" || Boolean(value.reason), { path: ["reason"] });
export type ReleaseSignoffInput = z.infer<typeof ReleaseSignoffInput>;

export const ReleaseArtifact = z.object({
  bindingId: id,
  artifactVersionId: id,
  version: z.number().int().positive(),
  contentHash: digest,
}).strict();
export type ReleaseArtifact = z.infer<typeof ReleaseArtifact>;
export const ReleaseEvidence = z.object({
  digest,
  pilotDecisionId: id,
  pilotEvidenceDigest: digest,
  candidate: ReleaseArtifact,
  checklist: ReleaseArtifact,
}).strict();
export type ReleaseEvidence = z.infer<typeof ReleaseEvidence>;

export const ReleasePacket = z.object({
  id, batchId: id, packetDigest: digest, evidence: ReleaseEvidence,
  businessReviewerId: id, itReviewerId: id, openedBy: id, recordedAt: z.string().datetime(),
  queue: id, firstWaveLimit: z.number().int().min(1).max(100),
  opensAt: z.string().datetime(), closesAt: z.string().datetime(), rollbackRef: id,
}).strict();
export type ReleasePacket = z.infer<typeof ReleasePacket>;
export const ReleaseSignoff = z.object({
  id, packetId: id, role: ReleaseRole, actorId: id,
  decision: z.enum(["approve", "return"]), reason: z.string().nullable(), signedAt: z.string().datetime(),
}).strict();
export type ReleaseSignoff = z.infer<typeof ReleaseSignoff>;

export const FollowthroughAction = z.enum(["start", "pause", "rollback", "verify_recovery", "stabilize", "assign", "takeover", "accept", "review", "decide"]);
export type FollowthroughAction = z.infer<typeof FollowthroughAction>;
const renewalDecision = z.enum(["continue", "hold", "close"]);
const receiptRef = z.string().trim().min(1).max(200);
const followthroughFields = {
  requestId: z.string().uuid(), packetDigest: digest, receiptRef,
};
export const FollowthroughInput = z.discriminatedUnion("action", [
  z.object({ ...followthroughFields, action: z.literal("start"), sampleCount: z.number().int().min(1).max(100) }).strict(),
  z.object({ ...followthroughFields, action: z.literal("assign"), receiverId: id }).strict(),
  z.object({ ...followthroughFields, action: z.literal("decide"), decision: renewalDecision }).strict(),
  z.object({ ...followthroughFields, action: z.enum(["pause", "rollback", "verify_recovery", "stabilize", "takeover", "accept", "review"]) }).strict(),
]);
export type FollowthroughInput = z.infer<typeof FollowthroughInput>;
export const followthroughDeliverables = {
  stabilize: ["A20-T20"], verify_recovery: ["A20-T20"], takeover: ["A21-T21"],
  accept: ["A22-T22", "A22-D03"], review: ["A23-T23", "A23-S02"], decide: ["A24-T24", "A24-D03"],
} as const satisfies Partial<Record<FollowthroughAction, readonly string[]>>;
const FollowthroughEvidence = ReleaseArtifact.extend({ code: id }).strict();
export const FollowthroughEvent = z.object({
  id, sequence: z.number().int().positive(), requestId: z.string().uuid(), action: FollowthroughAction,
  actorId: id, receiptRef, receiverId: id.nullable(), sampleCount: z.number().int().positive().nullable(),
  decision: renewalDecision.nullable(), evidence: z.array(FollowthroughEvidence), recordedAt: z.string().datetime(),
}).strict();
export type FollowthroughEvent = z.infer<typeof FollowthroughEvent>;
export const FollowthroughView = z.object({
  events: z.array(FollowthroughEvent), actions: z.array(FollowthroughAction),
  receiverCandidates: z.array(id), missingDeliverables: z.array(id), evidenceChanged: z.boolean(),
}).strict();
export type FollowthroughView = z.infer<typeof FollowthroughView>;

export const ReleaseOverview = z.object({
  followthrough: FollowthroughView,
  batch: z.object({ id, queue: id, sampleLimit: z.number().int().positive() }).strict().nullable(),
  evidence: ReleaseEvidence.nullable(),
  gaps: z.array(z.enum(["pilot_not_ready", "candidate_not_accepted", "checklist_not_accepted", "it_reviewer_missing"])),
  itCandidates: z.array(z.object({ userId: id }).strict()),
  canOpen: z.boolean(), viewerRole: ReleaseRole.nullable(),
  packet: ReleasePacket.nullable(), signoffs: z.array(ReleaseSignoff),
  history: z.array(z.object({ packet: ReleasePacket, signoffs: z.array(ReleaseSignoff), followthrough: z.array(FollowthroughEvent) }).strict()),
  state: z.enum(["not_started", "awaiting_signoff", "returned", "authorized", "stale", "expired"]),
}).strict();
export type ReleaseOverview = z.infer<typeof ReleaseOverview>;

export const ReleaseErrorCode = z.enum([
  "release_invalid", "release_not_found", "release_forbidden", "release_prerequisite",
  "release_stale", "release_already_signed", "release_window_closed",
]);
export type ReleaseErrorCode = z.infer<typeof ReleaseErrorCode>;

const scope = z.object({ projectId: id, batchId: id }).strict();
export const operations = {
  overview: {
    method: "GET", path: "/projects/:projectId/consulting-release",
    in: scope.extend({ batchId: id.optional() }), out: ReleaseOverview,
  },
  open: {
    method: "POST", path: "/projects/:projectId/consulting-release/:batchId",
    params: scope, in: ReleasePacketInput, out: ReleasePacket,
  },
  followthrough: {
    method: "POST", path: "/projects/:projectId/consulting-release/:batchId/:packetId/followthrough",
    params: scope.extend({ packetId: id }), in: FollowthroughInput, out: FollowthroughEvent,
  },
  sign: {
    method: "POST", path: "/projects/:projectId/consulting-release/:batchId/:packetId/signoffs",
    params: scope.extend({ packetId: id }), in: ReleaseSignoffInput, out: ReleaseSignoff,
  },
} as const;
