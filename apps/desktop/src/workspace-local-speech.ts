import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function localSpeechEngine(resources: string): string | null {
  const root = join(resources, "speech-output");
  return process.platform === "darwin" && process.arch === "arm64"
    && existsSync(join(root, "futurelab-kokoro")) && existsSync(join(root, "model", "model.int8.onnx"))
    ? root : null;
}

export function localSpeechText(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 8000) return null;
  const plain = input.replace(/https?:\/\/\S+/gu, "").replace(/[#*`>_~]/gu, "").replace(/\s+/gu, " ").trim();
  return [...plain].slice(0, 280).join("") || null;
}

export async function synthesizeLocalSpeech(root: string, text: string, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), "workspacex-voice-"));
  const output = join(directory, "reply.wav");
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(join(root, "futurelab-kokoro"), [output, "0.96"], {
        cwd: root, signal, timeout: 30_000, stdio: ["pipe", "ignore", "ignore"],
      });
      // Synthesis failure can close the input pipe while the utterance is being written.
      let failure: Error | undefined;
      child.stdin.on("error", error => { failure = error; });
      child.once("error", error => { failure = error; });
      child.once("close", (code) => {
        if (failure) reject(failure);
        else if (code === 0) resolve();
        else reject(new Error("本机语音合成未完成"));
      });
      child.stdin.end(text, "utf8");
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
