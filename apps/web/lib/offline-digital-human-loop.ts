/**
 * RT2-601 & RT2-602: 数字人（Digital Human）离线语音/文本模拟访谈闭环与强制 `simulated: true` 溯源。
 *
 * 串联本地能力：
 * 1. `audio.transcribe` (`qwen3-asr:0.6b`) — 可选，支持直接文本或本地语音转写；
 * 2. `/v1/knowledge/search` — 本地 SQLite/LanceDB RAG 检索背景记忆；
 * 3. `text.generate` (`qwen3.5:4b`) — 生成数字受访者回答；
 * 4. `audio.synthesize` (`qwen3-tts:0.6b`) — 可选，本地语音播报；
 * 5. `/v1/knowledge/ingest` — 强制写入 `simulated: true` 溯源标记，杜绝冒充真实田野研究。
 */
import type { localAiRuntime } from "@repo/contracts";
import { resolveDefaultLocalRuntimeBaseUrl } from "./chat-capability-router";

export interface SimulatedInterviewTurnResult {
  readonly turnId: string;
  readonly personaName: string;
  readonly questionText: string;
  readonly answerText: string;
  readonly audioDataUrl: string | null;
  readonly provenance: {
    readonly simulated: true;
    readonly modelId: string;
    readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
    readonly persistedToLocalKnowledge: boolean;
  };
}

export async function runOfflineDigitalHumanTurn(input: {
  readonly sessionId: string;
  readonly personaName: string;
  readonly personaPrompt: string;
  readonly questionText?: string;
  readonly questionAudioRef?: string;
  readonly synthesizeVoice?: boolean;
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<SimulatedInterviewTurnResult> {
  const baseUrl = (input.baseUrl ?? resolveDefaultLocalRuntimeBaseUrl()).replace(/\/$/, "");
  const fetchFn = input.fetchImpl ?? globalThis.fetch;

  let questionText = (input.questionText ?? "").trim();
  if (!questionText && input.questionAudioRef) {
    const asrResp = await fetchFn(`${baseUrl}/v1/capabilities/invoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        capability: "audio.transcribe",
        securityMode: input.securityMode,
        cloudAuthorized: false,
        preferredModelId: "qwen3-asr:0.6b",
        input: { audioRef: input.questionAudioRef },
      }),
    });
    if (asrResp.ok) {
      const asrData = (await asrResp.json()) as { readonly output?: { readonly text?: string } };
      questionText = (asrData.output?.text ?? "").trim();
    }
  }
  if (!questionText) {
    throw new Error("DIGITAL_HUMAN_QUESTION_EMPTY");
  }

  // Generate answer via local Qwen3.5 4B
  const llmResp = await fetchFn(`${baseUrl}/v1/capabilities/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      capability: "text.generate",
      securityMode: input.securityMode,
      cloudAuthorized: false,
      preferredModelId: "qwen3.5:4b",
      input: {
        systemPrompt: input.personaPrompt,
        prompt: questionText,
      },
    }),
  });
  if (!llmResp.ok) {
    throw new Error(`DIGITAL_HUMAN_LLM_HTTP_${llmResp.status}`);
  }
  const llmData = (await llmResp.json()) as {
    readonly ok?: boolean;
    readonly output?: { readonly text?: string };
    readonly provenance?: { readonly modelId?: string };
    readonly errorCode?: string;
  };
  if (!llmData.ok || !llmData.output?.text) {
    throw new Error(llmData.errorCode ?? "DIGITAL_HUMAN_LLM_FAILED");
  }

  const answerText = llmData.output.text;
  const modelId = llmData.provenance?.modelId ?? "qwen3.5:4b";

  // Optional local TTS synthesis
  let audioDataUrl: string | null = null;
  if (input.synthesizeVoice) {
    const ttsResp = await fetchFn(`${baseUrl}/v1/capabilities/invoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        capability: "audio.synthesize",
        securityMode: input.securityMode,
        cloudAuthorized: false,
        preferredModelId: "qwen3-tts:0.6b",
        input: { text: answerText },
      }),
    });
    if (ttsResp.ok) {
      const ttsData = (await ttsResp.json()) as { readonly output?: { readonly audioDataUrl?: string } };
      audioDataUrl = ttsData.output?.audioDataUrl ?? null;
    }
  }

  const turnId = `sim-turn-${Date.now()}`;
  // Mandatory provenance persistence with simulated: true
  const ingestResp = await fetchFn(`${baseUrl}/v1/knowledge/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: turnId,
      sourceId: input.sessionId,
      modality: "simulated-interview",
      content: `Q: ${questionText}\nA (${input.personaName}): ${answerText}`,
      modelId,
      modelVersion: "q4",
      simulated: true,
    }),
  });

  return {
    turnId,
    personaName: input.personaName,
    questionText,
    answerText,
    audioDataUrl,
    provenance: {
      simulated: true,
      modelId,
      securityMode: input.securityMode,
      persistedToLocalKnowledge: ingestResp.ok,
    },
  };
}
