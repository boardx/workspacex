import { encodePcm16Wav16k, isGuestLocalSession, transcribeLocalAudioWav } from "./guest-chat-store";
import { SILENCE_LEVEL_THRESHOLD } from "./use-composer-voice-session";

type Language = "zh" | "en" | "auto";

/** Apply the same local-only guard to the device menu and to capture startup. */
export function requiresLocalDictation(sessionToken: string): boolean {
  return isGuestLocalSession(sessionToken) || process.env.NEXT_PUBLIC_EDITION === "local" ||
    (typeof document !== "undefined" && document.documentElement.dataset.edition === "local");
}

/** Only Core can authorize cloud audio for the signed-in desktop account. */
export async function desktopDictationRoute(sessionToken: string, signal: AbortSignal): Promise<"local" | "cloud" | "unavailable"> {
  if (!sessionToken.trim() || isGuestLocalSession(sessionToken)) return "local";
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = window.setTimeout(cancel, 5_000);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const response = await fetch("/_core/voice/route", {
      method: "GET", headers: { Authorization: `Bearer ${sessionToken}` },
      cache: "no-store", redirect: "error", signal: controller.signal,
    });
    if (!response.ok) return "local";
    const { transport } = await response.json() as { transport?: unknown };
    if (controller.signal.aborted) return "local";
    return transport === "cloud" || transport === "unavailable" ? transport : "local";
  } catch {
    return "local";
  } finally {
    signal.removeEventListener("abort", cancel);
    window.clearTimeout(timer);
  }
}

// Cold model loading can take longer than the user's entire first sentence.
// Prepare only after the user requests dictation and before opening the mic.
export async function prepareLocalDictation(language: Language, signal: AbortSignal) {
  const form = new FormData();
  form.append("local_dictation", "prepare");
  form.append("language", language);
  try {
    const response = await fetch("/_core/audio/transcribe", {
      method: "POST", body: form, signal,
    });
    const result = await response.json() as { ok?: boolean; code?: string };
    if (response.ok && result.ok) return "ready";
    return result.code === "SENSEVOICE_NOT_INSTALLED" ? "missing" : "failed";
  } catch {
    return "failed";
  }
}

type Listener = {
  level: (value: number) => void;
  transcript: (text: string, final: boolean) => void;
  failure: (missingModel: boolean) => void;
};

// Each preview is a new hypothesis for the same utterance. Only completed
// utterances are queued. Skip intermediate previews when the recognizer is busy.
export function localDictation(
  sampleRate: number,
  language: Language,
  listener: Listener,
) {
  let frames: Float32Array[] = [];
  let length = 0;
  let active = false;
  let voiced = 0;
  let quiet = 0;
  let lastPreview = 0;
  let utterance = 0;
  let queued = 0;
  let pending = Promise.resolve();
  let aborted = false;
  let request: AbortController | undefined;

  function cancel() {
    aborted = true;
    request?.abort();
    frames = [];
  }

  function dispatch(final: boolean) {
    if (length < sampleRate * 0.25 || aborted) return;
    if (!final && queued > 0) return;
    // A stalled local engine must not retain unbounded audio.
    if (queued >= 4) {
      cancel();
      listener.failure(false);
      return;
    }
    const id = utterance;
    const samples = new Float32Array(length);
    let offset = 0;
    let peak = 0;
    for (const frame of frames) {
      samples.set(frame, offset);
      offset += frame.length;
      for (const value of frame) peak = Math.max(peak, Math.abs(value));
    }
    // Give quiet consonants enough headroom without clipping loud input.
    if (peak > 0 && peak < 0.2) {
      const gain = Math.min(8, 0.2 / peak);
      for (let i = 0; i < samples.length; i++) samples[i] = samples[i]! * gain;
    }
    const wav = encodePcm16Wav16k(samples, sampleRate);
    lastPreview = length;
    queued++;
    pending = pending.then(async () => {
      // Stop or a natural pause may have sealed the same audio before this
      // preview even started. Decode the complete phrase directly in that case.
      if (aborted || (!final && id !== utterance)) {
        queued--;
        return;
      }
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 39_000);
      try {
        const transcribe = () => transcribeLocalAudioWav(wav, { dictationLanguage: language, signal: controller.signal });
        let response = await transcribe();
        if (!response.ok && final && !controller.signal.aborted && response.code !== "SENSEVOICE_NOT_INSTALLED") {
          response = await transcribe();
        }
        if (aborted) return;
        if (!response.ok) {
          const missing = response.code === "SENSEVOICE_NOT_INSTALLED";
          // A fresh preview supersedes a transient failure. Never lose a
          // completed phrase silently, or keep recording with a missing model.
          if (missing || final) {
            cancel();
            listener.failure(missing);
          }
          return;
        }
        const text = response.text.trim();
        const words = /[\p{L}\p{N}]/u.test(text) ? text : "";
        if (final || words) listener.transcript(words, final);
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
        queued--;
      }
    });
  }

  function flush() {
    if (active) dispatch(true);
    utterance++;
    frames = [];
    length = voiced = quiet = lastPreview = 0;
    active = false;
  }

  function push(block: Float32Array) {
    if (aborted || block.length === 0) return;
    let sum = 0;
    for (const value of block) sum += value * value;
    const level = Math.min(1, Math.sqrt(sum / block.length) * 8);
    listener.level(level);
    const audible = level > SILENCE_LEVEL_THRESHOLD;
    voiced = audible ? voiced + block.length : 0;
    // Require sustained energy for soft speech, keeping the attack in pre-roll.
    if (voiced >= sampleRate * 0.06) active = true;
    frames.push(new Float32Array(block));
    length += block.length;
    if (!active) {
      while (frames.length > 1 && length - frames[0]!.length >= sampleRate * 0.18) {
        length -= frames.shift()!.length;
      }
      return;
    }
    quiet = audible ? 0 : quiet + block.length;
    if (quiet >= sampleRate * 0.45 || length >= sampleRate * 10 ||
        (length >= sampleRate * 6 && quiet >= sampleRate * 0.18)) {
      flush();
    } else if (audible && length - lastPreview >= sampleRate * 0.75) {
      dispatch(false);
    }
  }

  return {
    push,
    cancel,
    finish() {
      flush();
      return pending;
    },
  };
}
