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
]);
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
