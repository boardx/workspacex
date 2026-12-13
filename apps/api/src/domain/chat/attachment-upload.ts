/**
 * #946 · V9-a F150 -- pure domain validation for attachment uploads.
 *
 * Innermost layer (no HTTP, object storage, or PostgreSQL): performs the two I/O-free checks
 * (byte size + MIME allowlist); I/O-backed checks (pending count, actor write permission)
 * live in the application layer (`upload-attachment`).
 *
 * ⚠ Numeric caps and allowlists come solely from `ATTACHMENT_LIMITS` / `ATTACHMENT_MIME_ALLOWLIST`
 *   in `@repo/contracts` (`chat-file-upload.ts`) — never duplicated here.
 * ⚠ Callers must pass server-verified `bytes`/`mime` values, not raw client claims.
 */
import { chatFileUpload as CFU } from "@repo/contracts";

/** Failure codes returned by this pure check (subset of `ChatAttachmentError`). */
export type AttachmentBytesTypeError = "FILE_TOO_LARGE" | "FILE_TYPE_REJECTED";

/** Maximum pending attachments allowed per message/thread (from contracts). */
export const ATTACHMENT_PENDING_LIMIT = CFU.ATTACHMENT_LIMITS.maxAttachmentsPerMessage;

/** Maximum byte size per file (from contracts). */
export const ATTACHMENT_MAX_BYTES = CFU.ATTACHMENT_LIMITS.maxBytesPerFile;

/**
 * Validates byte size and MIME allowlist. Returns `null` on pass or the failure code.
 */
export function checkAttachmentBytesAndType(input: {
  readonly bytes: number;
  readonly mime: string;
}): AttachmentBytesTypeError | null {
  if (!Number.isFinite(input.bytes) || input.bytes < 0) return "FILE_TYPE_REJECTED";
  if (input.bytes > ATTACHMENT_MAX_BYTES) return "FILE_TOO_LARGE";
  if (!(CFU.ATTACHMENT_MIME_ALLOWLIST as readonly string[]).includes(input.mime)) {
    return "FILE_TYPE_REJECTED";
  }
  return null;
}

/**
 * Validates whether adding one more attachment would exceed the pending limit for the thread.
 * Returns `"ATTACHMENT_LIMIT_EXCEEDED"` when over limit, else `null`.
 */
export function checkAttachmentCount(pendingCount: number): "ATTACHMENT_LIMIT_EXCEEDED" | null {
  return pendingCount >= ATTACHMENT_PENDING_LIMIT ? "ATTACHMENT_LIMIT_EXCEEDED" : null;
}
