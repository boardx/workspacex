import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type LocalSpeechEngine = { root: string; executable: string; worker?: string };

export function localSpeechEngine(
  resources: string,
  platform = process.platform,
  arch = process.arch,
): LocalSpeechEngine | null {
  const root = join(resources, "speech-output");
  const model = join(root, "model", "model.int8.onnx");
  if (!existsSync(model)) return null;

  if (platform === "darwin" && arch === "arm64") {
    const executable = join(root, "futurelab-kokoro");
    if (existsSync(executable)) return { root, executable };
  }

  if (platform !== "win32" || arch !== "x64") return null;
  const executable = join(resources, "bin", "node.exe");
  const worker = join(resources, "bundle", "apps", "local-asr-gateway", "src", "offline-speech.cjs");
  return [executable, worker, join(root, "model", "espeak-ng-data", "phontab")]
    .every((asset) => existsSync(asset))
    ? { root, executable, worker }
    : null;
}

export function localSpeechText(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 8000) return null;
  const plain = input.replace(/https?:\/\/\S+/gu, "").replace(/[#*`>_~]/gu, "").replace(/\s+/gu, " ").trim();
  return [...plain].slice(0, 280).join("") || null;
}

export async function synthesizeLocalSpeech(engine: LocalSpeechEngine, text: string, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), "workspacex-voice-"));
  const output = join(directory, "reply.wav");
  try {
    await new Promise<void>((resolve, reject) => {
      const args = engine.worker ? [engine.worker, join(engine.root, "model"), output] : [output, "0.96"];
      const child = spawn(engine.executable, args, {
        cwd: engine.root, signal, timeout: 30_000, windowsHide: true, stdio: ["pipe", "ignore", "ignore"],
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
