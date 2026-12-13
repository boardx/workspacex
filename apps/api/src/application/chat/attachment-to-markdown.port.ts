/**
 * #946 · F153/W1 (V9-b) -- `AttachmentToMarkdownPort`: **capability boundary** for converting attachment bytes to Markdown.
 *
 * The application layer only knows this port; `@firecrawl/anydoc` appears solely in the infrastructure
 * implementation (`infrastructure/chat/anydoc-attachment-to-markdown.ts`), preserving onion dependency direction.
 * See `docs/proposals/PROP-CHAT-ANYDOC-INTEGRATION-001.md` for selection rationale and constraints.
 *
 * `format` is decided by domain `planExtraction(mime)` and passed explicitly -- anydoc does not sniff
 * signatureless formats (CSV), and implementations must not guess.
 */

/**
 * Extraction failure codes -- **verbatim mirror** of anydoc's `ConvertErrorCode` (the port collapses
 * native errors into this closed enum so upper layers never catch raw Errors). Meanings per anydoc `index.d.ts`:
 * - `unsupported`   Unknown/unconvertible format (including image-only scanned PDFs; OCR belongs to CE-014).
 * - `malformed`     Corrupt structure; no meaningful content extractable.
 * - `encrypted`     Encrypted or password-protected.
 * - `resourceLimit` Triggered decompression/nesting/node-count safety limits.
 * - `missingPart`   Missing a component required to produce meaningful content.
 * - `io`            Read failure.
 */
export type ConvertErrorCode =
  | "unsupported"
  | "malformed"
  | "encrypted"
  | "resourceLimit"
  | "missingPart"
  | "io";

export type ConvertResult =
  | { readonly ok: true; readonly markdown: string }
  | { readonly ok: false; readonly code: ConvertErrorCode };

export interface AttachmentToMarkdownPort {
  /**
   * Convert `bytes` to Markdown according to `format`. Never throws: failures collapse to `{ ok: false, code }`
   * (native error `.code` maps to `ConvertErrorCode`; unmapped errors fall back to `malformed`).
   */
  convert(bytes: Uint8Array, format: string): Promise<ConvertResult>;
}

export const ATTACHMENT_TO_MARKDOWN = Symbol("AttachmentToMarkdownPort");

/** anydoc package name + version, recorded verbatim in extraction record's `generatorModel` (CE contract requirement; single source here). */
export const ATTACHMENT_MARKDOWN_GENERATOR = "@firecrawl/anydoc@0.1.8";
