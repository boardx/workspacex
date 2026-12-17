import type {
  AttachmentExtractionResult,
  ExtractedAttachmentPayload,
} from "./chat-attachment-extractor";

interface LocalAttachmentEntry {
  readonly id: string;
  readonly file?: File;
  readonly extraction: AttachmentExtractionResult;
}

const registry = new Map<string, LocalAttachmentEntry>();

export function createLocalAttachmentId(): string {
  const uuid =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `local_file_${uuid}`;
}

export function isLocalAttachmentId(id: string): boolean {
  return id.startsWith("local_file_");
}

export function registerExtractedAttachment(
  id: string,
  extraction: AttachmentExtractionResult,
  file?: File,
): void {
  registry.set(id, { id, file, extraction });
}

export function getRegisteredAttachment(id: string): LocalAttachmentEntry | undefined {
  return registry.get(id);
}

export function getLocalAttachmentFile(id: string): File | undefined {
  return registry.get(id)?.file;
}

export function buildForwardedAttachmentPayloads(
  items: ReadonlyArray<{ readonly id: string; readonly filename: string; readonly mime: string; readonly bytes: number }>,
): ExtractedAttachmentPayload[] {
  const payloads: ExtractedAttachmentPayload[] = [];
  for (const item of items) {
    const entry = registry.get(item.id);
    if (!entry) continue;
    const { extraction } = entry;
    if (extraction.kind === "binary" && !extraction.extractedText && !extraction.isScannedPdf) {
      continue;
    }
    payloads.push({
      id: item.id,
      filename: item.filename || extraction.filename,
      mime: item.mime || extraction.mime,
      bytes: item.bytes || extraction.bytes,
      ...(typeof extraction.pageCount === "number" ? { pageCount: extraction.pageCount } : {}),
      charCount: extraction.charCount,
      truncated: extraction.truncated,
      isScannedPdf: extraction.isScannedPdf,
      extractedText: extraction.extractedText,
    });
  }
  return payloads;
}

export function clearRegisteredAttachmentsForTest(): void {
  registry.clear();
}
