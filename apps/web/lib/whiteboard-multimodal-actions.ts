/**
 * RT2-501: 2D Fabric.js 白板多模态本地 AI 动作编排层。
 *
 * - 视觉理解 / OCR：统一经 `qwen3.5:4b` / `pp-ocrv5-mobile` 输出结构化便利贴建议；
 * - 情绪板 / 原型生图：唯一采用 `flux-2-klein-4b`（禁用 Z-Image / SD 1.5）；
 * - 返回规范化的白板对象描述（供 Yjs/Fabric canonical projection 写入，不绕过白板状态源）。
 */
import type { localAiRuntime } from "@repo/contracts";
import { resolveDefaultLocalRuntimeBaseUrl } from "./chat-capability-router";

export interface GeneratedStickyDraft {
  readonly id: string;
  readonly text: string;
  readonly color: "yellow" | "purple" | "blue" | "green";
  readonly sourceCapability: "vision.analyze" | "document.ocr";
  readonly modelId: string;
}

export interface GeneratedBoardImageDraft {
  readonly id: string;
  readonly prompt: string;
  readonly imageDataUrl: string;
  readonly modelId: "flux-2-klein-4b";
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
}

export async function extractStickyNotesFromBoardSnapshot(input: {
  readonly imageRef: string;
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<readonly GeneratedStickyDraft[]> {
  const baseUrl = (input.baseUrl ?? resolveDefaultLocalRuntimeBaseUrl()).replace(/\/$/, "");
  const fetchFn = input.fetchImpl ?? globalThis.fetch;

  const resp = await fetchFn(`${baseUrl}/v1/capabilities/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      capability: "vision.analyze",
      securityMode: input.securityMode,
      cloudAuthorized: false,
      preferredModelId: "qwen3.5:4b",
      input: {
        imageRef: input.imageRef,
        instruction: "Extract concise sticky-note bullet points from this whiteboard snapshot.",
      },
    }),
  });

  if (!resp.ok) {
    throw new Error(`LOCAL_VISION_HTTP_${resp.status}`);
  }
  const data = (await resp.json()) as {
    readonly ok?: boolean;
    readonly output?: { readonly text?: string; readonly lines?: readonly string[] };
    readonly provenance?: { readonly modelId?: string };
    readonly errorCode?: string;
  };
  if (!data.ok) {
    throw new Error(data.errorCode ?? "LOCAL_VISION_FAILED");
  }

  const rawLines: string[] = Array.isArray(data.output?.lines)
    ? data.output.lines.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : (data.output?.text ?? "")
        .split(/\r?\n/)
        .map(line => line.replace(/^[-*•\d.)\s]+/, "").trim())
        .filter(Boolean);

  const palette: readonly GeneratedStickyDraft["color"][] = ["yellow", "blue", "green", "purple"];
  const modelId = data.provenance?.modelId ?? "qwen3.5:4b";

  return rawLines.slice(0, 12).map((text, idx) => ({
    id: `sticky-ai-${idx + 1}`,
    text,
    color: palette[idx % palette.length] ?? "yellow",
    sourceCapability: "vision.analyze",
    modelId,
  }));
}

export async function generateMoodboardImageWithFlux2(input: {
  readonly prompt: string;
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<GeneratedBoardImageDraft> {
  const baseUrl = (input.baseUrl ?? resolveDefaultLocalRuntimeBaseUrl()).replace(/\/$/, "");
  const fetchFn = input.fetchImpl ?? globalThis.fetch;

  const resp = await fetchFn(`${baseUrl}/v1/capabilities/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      capability: "image.generate",
      securityMode: input.securityMode,
      cloudAuthorized: false,
      preferredModelId: "flux-2-klein-4b",
      input: { prompt: input.prompt },
    }),
  });

  if (!resp.ok) {
    throw new Error(`FLUX2_HTTP_${resp.status}`);
  }
  const data = (await resp.json()) as {
    readonly ok?: boolean;
    readonly output?: { readonly imageDataUrl?: string };
    readonly errorCode?: string;
  };
  if (!data.ok || !data.output?.imageDataUrl) {
    throw new Error(data.errorCode ?? "FLUX2_GENERATION_FAILED");
  }

  return {
    id: `img-flux2-${Date.now()}`,
    prompt: input.prompt,
    imageDataUrl: data.output.imageDataUrl,
    modelId: "flux-2-klein-4b",
    securityMode: input.securityMode,
  };
}
