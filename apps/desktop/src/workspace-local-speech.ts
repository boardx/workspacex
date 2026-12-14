import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface LocalSpeechEngineInfo {
  root: string;
  label: string;
}

export function localSpeechEngineInfo(resources: string): LocalSpeechEngineInfo | null {
  const root = join(resources, "speech-output");
  const qwenBin = process.platform === "win32" ? "speech.exe" : "speech";
  // Primary (AIDT-aligned): Qwen3-TTS Q5_K (`speech` + `model.gguf`, Apache 2.0)
  if (existsSync(join(root, qwenBin)) && existsSync(join(root, "model.gguf"))) {
    return { root, label: "Qwen3-TTS" };
  }
  // Fallback: Kokoro ONNX (`futurelab-kokoro` or `aidt-kokoro` + `model/model.int8.onnx`)
  const kokoroBin = existsSync(join(root, "aidt-kokoro")) ? "aidt-kokoro" : "futurelab-kokoro";
  return process.platform === "darwin" && process.arch === "arm64"
    && existsSync(join(root, kokoroBin)) && existsSync(join(root, "model", "model.int8.onnx"))
    ? { root, label: "Kokoro" } : null;
}

export function localSpeechEngine(resources: string): string | null {
  return localSpeechEngineInfo(resources)?.root ?? null;
}

export function localSpeechText(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 8000) return null;
  const plain = input.replace(/https?:\/\/\S+/gu, "").replace(/[#*`>_~]/gu, "").replace(/\s+/gu, " ").trim();
  if (!plain) return null;
  const chars = [...plain];
  if (chars.length <= 600) return plain;
  const slice = chars.slice(0, 600).join("");
  const lastBoundary = Math.max(slice.lastIndexOf("。"), slice.lastIndexOf("！"), slice.lastIndexOf("？"), slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  return (lastBoundary >= 120 ? slice.slice(0, lastBoundary + 1) : slice).trim() || null;
}

function isPredominantlyEnglish(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length;
  return latin > han * 2;
}

export async function synthesizeLocalSpeech(root: string, text: string, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), "workspacex-voice-"));
  const output = join(directory, "reply.wav");
  try {
    const qwenBin = join(root, process.platform === "win32" ? "speech.exe" : "speech");
    const qwenModel = join(root, "model.gguf");
    const useQwen = existsSync(qwenBin) && existsSync(qwenModel);

    await new Promise<void>((resolve, reject) => {
      let child;
      if (useQwen) {
        const language = isPredominantlyEnglish(text) ? "en" : "zh";
        child = spawn(
          qwenBin,
          ["tts", qwenModel, "--voice", "Vivian", "--language", language, "--seed", "42", "-o", output, "--", text],
          { cwd: root, signal, timeout: 30_000, stdio: ["ignore", "ignore", "pipe"] },
        );
      } else {
        const kokoroBin = existsSync(join(root, "aidt-kokoro")) ? "aidt-kokoro" : "futurelab-kokoro";
        child = spawn(join(root, kokoroBin), [output, "0.96"], {
          cwd: root, signal, timeout: 30_000, stdio: ["pipe", "ignore", "pipe"],
        });
      }
      // Capture bounded stderr (last 2 KiB) for diagnostics when local TTS fails.
      let stderrTail = "";
      child.stderr?.on("data", (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2048);
      });
      // Synthesis failure can close the input pipe while the utterance is being written.
      let failure: Error | undefined;
      child.stdin?.on("error", error => { failure = error; });
      child.once("error", error => { failure = error; });
      child.once("close", (code) => {
        if (failure) reject(failure);
        else if (code === 0) resolve();
        else reject(new Error(stderrTail.trim() ? `本机语音合成未完成：${stderrTail.trim()}` : "本机语音合成未完成"));
      });
      if (!useQwen) child.stdin?.end(text, "utf8");
    });
    signal.throwIfAborted();
    const wav = await readFile(output);
    if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") {
      throw new Error("本机语音引擎未返回有效 WAV");
    }
    return Uint8Array.from(wav).buffer;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
