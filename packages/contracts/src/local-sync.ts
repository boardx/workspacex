/**
 * Phase C: Local-First Outbox 实体同步与「免登录访客资产认领上云」契约单源。
 *
 * - 协作文档（2D 白板、3D 空间、富文本草稿）走 Yjs CRDT 增量合并；
 * - 结构化业务实体（对话、项目、记忆、问卷、访谈、附件指针）走本契约定义的
 *   幂等 Outbox 变更队列 + `POST /sync/claim-local-bundle` 认领协议。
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
  /** 客户端生成的全局唯一幂等操作 ID（UUIDv7 / crypto.randomUUID） */
  clientOpId: z.string().min(8).max(128),
  entityKind: SyncEntityKind,
  entityId: z.string().min(1).max(128),
  operation: z.enum(["upsert", "append", "delete"]),
  conflictPolicy: SyncConflictPolicy,
  baseVersion: z.number().int().nonnegative().nullable(),
  payload: z.record(z.string(), z.unknown()),
  /** 若涉及大文件，只传 SHA-256 内容寻址指针，二进制走断点续传 OSS */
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
