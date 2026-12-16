/**
 * RT2-104: Chat 多模态附件本地前置管道。
 *
 * 桌面端上传图片/白板截图/音频/PDF 时，按 MIME 类型自动路由到 Local AI Runtime 2.0
 * 的对应原子能力（`vision.analyze` / `document.ocr` / `audio.transcribe`），产出结构化
 * 上下文切片与 Evidence Provenance，严格遵守 `local-only` 零外联边界。
 */
import type { localAiRuntime } from "@repo/contracts";
import { resolveDefaultLocalRuntimeBaseUrl } from "./chat-capability-router";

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
    readonly modelId: string | null;
    readonly backend: string | null;
    readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
    readonly simulated: boolean | null;
    readonly verified: boolean;
  };
}

const SIMULATED_PROVENANCE_RE =
  /(?:^|[-_:/])(?:sim|simulated|mock|stub|fake|synthetic)(?:$|[-_:/])/i;

function normalizeProvenanceField(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function hasSimulatedIdentifier(value: string | null): boolean {
  return value !== null && SIMULATED_PROVENANCE_RE.test(value);
}

export function isRealVerifiedMultimodalChunk(chunk: MultimodalContextChunk): boolean {
  return (
    chunk.provenance.verified &&
    chunk.provenance.simulated === false &&
    !hasSimulatedIdentifier(chunk.provenance.modelId) &&
    !hasSimulatedIdentifier(chunk.provenance.backend)
  );
}

export function describeAttachmentSkipReason(reason: string): string {
  if (reason === "LOCAL_RUNTIME_UNREACHABLE") {
    return "本地 AI 运行时未启动或离线，请检查本地模型服务状态后重试。";
  }
  if (reason.startsWith("UNSUPPORTED_MIME:")) {
    const mime = reason.slice("UNSUPPORTED_MIME:".length) || "unknown";
    return `暂不支持在本地多模态管道解析该文件类型（${mime}）。`;
  }
  if (reason.startsWith("HTTP_")) {
    const status = reason.slice("HTTP_".length);
    return `本地多模态服务暂时不可用（HTTP ${status}），请检查模型就绪状态。`;
  }
  return `本地多模态能力调用未完成（${reason}），请检查本地 OCR / 视觉 / 语音模型状态。`;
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
  const baseUrl = (input.baseUrl ?? resolveDefaultLocalRuntimeBaseUrl()).replace(/\/$/, "");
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
        readonly simulated?: boolean;
        readonly output?: { readonly text?: string; readonly summary?: string };
        readonly provenance?: {
          readonly modelId?: string;
          readonly model?: string;
          readonly backend?: string;
          readonly engine?: string;
          readonly provider?: string;
          readonly simulated?: boolean;
        };
        readonly errorCode?: string;
      };
      if (!data || typeof data !== "object" || !data.ok) {
        skipped.push({ attachmentId: att.id, reason: data?.errorCode ?? "CAPABILITY_FAILED" });
        continue;
      }
      const extractedText =
        data.output?.text ?? data.output?.summary ?? `[${capability}] ${att.name}`;
      const modelId =
        normalizeProvenanceField(data.provenance?.modelId) ??
        normalizeProvenanceField(data.provenance?.model);
      const backend =
        normalizeProvenanceField(data.provenance?.backend) ??
        normalizeProvenanceField(data.provenance?.engine) ??
        normalizeProvenanceField(data.provenance?.provider);
      const identifierLooksSimulated =
        hasSimulatedIdentifier(modelId) || hasSimulatedIdentifier(backend);
      const simulated: boolean | null =
        data.provenance?.simulated === true || data.simulated === true || identifierLooksSimulated
          ? true
          : data.provenance?.simulated === false || data.simulated === false
            ? false
            : null;
      const verified = modelId !== null && backend !== null && simulated !== null;
      chunks.push({
        attachmentId: att.id,
        attachmentName: att.name,
        capability,
        extractedText,
        provenance: {
          modelId,
          backend,
          securityMode: input.securityMode,
          simulated,
          verified,
        },
      });
    } catch {
      skipped.push({ attachmentId: att.id, reason: "LOCAL_RUNTIME_UNREACHABLE" });
    }
  }

  return { chunks, skipped };
}
