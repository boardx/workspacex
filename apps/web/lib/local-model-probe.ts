import { isCloudWebRuntime } from "./model-routing-policy";
import type { MessageKey } from "./i18n/messages";

export const LOCAL_TRIAL_HEADERS = { "x-workspacex-local-trial": "1" };

interface LocalResponse {
  ok?: boolean;
  errorMessage?: string;
  error?: string;
  capability?: string;
  provenance?: {
    actualTarget?: string;
    modelId?: string;
    executionMode?: string;
    simulated?: boolean;
    fallbackTriggered?: boolean;
    cloudAuthorized?: boolean;
  };
  output?: { text?: string; embedding?: number[] };
  imageUrl?: string;
  target?: string;
  model?: string;
  fallbackUsed?: boolean;
  audioBase64?: string;
  trial?: boolean;
  trialPreview?: boolean;
  engine?: string;
}

/** A successful transport or an installed model is not evidence that the selected model ran. */
export function localModelProbe(modelId: string, signal: AbortSignal, t: (key: MessageKey) => string, trial: boolean) {
  const wrongSource = t("shell.modelTrial.wrongSource");
  const noResult = t("shell.modelTrial.noResult");
  const failed = t("shell.modelTrial.failed");

  async function post(path: string, body: object): Promise<LocalResponse> {
    if (isCloudWebRuntime()) throw new Error(t("shell.modelTrial.offline"));
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(trial && LOCAL_TRIAL_HEADERS) },
      body: JSON.stringify(body),
      redirect: "error",
      signal,
    });
    const data = await response.json() as LocalResponse;
    signal.throwIfAborted();
    if (!response.ok || data.ok !== true) throw new Error(data.errorMessage || data.error || failed);
    return data;
  }

  async function invoke(capability: string, input: object) {
    const { output, provenance, capability: actual } = await post("/v1/capabilities/invoke", {
      capability, input, executionMode: "local-only", preferredModelId: modelId, cloudAuthorized: false,
    });
    if (trial && (actual !== capability || provenance?.actualTarget !== "local" || provenance.modelId !== modelId
      || provenance.executionMode !== "local-only" || provenance.simulated !== false
      || provenance.fallbackTriggered !== false || provenance.cloudAuthorized !== false)) {
      throw new Error(wrongSource);
    }
    if (!output) throw new Error(noResult);
    return output;
  }

  return {
    async text(capability: "text.generate" | "document.ocr", input: object) {
      const { text } = await invoke(capability, input);
      if (typeof text !== "string" || !text.trim()) throw new Error(noResult);
      return text;
    },
    async encode(text: string) {
      const { embedding } = await invoke("embedding.encode", { text });
      if (!Array.isArray(embedding) || !embedding.length || !embedding.every(Number.isFinite)) throw new Error(noResult);
      const norm = Math.sqrt(embedding.reduce((sum, v) => sum + v * v, 0));
      if (!norm || !Number.isFinite(norm)) throw new Error(noResult);
      return embedding.map(v => v / norm);
    },
    async image(prompt: string, fast = false) {
      const result = await post("/_core/models/image/generate", {
        policyPreset: "local-only", prompt, ...(trial && fast && { trialPreview: true }),
      });
      if (!result.imageUrl?.startsWith("/_core/generated-images/")) throw new Error(noResult);
      if (!trial) return result.imageUrl;
      if (fast !== (result.trialPreview === true) || result.target !== "local" || result.model !== modelId || result.fallbackUsed !== false) throw new Error(wrongSource);
      if (!/^\/_core\/generated-images\/[\w-]+\.png$/.test(result.imageUrl)) throw new Error(noResult);
      const image = new Image();
      image.src = result.imageUrl;
      await image.decode().catch(() => { throw new Error(noResult); });
      signal.throwIfAborted();
      return result.imageUrl;
    },
    async speech(text: string, speaker: string) {
      const result = await post("/_core/audio/tts", { text, speaker, trial: trial || undefined });
      if (!result.audioBase64) throw new Error(noResult);
      const url = `data:audio/wav;base64,${result.audioBase64}`;
      if (!trial) return url;
      if (result.trial !== true || result.engine !== modelId) throw new Error(wrongSource);
      const raw = Uint8Array.from(atob(result.audioBase64), char => char.charCodeAt(0));
      const audio = new AudioContext();
      try {
        const decoded = await audio.decodeAudioData(raw.buffer);
        if (!decoded.length) throw new Error(noResult);
      } catch {
        throw new Error(noResult);
      } finally {
        await audio.close();
      }
      signal.throwIfAborted();
      return url;
    },
  };
}
