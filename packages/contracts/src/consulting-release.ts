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

export const ReleaseOverview = z.object({
  batch: z.object({ id, queue: id, sampleLimit: z.number().int().positive() }).strict().nullable(),
  evidence: ReleaseEvidence.nullable(),
  gaps: z.array(z.enum(["pilot_not_ready", "candidate_not_accepted", "checklist_not_accepted", "it_reviewer_missing"])),
  itCandidates: z.array(z.object({ userId: id }).strict()),
  canOpen: z.boolean(), viewerRole: ReleaseRole.nullable(),
  packet: ReleasePacket.nullable(), signoffs: z.array(ReleaseSignoff),
  history: z.array(z.object({ packet: ReleasePacket, signoffs: z.array(ReleaseSignoff) }).strict()),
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
  sign: {
    method: "POST", path: "/projects/:projectId/consulting-release/:batchId/:packetId/signoffs",
    params: scope.extend({ packetId: id }), in: ReleaseSignoffInput, out: ReleaseSignoff,
  },
} as const;
