/**
 * #946 · F153/W1 (V9-b) -- Repository port for the attachment extraction subsystem (outbox queue + extraction result R/W).
 *
 * The outbox part mirrors files' ingestion outbox (`enqueue`/`claimNext`/`complete`/`markJobFailed`);
 * the result part writes extraction outputs back to `chat_message_attachments` (`extracted_ref` + `extraction_status`).
 * anydoc does not appear here (that is `AttachmentToMarkdownPort`); this port touches DB only.
 */
import type { OrgId } from "../../domain/org-id";
import type { ConvertErrorCode } from "./attachment-to-markdown.port";
import type { VisionErrorCode } from "./attachment-vision.port";

/**
 * Closed failure code set written to `chat_message_attachments.extraction_error`: union of the
 * document-conversion (anydoc) enum and the image-vision (VLM, #1560) enum. One column, one single
 * code-set definition.
 */
export type ExtractionErrorCode = ConvertErrorCode | VisionErrorCode | "credit_required" | "credit_accounting_unavailable";

/** A claimed extraction job. */
export interface AttachmentExtractionJob {
  readonly jobId: string;
  readonly attachmentId: string;
  /** Attempts so far (including this one) -- used by the worker for max-attempt protection. */
  readonly attempts: number;
}

/** Attachment facts needed for extraction (byte reference + authoritative MIME). */
export interface AttachmentForExtraction {
  /** Persisted upload actor; null means legacy provenance is unavailable. */
  readonly uploadedBy?: string | null;
  readonly storageRef: string;
  readonly mime: string;
}

export interface AttachmentExtractionStore {
  isCancelled?(orgId:OrgId,id:string):Promise<boolean>;
  publishExtracted?(orgId:OrgId,id:string,ref:string,excerpt:string,write:()=>Promise<void>):Promise<boolean>;
  completeCancelled?(orgId:OrgId,id:string):Promise<void>;
  /** Enqueues an extraction job; `ON CONFLICT (attachment_id) DO NOTHING` -- duplicate enqueue is a no-op. */
  enqueue(orgId: OrgId, attachmentId: string): Promise<void>;

  /**
   * Claims one pending job (or a stale claim older than `staleAfterMs`), setting `processing` and `attempts+1`.
   * `FOR UPDATE SKIP LOCKED` -- multiple workers never contend on the same row. No work → `null`.
   */
  claimNext(orgId: OrgId, workerId: string, staleAfterMs: number): Promise<AttachmentExtractionJob | null>;

  /** Deletes the job row upon completion (drains the queue). Attachment result state is recorded via `record*`, not kept on the job row. */
  complete(orgId: OrgId, jobId: string): Promise<void>;

  /** Job-level failure (**retryable** I/O etc.): `status='failed'`, reclaimable after the staleness window. */
  markJobFailed(orgId: OrgId, jobId: string, error: string): Promise<void>;

  /** Reads extraction inputs for an attachment (byte reference + MIME). Deleted attachment → `null`. */
  readAttachment(orgId: OrgId, attachmentId: string): Promise<AttachmentForExtraction | null>;

  /**
   * Records "extracted": `extractedRef` points to the **full-text** markdown in object storage,
   * `excerpt` is the **bounded excerpt** entering context (domain `boundedExcerpt`), `extraction_status='extracted'`.
   */
  recordExtracted(orgId: OrgId, attachmentId: string, extractedRef: string, excerpt: string): Promise<void>;

  /** Records "non-extractable text" (images, etc.): `extraction_status='unsupported'`, not an error, `extracted_ref` stays NULL. */
  recordUnsupported(orgId: OrgId, attachmentId: string): Promise<void>;

  /**
   * Records "extraction failed" (deterministic error): `extraction_status='failed'`, `extraction_error=code`.
   * Code comes from `ExtractionErrorCode` -- either anydoc codes (convert) or VLM codes (vision, #1560).
   */
  recordFailed(orgId: OrgId, attachmentId: string, code: ExtractionErrorCode): Promise<void>;
}

export const ATTACHMENT_EXTRACTION_STORE = Symbol("AttachmentExtractionStore");
