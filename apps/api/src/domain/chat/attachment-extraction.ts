import { designWorkbench as DW } from "@repo/contracts";

/**
 * #946 · F153/W1 (V9-b) -- pure domain routing for attachment text extraction by MIME type.
 *
 * Innermost layer (no anydoc, object storage, or I/O): maps each MIME type to an extraction plan:
 *   - `convert`     -> `AttachmentToMarkdownPort` (anydoc) with explicit `format` (required for
 *                      signatureless formats like CSV; see PROP-CHAT-ANYDOC-INTEGRATION-001).
 *   - `passthrough` -> already plain text (txt/md); bypasses anydoc.
 *   - `vision`      -> images (png/jpeg/webp) routed to `AttachmentVisionPort` (VLM) for OCR +
 *                      visual description into markdown, persisted via the same `derived_representations`
 *                      path as `convert` (#1560 / P1, superseding earlier tesseract CE-014 plans).
 *   - `unsupported` -> cannot extract text (non-allowlisted MIME; scanned PDFs reported by anydoc).
 *                      Attachment remains stored, just excluded from text context.
 *
 * ⚠ `ATTACHMENT_MIME_ALLOWLIST` in `chat-file-upload.ts` is the sole MIME allowlist; tests
 *   verify every allowlisted MIME has an explicit plan here.
 */

/** anydoc `Format` string literal (NAPI const enum is inlined at runtime). */
export type AnydocFormat = "pdf" | "docx" | "xlsx" | "pptx" | "csv";

/**
 * Per-attachment character cap for extracted context (~4,000 chars ~ 1,000 tokens) to keep a
 * single large document from exhausting thread context. Full text stays in object storage for
 * future relevance-based recall.
 */
export const EXTRACTED_EXCERPT_MAX_CHARS = 4000;

/**
 * Inline synchronous extraction threshold (3 MB): attachments <= this size extract inline during
 * upload; larger files queue asynchronously to bound upload latency and peak memory
 * (see PROP-CHAT-ANYDOC-INTEGRATION-001).
 */
export { ATTACHMENT_SYNC_EXTRACTION_MAX_BYTES } from "@repo/contracts/chat-file-upload";

/** Caps extracted markdown to `EXTRACTED_EXCERPT_MAX_CHARS` with an explicit truncation notice. */
export function boundedExcerpt(markdown: string): string {
  if (markdown.length <= EXTRACTED_EXCERPT_MAX_CHARS) return markdown;
  return `${markdown.slice(0, EXTRACTED_EXCERPT_MAX_CHARS)}\n…（内容较长，此处仅为前 ${EXTRACTED_EXCERPT_MAX_CHARS} 字摘录）`;
}

export type ExtractionPlan =
  | { readonly kind: "convert"; readonly format: AnydocFormat }
  | { readonly kind: "passthrough" }
  /** Images: routed to VLM for text transcription + visual description (#1560 P1). */
  | { readonly kind: "vision"; readonly mime: ImageMime }
  | { readonly kind: "unsupported"; readonly reason: "unknown-type" };

/** Image MIME subset routed through the vision path (allowlist single source stays in contracts). */
export type ImageMime = DW.ImageMime;

/**
 * Maps MIME -> extraction plan. Non-allowlisted MIMEs should already be rejected at upload by
 * `checkAttachmentBytesAndType`; conservatively returns `unsupported` if reached.
 */
export function planExtraction(mime: string): ExtractionPlan {
  switch (mime) {
    case "application/pdf":
      return { kind: "convert", format: "pdf" };
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return { kind: "convert", format: "docx" };
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return { kind: "convert", format: "xlsx" };
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return { kind: "convert", format: "pptx" };
    case "text/csv":
      return { kind: "convert", format: "csv" };
    case "text/plain":
    case "text/markdown":
      return { kind: "passthrough" };
    case "image/png":
    case "image/jpeg":
    case "image/webp":
      return { kind: "vision", mime };
    default:
      // Outside allowlist: conservatively mark unsupported; never guess a format or send unverified bytes to VLM.
      return { kind: "unsupported", reason: "unknown-type" };
  }
}
