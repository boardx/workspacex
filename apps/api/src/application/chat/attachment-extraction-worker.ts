/**
 * #946 · F153/W1 (V9-b) -- attachment extraction (application: orchestration, no DB/anydoc details).
 *
 * Both entry points share the same **extraction core** `extractAttachment`:
 *   - Async worker `runExtractionTick`: claim outbox job -> extractAttachment -> complete/retry.
 *   - Sync inline (<=3MB, see upload use case): call extractAttachment directly, no job.
 *
 * Extraction route is chosen by domain `planExtraction(mime)`: convert (anydoc) / passthrough
 * (txt/md bytes are already text) / vision (images sent to VLM for transcription + description,
 * #1560 P1) / unsupported (outside allowlist).
 * Replay idempotency relies on putOnce -> ObjectExistsError = already stored, skip.
 *
 * All three text-producing paths (convert / passthrough / vision) **converge on one persistence
 * path**: putOnce full markdown -> recordExtracted(extracted_ref + bounded excerpt). Images have
 * no second set of fields and no second state machine.
 *
 * Failure semantics have **two categories**: deterministic errors (`ConvertErrorCode` for convert,
 * `visionNotConfigured` / `visionModelUnavailable` / `visionRejected` for vision) -> mark
 * attachment `failed` (terminal, with honest error code); I/O errors (read bytes / putOnce / DB
 * blips, `visionTransport` for vision) -> return "retry", letting the job side `markJobFailed`
 * retry via staleness. **No third category**: never persist an empty `extracted` to fake success.
 */
import {withCreditSubject} from "../billing/credit-execution-context";
import {CreditConsumptionError} from "../billing/credit-consumption";
import type { OrgId } from "../../domain/org-id";
import { planExtraction, boundedExcerpt } from "../../domain/chat/attachment-extraction";
import type { ObjectStore } from "../artifact/ports";
import { ObjectExistsError } from "../artifact/ports";
import type { AttachmentToMarkdownPort } from "./attachment-to-markdown.port";
import { isRetryableVisionError, type AttachmentVisionPort } from "./attachment-vision.port";
import type { AttachmentExtractionJob, AttachmentExtractionStore } from "./attachment-extraction-store";

/** Claimed, but attempts exceeded the cap: stop retrying indefinitely. */
export const MAX_EXTRACTION_ATTEMPTS = 5;

export type ExtractionOutcome = "extracted" | "unsupported" | "failed" | "retry" | "gone";

/** Dependencies of the extraction core (excluding job/log) -- shared by worker and inline paths. */
import type {PhysicalPurgePort} from "../files/physical-delete-ports";
import {cleanupPendingAttachment} from "./pending-attachment-cleanup";
export interface ExtractionCoreDeps {
  readonly purge?:PhysicalPurgePort;
  readonly store: ObjectStore;
  readonly extraction: AttachmentExtractionStore;
  readonly converter: AttachmentToMarkdownPort;
  /**
   * #1560 P1: image vision extraction port. **Optional** -- when unwired (older tests or
   * deployments without vision configured), images honestly land as `failed` +
   * `visionNotConfigured`, never silently empty and never falling back to `unsupported` as if
   * this file type were inherently unextractable.
   */
  readonly vision?: AttachmentVisionPort;
}

export interface AttachmentExtractionDeps extends ExtractionCoreDeps {
  readonly log: (message: string, ctx?: Record<string, unknown>) => void;
}

export type ExtractionTickResult =
  | { readonly claimed: false }
  | { readonly claimed: true; readonly attachmentId: string; readonly outcome: ExtractionOutcome };

/** Object key for extracted markdown -- deterministically named by attachmentId (no per-attempt randomness), so replays hit the same key. */
export function extractedObjectKey(orgId: OrgId, attachmentId: string): string {
  return `chat-attachments-extracted/${orgId}/${attachmentId}.md`;
}

/**
 * Extract an attachment to a terminal state (recording extracted/unsupported/failed in chat_message_attachments).
 * **Does not touch outbox jobs**—only returns a result code; job lifecycle is handled by the caller (worker); inline path has no job.
 *
 * Returning `"retry"` means a retryable I/O failure occurred (byte read failed, bytes not yet landed, putOnce failed with non-ObjectExists),
 * with **no terminal state recorded**—attachment stays pending for the caller to decide retry handling (worker markJobFailed; inline can fall back to enqueueing).
 */
export async function extractAttachment(
  deps: ExtractionCoreDeps,
  orgId: OrgId,
  attachmentId: string,
): Promise<ExtractionOutcome> {
  let att: Awaited<ReturnType<AttachmentExtractionStore["readAttachment"]>>;
  try {
    att = await deps.extraction.readAttachment(orgId, attachmentId);
  } catch {
    return "retry";
  }
  if (att === null) return "gone"; // Attachment already deleted (thread/message cascade delete)

  if(await deps.extraction.isCancelled?.(orgId,attachmentId)){try{await cleanupPendingAttachment(deps,orgId,attachmentId);return "gone";}catch{return "retry";}}
  const plan = planExtraction(att.mime);
  if (plan.kind === "unsupported") {
    await deps.extraction.recordUnsupported(orgId, attachmentId);
    return "unsupported";
  }

  let bytes: Uint8Array | null;
  try {
    bytes = await deps.store.get(att.storageRef);
  } catch {
    return "retry";
  }
  if (bytes === null) return "retry"; // Bytes not yet landed in object storage—retryable, not a terminal failure

  let markdown: string;
  if (plan.kind === "passthrough") {
    markdown = new TextDecoder().decode(bytes);
  } else if (plan.kind === "vision") {
    if (deps.vision === undefined) {
      // This deployment lacks vision capability—record failed + reason honestly; never pretend content was extracted.
      await deps.extraction.recordFailed(orgId, attachmentId, "visionNotConfigured");
      return "failed";
    }
    if(!att.uploadedBy){await deps.extraction.recordFailed(orgId,attachmentId,"credit_accounting_unavailable");return "failed";}
    let v:Awaited<ReturnType<AttachmentVisionPort["describeImage"]>>;
    try{v=await withCreditSubject({orgId,userId:att.uploadedBy},()=>deps.vision!.describeImage(bytes!,plan.mime));}
    catch(error){if(!(error instanceof CreditConsumptionError))throw error;await deps.extraction.recordFailed(orgId,attachmentId,error.code);return "failed";}
    if (!v.ok) {
      if (isRetryableVisionError(v.code)) return "retry"; // Network/5xx—no terminal state recorded; let outbox retry
      await deps.extraction.recordFailed(orgId, attachmentId, v.code);
      return "failed";
    }
    markdown = v.markdown;
  } else {
    const r = await deps.converter.convert(bytes, plan.format);
    if (!r.ok) {
      // Deterministic convert error—retrying is pointless; record failed (terminal).
      await deps.extraction.recordFailed(orgId, attachmentId, r.code);
      return "failed";
    }
    markdown = r.markdown;
  }

  // Persist full-text markdown (putOnce is idempotent: hitting ObjectExistsError on replay counts as landed; proceed to record status).
  const extractedRef = extractedObjectKey(orgId, attachmentId);
  const write=async()=>{try{await deps.store.putOnce(extractedRef,new TextEncoder().encode(markdown),"text/markdown");}catch(e){if(!(e instanceof ObjectExistsError))throw e;}};
  try{
    if(deps.extraction.publishExtracted){
      if(!await deps.extraction.publishExtracted(orgId,attachmentId,extractedRef,boundedExcerpt(markdown),write)){
        if(await deps.extraction.isCancelled?.(orgId,attachmentId)){await cleanupPendingAttachment(deps,orgId,attachmentId);}return "gone";
      }
    }else{await write();await deps.extraction.recordExtracted(orgId,attachmentId,extractedRef,boundedExcerpt(markdown));}
  }catch{return "retry";}
  return "extracted";
}

/** One tick: claim an outbox job and process it to a terminal state (or mark for retry). No work → claimed:false. */
export async function runExtractionTick(
  deps: AttachmentExtractionDeps,
  orgId: OrgId,
  workerId: string,
  staleAfterMs = 5 * 60 * 1000,
): Promise<ExtractionTickResult> {
  const job = await deps.extraction.claimNext(orgId, workerId, staleAfterMs);
  if (job === null) return { claimed: false };
  const outcome = await processJob(deps, orgId, job);
  return { claimed: true, attachmentId: job.attachmentId, outcome };
}

async function processJob(
  deps: AttachmentExtractionDeps,
  orgId: OrgId,
  job: AttachmentExtractionJob,
): Promise<ExtractionOutcome> {
  const cancelled=await deps.extraction.isCancelled?.(orgId,job.attachmentId);
  if (job.attempts > MAX_EXTRACTION_ATTEMPTS && !cancelled) {
    // Repeated failures hit max attempts: record failed (malformed fallback) and delete the job so one poison item doesn't block the queue.
    await deps.extraction.recordFailed(orgId, job.attachmentId, "malformed");
    await deps.extraction.complete(orgId, job.jobId);
    return "failed";
  }

  const outcome = await extractAttachment(deps, orgId, job.attachmentId);
  if (outcome === "retry") {
    deps.log("attachment extraction step failed, will retry", { attachmentId: job.attachmentId });
    await deps.extraction.markJobFailed(orgId, job.jobId, "extraction step failed, will retry");
    return "retry";
  }
  // extracted / unsupported / failed / gone — all terminal states; delete the job to drain.
  await deps.extraction.complete(orgId, job.jobId);
  return outcome;
}
