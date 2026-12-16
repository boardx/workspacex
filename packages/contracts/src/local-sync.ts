/**
 * Phase C: Single source of truth for Local-First Outbox entity sync and guest-to-cloud asset claim.
 *
 * - Collaborative documents (2D whiteboard, 3D spaces, rich-text drafts) use Yjs CRDT incremental merges;
 * - Structured business entities (chats, projects, memories, surveys, interviews, attachment pointers)
 *   use the idempotent Outbox change queue and `POST /sync/claim-local-bundle` claim protocol defined here.
 */
import { z } from "zod";

export const SyncEntityKind = z.enum([
  "project",
  "chat_message",
  "whiteboard_snapshot",
  "spatial_office_config",
  "personal_memory",
  "interview_draft",
  "survey_draft",
  "artifact_pointer",
  "aidt_studio_workshop",
]);
export const SyncEntityKindSchema = SyncEntityKind;
export type SyncEntityKindValue = z.infer<typeof SyncEntityKind>;

export const SyncConflictPolicy = z.enum(["append-only", "crdt-merge", "lww-with-copy"]);
export type SyncConflictPolicyValue = z.infer<typeof SyncConflictPolicy>;

export const LocalSyncOutboxEntry = z.object({
  /** Client-generated globally unique idempotent operation ID (UUIDv7 / crypto.randomUUID). */
  clientOpId: z.string().min(8).max(128),
  entityKind: SyncEntityKind,
  entityId: z.string().min(1).max(128),
  operation: z.enum(["upsert", "append", "delete"]),
  conflictPolicy: SyncConflictPolicy,
  baseVersion: z.number().int().nonnegative().nullable(),
  payload: z.record(z.string(), z.unknown()),
  /** For large files, send only the SHA-256 content-addressed pointer; binary uploads go through resumable OSS. */
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  createdAt: z.string(),
});
export type LocalSyncOutboxEntryValue = z.infer<typeof LocalSyncOutboxEntry>;

export const ClaimLocalBundleRequest = z.object({
  guestDeviceId: z.string().min(4).max(128),
  targetOrgId: z.string().min(1).max(128),
  entries: z.array(LocalSyncOutboxEntry).max(500),
});
export type ClaimLocalBundleRequestValue = z.infer<typeof ClaimLocalBundleRequest>;

export const ClaimLocalBundleResponse = z.object({
  ok: z.boolean(),
  acceptedOpIds: z.array(z.string()),
  skippedDuplicateOpIds: z.array(z.string()),
  conflicts: z.array(
    z.object({
      clientOpId: z.string(),
      entityId: z.string(),
      resolution: z.enum(["kept-copy", "merged", "rejected"]),
      reason: z.string(),
    }),
  ),
  syncedAt: z.string(),
});
export type ClaimLocalBundleResponseValue = z.infer<typeof ClaimLocalBundleResponse>;

/**
 * Cloud-authoritative storage semantics for registered AIDT Studio users:
 * - Once registered/authenticated, cloud PostgreSQL (`aidt_studio_workshops`) is the
 *   authoritative primary persistence store — NOT local-primary with optional cloud mirror.
 * - `offline-recovery-staging` is strictly bounded to:
 *   1. Scope: pending outbox operations / unacknowledged edits while offline, or pre-registration
 *      local workshops awaiting one-time cloud claim.
 *   2. Lifecycle: ephemeral staging until `POST /sync/claim-local-bundle` returns a durable
 *      cloud revision ack; staging outbox entries are purged only AFTER cloud ack.
 *   3. Authorization & Safety: pre-existing local user files on disk (`crates/aidt-engine` JSON)
 *      are NEVER auto-deleted; any local cleanup requires explicit user authorization after
 *      verified cloud persistence.
 */
export const AidtStorageAuthorityModeSchema = z.enum([
  "cloud-authoritative",
  "offline-recovery-staging",
]);
export type AidtStorageAuthorityMode = z.infer<typeof AidtStorageAuthorityModeSchema>;

export const AidtStudioWorkshopSyncPayloadSchema = z.object({
  workshopId: z.string().min(1).max(128),
  title: z.string().min(1).max(500),
  teamName: z.string().max(500).default(""),
  members: z.union([z.string().max(2000), z.array(z.string().max(200))]).default(""),
  updatedAt: z.string(),
  steps: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).default([]),
  artifacts: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).default({}),
  report: z.union([z.record(z.string(), z.unknown()), z.string(), z.null()]).default(null),
  baseRevision: z.number().int().nonnegative().nullable().default(null),
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/i),
});
export type AidtStudioWorkshopSyncPayload = z.infer<typeof AidtStudioWorkshopSyncPayloadSchema>;

export const SyncedAidtWorkshopRecordSchema = z.object({
  workshopId: z.string().min(1).max(128),
  orgId: z.string().min(1).max(128),
  userId: z.string().min(1).max(128),
  title: z.string().min(1).max(500),
  teamName: z.string().max(500),
  members: z.union([z.string().max(2000), z.array(z.string().max(200))]),
  revision: z.number().int().positive(),
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/i),
  payload: AidtStudioWorkshopSyncPayloadSchema,
  storageAuthority: AidtStorageAuthorityModeSchema.default("cloud-authoritative"),
  isConflictCopy: z.boolean().default(false),
  conflictOfWorkshopId: z.string().min(1).max(128).nullable().default(null),
  sourceDeviceId: z.string().min(1).max(128).nullable().default(null),
  updatedAt: z.string(),
  syncedAt: z.string(),
});
export type SyncedAidtWorkshopRecord = z.infer<typeof SyncedAidtWorkshopRecordSchema>;

export const ListSyncedAidtWorkshopsResponseSchema = z.object({
  ok: z.boolean(),
  orgId: z.string().min(1).max(128),
  storageAuthority: AidtStorageAuthorityModeSchema.default("cloud-authoritative"),
  workshops: z.array(SyncedAidtWorkshopRecordSchema),
  syncedAt: z.string().nullable(),
});
export type ListSyncedAidtWorkshopsResponse = z.infer<typeof ListSyncedAidtWorkshopsResponseSchema>;
