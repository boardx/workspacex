/**
 * #1560 / P1 -- `AttachmentVisionPort`: capability boundary turning **image bytes** into "text transcription +
 * visual description" markdown.
 *
 * Provider failure shape matches `AttachmentToMarkdownPort` (`{ ok: true, ... } | { ok: false, code }`);
 * billing admission errors remain `CreditConsumptionError` so the worker can record an actionable quota error
 * rather than disguising it as a provider network failure. Thus the extraction core `extractAttachment` handles
 * both paths identically: receive markdown -> `putOnce` full text -> `recordExtracted` (excerpt to DB).
 * Image extraction **adds no new columns and no new persistence path** (#1560 delivery contract).
 *
 * The concrete VLM (Alibaba Cloud Bailian Qwen-VL) appears only in infrastructure; the prompt protocol and output
 * structure live in domain (`domain/chat/attachment-vision.ts`).
 */

/**
 * Vision extraction failure codes -- **closed enum**, persisted verbatim into `chat_message_attachments.extraction_error`.
 * Each entry corresponds to a real reason the model produced no content; there is never a fifth "pretend it succeeded" option.
 *
 * - `visionNotConfigured`: this deployment has no vision capability (`KERNEL_MODEL_API_KEY` unset / no vision port wired).
 * - `visionModelUnavailable`: upstream explicitly reports the model does not exist or access is denied (e.g. Bailian "Model not exist").
 * - `visionImageTooLarge`: image bytes exceed the vision model's per-image limit (checked locally and rejected honestly before sending).
 * - `visionRejected`: upstream accepted the request but returned no usable content (safety filter, empty reply, etc.).
 * - `visionTransport`: **retryable** network / 5xx / timeout failure -- not terminal; handled by the outbox retry window.
 */
export type VisionErrorCode =
  | "visionNotConfigured"
  | "visionModelUnavailable"
  | "visionImageTooLarge"
  | "visionRejected"
  | "visionTransport";

/** `visionTransport` is the only retryable category; all others are deterministic failures where retrying is pointless. */
export function isRetryableVisionError(code: VisionErrorCode): boolean {
  return code === "visionTransport";
}

export type VisionResult =
  | {
      readonly ok: true;
      /** Composed output markdown (domain `composeVisionMarkdown`). */
      readonly markdown: string;
      /** Actual model name (with version) taken verbatim from config; never a stub. */
      readonly modelId: string;
    }
  | { readonly ok: false; readonly code: VisionErrorCode };

export interface AttachmentVisionPort {
  /**
   * Run visual understanding on `bytes` (`mime` is png/jpeg/webp). Provider failures converge to `{ ok: false, code }`;
   * billing admission errors remain structured exceptions. Implementations **must not** return empty markdown on failure
   * to masquerade as success.
   */
  describeImage(bytes: Uint8Array, mime: string): Promise<VisionResult>;
}

export const ATTACHMENT_VISION = Symbol("AttachmentVisionPort");
