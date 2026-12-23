/** Studio sends the same PCM16 WAV as the desktop aidt-engine, as raw base64 or a data URL.
 * Run SenseVoice on the server where the operator mounted AIDT_STT_RUNTIME. Never
 * send interview audio to an external provider or return raw recognizer diagnostics.
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";

const run = promisify(execFile);
const bytesPerSecond = 16_000 * 2;
const chunkBytes = 25 * bytesPerSecond; // Same window as crates/aidt-engine/src/voice.rs.
const limit = 10 * 60 * bytesPerSecond;
const maxBodyBytes = limit * 4 / 3 + 4096;
let inFlight = 0;

async function runtime() {
  const dir = process.env.AIDT_STT_RUNTIME?.trim();
  if (!dir || !isAbsolute(dir)) return null;
  const bin = join(dir, process.platform === "win32" ? "sherpa-onnx-offline.exe" : "sherpa-onnx-offline");
  const model = join(dir, "sensevoice/model.int8.onnx");
  const tokens = join(dir, "sensevoice/tokens.txt");
  try {
    await Promise.all([access(bin, constants.X_OK), access(model, constants.R_OK), access(tokens, constants.R_OK)]);
    return { dir, bin, model, tokens };
  } catch {
    return null;
  }
}

export async function cloudVoiceStatus() {
  const sttReady = (await runtime()) !== null;
  return NextResponse.json({
    ok: true,
    mode: "cloud-web",
    port: 8088,
    model: "workspacex-cloud-voice",
    sttReady,
    duplex: false,
    message: sttReady ? "录音由工作坊服务器上的 SenseVoice 处理。" : "服务器未配置语音识别，请联系管理员或改用粘贴文字。",
  });
}

function pcmFromUpload(audio: unknown): Buffer | null {
  if (typeof audio !== "string") return null;
  const encoded = audio.trim().replace(/^data:audio\/[\w.+-]+;base64,/i, "");
  if (!/^[a-z0-9+/]+={0,2}$/i.test(encoded) || encoded.length % 4) return null;
  const wav = Buffer.from(encoded, "base64");
  if (wav.length < 44 || wav.toString("latin1", 0, 4) !== "RIFF" ||
      wav.readUInt32LE(4) !== wav.length - 8 || wav.toString("latin1", 8, 12) !== "WAVE") return null;

  let validFormat = false;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const tag = wav.toString("latin1", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > wav.length) return null;
    if (tag === "fmt ") {
      validFormat = size >= 16 && wav.readUInt16LE(start) === 1 && wav.readUInt16LE(start + 2) === 1 &&
        wav.readUInt32LE(start + 4) === 16_000 && wav.readUInt16LE(start + 14) === 16;
    } else if (tag === "data") {
      return validFormat && size >= 1600 && size % 2 === 0 ? wav.subarray(start, start + size) : null;
    }
    offset = start + size + size % 2;
  }
  return null;
}

// Prefer a pause in the last five seconds. A fixed 25 s cut can lose a word
// in both adjacent recognitions. Split in the centre of the quietest 100 ms.
function chunkEnd(pcm: Buffer, offset: number) {
  if (pcm.length - offset <= chunkBytes) return pcm.length;
  const windowBytes = bytesPerSecond / 10;
  let minEnergy = Infinity;
  let split = offset + chunkBytes;
  for (let start = split - 5 * bytesPerSecond; start < offset + chunkBytes; start += windowBytes) {
    let energy = 0;
    for (let i = start; i < start + windowBytes; i += 2) energy += pcm.readInt16LE(i) ** 2;
    if (energy < minEnergy) {
      minEnergy = energy;
      split = start + windowBytes / 2;
    }
  }
  return split;
}

// SenseVoice can hallucinate a word from digital silence. Skip fragments
// that never rise above about -60 dBFS, including silence inside long uploads.
function audible(pcm: Buffer) {
  for (let i = 0; i < pcm.length; i += 2) {
    if (Math.abs(pcm.readInt16LE(i)) > 32) return true;
  }
  return false;
}

function wavHeader(size: number) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(size + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(16_000, 24);
  header.writeUInt32LE(bytesPerSecond, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(size, 40);
  return header;
}

async function recognize(
  engine: NonNullable<Awaited<ReturnType<typeof runtime>>>, pcm: Buffer, lang: string, signal: AbortSignal,
) {
  const dir = await mkdtemp(join(tmpdir(), "aidt-stt-"));
  try {
    const files: string[] = [];
    for (let offset = 0; offset < pcm.length;) {
      const end = chunkEnd(pcm, offset);
      const part = pcm.subarray(offset, end);
      offset = end;
      if (!audible(part)) continue;
      const file = join(dir, files.length + ".wav");
      await writeFile(file, Buffer.concat([wavHeader(part.length), part]), { mode: 0o600, signal });
      files.push(file);
    }
    if (!files.length) return "";

    // One CLI invocation loads the model only once. No shell or user-controlled arguments.
    const libs = [engine.dir, join(engine.dir, "lib")].join(":");
    const { stdout } = await run(engine.bin, [
      "--sense-voice-model=" + engine.model, "--tokens=" + engine.tokens,
      "--sense-voice-use-itn=true", "--sense-voice-language=" + lang, "--num-threads=2", ...files,
    ], {
      cwd: engine.dir, env: { NODE_ENV: process.env.NODE_ENV || "production", DYLD_LIBRARY_PATH: libs, LD_LIBRARY_PATH: libs },
      signal, timeout: 120_000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8",
    });
    const lines = stdout.trim().split(/\r?\n/).filter(line => line.trimStart().startsWith("{"));
    if (lines.length !== files.length) throw new Error("Incomplete recognizer output");
    return lines.map(line => {
      const { text } = JSON.parse(line);
      if (typeof text !== "string") throw new Error("Missing speech result");
      return text.replace(/<\|[^|]*\|>/g, "").trim();
    }).filter(part => /[\p{L}\p{N}]/u.test(part)).join(lang === "en" ? " " : "").trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function failure(status: number, code: string, error: string) {
  return NextResponse.json({ ok: false, code, error }, { status });
}

export async function transcribeCloudSpeech(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return failure(403, "STT_CROSS_ORIGIN", "请从工作坊页面提交录音。");
  if (inFlight >= 2) return failure(429, "STT_BUSY", "转写服务繁忙，请稍后重试。");
  const tooLarge = () => failure(413, "STT_TOO_LARGE", "请将录音分成每段 10 分钟以内后分别上传。");
  const invalid = () => failure(400, "STT_INVALID_AUDIO", "录音格式无效，请上传有效音频或转换为 16 kHz 单声道 PCM16 WAV。");
  if (Number(request.headers.get("content-length")) > maxBodyBytes) return tooLarge();
  if (!request.body || !request.headers.get("content-type")?.startsWith("application/json")) return invalid();

  inFlight++;
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBodyBytes) {
        await reader.cancel();
        return tooLarge();
      }
      chunks.push(value);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return invalid();
    }
    const pcm = pcmFromUpload(body?.audioBase64);
    if (!pcm) return invalid();
    if (pcm.length > limit) return tooLarge();
    const engine = await runtime();
    if (!engine) return failure(503, "STT_UNAVAILABLE", "服务器未配置语音识别，请联系管理员或改用粘贴文字。");
    const lang = body.lang === "en" ? "en" : "zh";
    const text = await recognize(engine, pcm, lang, request.signal);
    if (!text) return failure(422, "STT_NO_SPEECH", "未识别到清晰人声，请检查录音后重试。");
    return NextResponse.json({ ok: true, text, mode: "cloud-web" });
  } catch {
    return failure(502, "STT_FAILED", "语音转写未完成，请稍后重试或改用粘贴文字。");
  } finally {
    inFlight--;
  }
}
