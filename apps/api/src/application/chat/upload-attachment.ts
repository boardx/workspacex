import type {Attachment as PublicAttachment} from "@repo/contracts/chat-file-upload";
/**
 * #946 · V9-a F150 -- Upload attachment use case (application-layer orchestration).
 *
 * Orchestration order (exhaustive failure surface, contract `ChatAttachmentError`):
 *   ① Write permission: `findThreadFacts` → `resolveVisibility` → reject only `projectRole === "observer"`.
 *      **Deliberately matches `message-roundtrip.ts`, not `land-as-artifact`** -- the latter rejects
 *      `null` role (personal threads), which would block legitimate uploads in personal chats. You
 *      upload to send via `createMessage`, and personal chats can send messages, so upload write
 *      permission must match message sending.
 *   ② Size + allowlist: pure domain `checkAttachmentBytesAndType`. Byte size uses **actual received**
 *      length (`bytes.byteLength`), not client-declared size. `mime` is the **controller-verified**
 *      authoritative value (declared mime mismatching sniffed bytes = `MIME_MISMATCH`, checked in
 *      the controller prior to this use case).
 *   ③ Count: pending (unattached) count for this thread via `checkAttachmentCount`.
 *   ④ Object storage before DB: `putOnce` failure ⇒ no insert (no ghost attachment, `STORAGE_UNAVAILABLE`).
 */
import type { OrgId } from "../../domain/org-id";
import {
  checkAttachmentBytesAndType,
  checkAttachmentCount,
} from "../../domain/chat/attachment-upload";
import type { ObjectStore } from "../artifact/ports";
import type { IdFactory } from "../artifact/ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { ATTACHMENT_SYNC_EXTRACTION_MAX_BYTES } from "../../domain/chat/attachment-extraction";
import { extractAttachment } from "./attachment-extraction-worker";
import type { AttachmentExtractionStore } from "./attachment-extraction-store";
import type { AttachmentToMarkdownPort } from "./attachment-to-markdown.port";
import type { AttachmentVisionPort } from "./attachment-vision.port";
import type { AttachmentExtractionExecutorPort } from "./attachment-extraction-executor.port";

/** Upload failure -- carries a specific contract `ChatAttachmentError` code mapped to HTTP error by the controller. */
export class AttachmentUploadError extends Error {
  constructor(public readonly code:
    | "FILE_TOO_LARGE"
    | "FILE_TYPE_REJECTED"
    | "ATTACHMENT_LIMIT_EXCEEDED"
    | "NO_WRITE_ROLE"
    | "STORAGE_UNAVAILABLE") {
    super(code);
    this.name = "AttachmentUploadError";
  }
}

export interface AttachmentRow extends Pick<PublicAttachment,"extractionStatus"|"extractionError"> {
  readonly uploadedBy?: string;
  readonly id: string;
  readonly orgId: OrgId;
  readonly threadId: string;
  readonly storageRef: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly createdAt: string;
  readonly extractedExcerpt?: string | null;
}

export interface AttachmentCommandRepository {
  /**
   * Current pending (`message_id IS NULL`) attachment count for this thread -- for count limit checks.
   * Returns `Guarded<number>`: all tenant-table reads exit through permission-filter (R7 / coherence X-1,
   * enforced by `lint-permission-paths`); callers must disclose with a decision to obtain the value.
   */
  countPendingByThread(orgId: OrgId, threadId: string): Promise<Guarded<number>>;
  /** Persists a pending attachment row (`message_id` always NULL; attaching to a message sets it on another path). */
  insertAttachment(row: AttachmentRow, writeObject: () => Promise<void>): Promise<void>;
  cancelPending?(orgId: OrgId,threadId:string,id:string,userId:string):Promise<"missing"|"cancelled"|"sent"|"denied">;
  /**
   * #1584 -- Fetch one attachment row by id (for preview/download); `null` if no such id in this thread.
   * Returns `Guarded<AttachmentRow | null>`: tenant-table reads exit through permission-filter (R7),
   * requiring disclosure with a decision. Does not distinguish pending vs attached -- read permission
   * is identical and depends solely on "can you see this thread", not whether it is attached to a message.
   */
  findById(orgId: OrgId, threadId: string, attachmentId: string): Promise<Guarded<AttachmentRow | null>>;
  /**
   * `listThreadAttachments` (#728 D9, right-sidebar "Materials"): all candidate attachment rows
   * **attached to messages** in this thread (`message_id IS NOT NULL`), ordered by `created_at DESC`.
   * Pending attachments still in the composer are excluded -- they are drafts, not materials produced
   * by this conversation. Same division of responsibility as `ArtifactLandingRepository.listByThread`:
   * no visibility filtering here; filtering happens via `resolveVisibility` in the application layer.
   */
  listSentByThread(orgId: OrgId, threadId: string): Promise<readonly SentAttachmentRow[]>;
}

/** Attachment row attached to a message -- used by `listThreadAttachments`; adds `messageId` over `AttachmentRow`. */
export interface SentAttachmentRow extends AttachmentRow {
  readonly messageId: string;
}

/** DI token -- paired with `CHAT_MESSAGE_COMMAND_REPOSITORY`, bound in `kernel.module`. */
export const CHAT_ATTACHMENT_COMMAND_REPOSITORY = Symbol("ChatAttachmentCommandRepository");

export interface UploadAttachmentDeps extends ResolveVisibilityDeps {
  readonly attachments: AttachmentCommandRepository;
  readonly store: ObjectStore;
  readonly attachmentIds: IdFactory;
  readonly clock: { now(): string };
  /**
   * F153 (V9-b, optional) -- content extraction subsystem. Extraction triggers only when all three
   * are provided; if omitted, upload + storage still succeed (content just won't enter context).
   * Optional so unit tests for `uploadAttachment` do not all need extraction fakes.
   */
  readonly extraction?: AttachmentExtractionStore;
  readonly converter?: AttachmentToMarkdownPort;
  /** #1560 P1: image vision extraction port. Omitted ⇒ images honestly record `failed` + `visionNotConfigured` (never pretending extraction succeeded). */
  readonly vision?: AttachmentVisionPort;
  readonly executor?: AttachmentExtractionExecutorPort;
}

export interface UploadAttachmentInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly threadId: string;
  readonly filename: string;
  /** Authoritative MIME verified by the controller (not raw client declaration). */
  readonly mime: string;
  /** Actual received bytes. `byteLength` is the authoritative size. */
  readonly bytes: Uint8Array;
}

export interface UploadedAttachment extends Pick<PublicAttachment,"extractionStatus"|"extractionError"> {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly createdAt: string;
  readonly extractedExcerpt?: string | null;
}

export async function uploadAttachment(
  deps: UploadAttachmentDeps,
  input: UploadAttachmentInput,
): Promise<UploadedAttachment> {
  // ① Write permission (matches message-roundtrip: reject only observer, allow null role for personal chats)
  const facts = await deps.chat.findThreadFacts(input.orgId, input.threadId);
  if (facts === null) throw new ThreadNotVisibleError();
  const outcome = await resolveVisibility(deps, {
    userId: input.userId, orgId: input.orgId, threadId: input.threadId, projectId: facts.projectId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();
  if (outcome.actor.projectRole === "observer") throw new AttachmentUploadError("NO_WRITE_ROLE");

  // ② Size + allowlist (pure domain; byte size uses actual received bytes)
  const byteLen = input.bytes.byteLength;
  const typeErr = checkAttachmentBytesAndType({ bytes: byteLen, mime: input.mime });
  if (typeErr) throw new AttachmentUploadError(typeErr);

  // ③ Count (pending count in this thread) -- tenant-table read exits via permission-filter, disclosed with this decision.
  const guardedCount = await deps.attachments.countPendingByThread(input.orgId, input.threadId);
  const disclosedCount = discloseDecided(guardedCount, outcome.base);
  if (!isDisclosed(disclosedCount)) throw new ThreadNotVisibleError();
  const countErr = checkAttachmentCount(disclosedCount.payload);
  if (countErr) throw new AttachmentUploadError(countErr);

  // ④ Object storage before DB -- storage failure produces no ghost attachment
  const id = deps.attachmentIds.next("att");
  const storageRef = `chat-attachments/${input.orgId}/${id}`;
  const createdAt = deps.clock.now();
  // Admission and insertion share the repository transaction. A contender that loses
  // the pending slot must be rejected before it creates bytes in object storage.
  await deps.attachments.insertAttachment({
    id, orgId: input.orgId, threadId: input.threadId, storageRef,
    filename: input.filename, mime: input.mime, bytes: byteLen, createdAt, uploadedBy: input.userId,
  }, async () => {
    try {
      await deps.store.putOnce(storageRef, input.bytes, input.mime);
    } catch (e) {
      console.error(`[chat-attachment] putOnce failed key=${storageRef}: ` +
        (e instanceof Error ? `${e.name}: ${e.message}` : String(e)));
      throw new AttachmentUploadError("STORAGE_UNAVAILABLE");
    }
  });

  // ⑤ F153: trigger content extraction. **Must never affect upload result**—attachment is already persisted; extraction is best-effort.
  //    ≤3MB inline (content ready when upload returns); larger or inline retryable failure → enqueue + kick async.
  await triggerExtraction(deps, input.orgId, id, byteLen);

  // Extraction may have synchronously failed on credit admission. Read the persisted
  // outcome through the same permission decision; a failed read never undoes the upload.
  let extractionState: Pick<PublicAttachment,"extractionStatus"|"extractionError"> & { extractedExcerpt?: string | null } = {};
  try {
    const row = discloseDecided(await deps.attachments.findById(input.orgId, input.threadId, id), outcome.base);
    if (isDisclosed(row) && row.payload) {
      if (row.payload.extractionStatus !== undefined) {
        extractionState = {
          extractionStatus: row.payload.extractionStatus,
          extractionError: row.payload.extractionError,
          ...(row.payload.extractedExcerpt ? { extractedExcerpt: row.payload.extractedExcerpt } : {}),
        };
      }
    }
  } catch { /* Uploaded bytes remain available; unknown parsing state stays absent. */ }
  return { id, filename: input.filename, mime: input.mime, bytes: byteLen, createdAt, ...extractionState };
}

/** F153: trigger extraction after a successful upload; no extraction-side issue may fail the upload (attachment is already stored). */
async function triggerExtraction(
  deps: UploadAttachmentDeps,
  orgId: OrgId,
  attachmentId: string,
  byteLen: number,
): Promise<void> {
  const { extraction, converter, vision, executor, store } = deps;
  if (!extraction || !converter || !executor) return; // Extraction subsystem not wired (some unit tests)—skip.
  try {
    if (byteLen <= ATTACHMENT_SYNC_EXTRACTION_MAX_BYTES) {
      // Inline: extract small files immediately so content is ready when upload returns.
      const outcome = await extractAttachment({ store, extraction, converter, vision }, orgId, attachmentId);
      if (outcome !== "retry") return; // Terminal state (extracted/unsupported/failed/gone)
      // retry (retryable I/O failure) -> fall back to async processing.
    }
    await extraction.enqueue(orgId, attachmentId);
    executor.kick(orgId);
  } catch {
    // Extraction trigger itself errored—best-effort enqueue for async fallback, never throw (upload must not fail because of this).
    try {
      await extraction.enqueue(orgId, attachmentId);
      executor.kick(orgId);
    } catch {
      /* Enqueue itself failed—abandon extraction; the attachment upload still succeeded. */
    }
  }
}
