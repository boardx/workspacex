/**
 * RT2-104: Chat 多模态附件本地前置管道。
 *
 * 桌面端上传图片/白板截图/音频/PDF 时，按 MIME 类型自动路由到 Local AI Runtime 2.0
 * 的对应原子能力（`vision.analyze` / `document.ocr` / `audio.transcribe`），产出结构化
 * 上下文切片与 Evidence Provenance，严格遵守 `local-only` 零外联边界。
 */
import type { localAiRuntime } from "@repo/contracts";
import { DEFAULT_LOCAL_RUNTIME_BASE_URL } from "./chat-capability-router";

export interface ChatAttachmentInput {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly contentRef: string;
}

export interface MultimodalContextChunk {
  readonly attachmentId: string;
  readonly attachmentName: string;
  readonly capability: localAiRuntime.StandardCapabilityIdValue;
  readonly extractedText: string;
  readonly provenance: {
    readonly modelId: string;
    readonly backend: string;
    readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
    readonly simulated: false;
  };
}

export function selectAttachmentCapability(
  mimeType: string,
): localAiRuntime.StandardCapabilityIdValue | null {
  const normalized = mimeType.trim().toLowerCase();
  if (normalized.startsWith("audio/")) return "audio.transcribe";
  if (normalized === "application/pdf") return "document.ocr";
  if (normalized.startsWith("image/")) return "vision.analyze";
  return null;
}

export async function preprocessChatAttachmentsLocally(input: {
  readonly attachments: readonly ChatAttachmentInput[];
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<{
  readonly chunks: readonly MultimodalContextChunk[];
  readonly skipped: readonly { readonly attachmentId: string; readonly reason: string }[];
}> {
  const baseUrl = (input.baseUrl ?? DEFAULT_LOCAL_RUNTIME_BASE_URL).replace(/\/$/, "");
  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  const chunks: MultimodalContextChunk[] = [];
  const skipped: { readonly attachmentId: string; readonly reason: string }[] = [];

  for (const att of input.attachments) {
    const capability = selectAttachmentCapability(att.mimeType);
    if (!capability) {
      skipped.push({ attachmentId: att.id, reason: `UNSUPPORTED_MIME:${att.mimeType}` });
      continue;
    }

    try {
      const resp = await fetchFn(`${baseUrl}/v1/capabilities/invoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          capability,
          securityMode: input.securityMode,
          cloudAuthorized: false,
          input: {
            attachmentId: att.id,
            name: att.name,
            mimeType: att.mimeType,
            contentRef: att.contentRef,
          },
        }),
      });
      if (!resp.ok) {
        skipped.push({ attachmentId: att.id, reason: `HTTP_${resp.status}` });
        continue;
      }
      const data = (await resp.json()) as {
        readonly ok?: boolean;
        readonly output?: { readonly text?: string; readonly summary?: string };
        readonly provenance?: { readonly modelId?: string; readonly backend?: string };
        readonly errorCode?: string;
      };
      if (!data.ok) {
        skipped.push({ attachmentId: att.id, reason: data.errorCode ?? "CAPABILITY_FAILED" });
        continue;
      }
      const extractedText =
        data.output?.text ?? data.output?.summary ?? `[${capability}] ${att.name}`;
      chunks.push({
        attachmentId: att.id,
        attachmentName: att.name,
        capability,
        extractedText,
        provenance: {
          modelId: data.provenance?.modelId ?? "qwen3.5:4b",
          backend: data.provenance?.backend ?? "ollama",
          securityMode: input.securityMode,
          simulated: false,
        },
      });
    } catch {
      skipped.push({ attachmentId: att.id, reason: "LOCAL_RUNTIME_UNREACHABLE" });
    }
  }

  return { chunks, skipped };
}
