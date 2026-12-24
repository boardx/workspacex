import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

function runWorker(lines: string[], language = "zh", qwen = false) {
  const dir = mkdtempSync(join(tmpdir(), "wsx-dictation-"));
  try {
    const worker = join(dir, "chat-dictation.cjs");
    copyFileSync(new URL("../chat-dictation.cjs", import.meta.url), worker);
    const module = join(dir, "node_modules", "sherpa-onnx-node");
    mkdirSync(module, { recursive: true });
    writeFileSync(join(module, "index.js"), `
      let loads = 0;
      exports.OfflineRecognizer = class {
        constructor({modelConfig}) {
          if (++loads !== 1) throw Error("reloaded");
          if (${qwen}) {
            const q = modelConfig.qwen3Asr;
            if (!q.convFrontend || !q.encoder || !q.decoder || !q.tokenizer || modelConfig.senseVoice) throw Error("invalid Qwen setup");
          } else if (modelConfig.senseVoice.language !== "zh") throw Error("invalid setup");
          this.requests = 0;
        }
        createStream() {
          return { acceptWaveform({samples, sampleRate}) {
            if (sampleRate !== 16000 || !(samples instanceof Float32Array)) throw Error("format");
            if (this.samples) throw Error("stream reused");
            this.samples = samples;
          }};
        }
        decode(stream) {
          if (stream.samples[0] === 0) throw Error("private diagnostic");
          this.requests++;
        }
        getResult(stream) { return {text:"<|zh|> " + this.requests + ":" + stream.samples.join(",")}; }
      };
    `);
    const result = spawnSync(process.execPath, qwen ? [worker, "qwen3-asr", worker, worker, worker, dir] : [worker, worker, worker, language], {
      input: lines.join("\n"), encoding: "utf8", timeout: 10_000,
    });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    return result.stdout.trim().split("\n").map(line => JSON.parse(line) as unknown);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const good = JSON.stringify({ audio: Buffer.from([0, 128, 0, 64]).toString("base64") });

it("prepares the model without decoding audio and reuses it for the first utterance", () => {
  const prepare = '{"prepare":true}';
  expect(runWorker([prepare, prepare, good, prepare, good])).toEqual([
    { text: "" }, { text: "" }, { text: "1:-1,0.5" }, { text: "" }, { text: "2:-1,0.5" },
  ]);
  expect(runWorker([prepare], "invalid")).toEqual([{ error: "ASR_PROVIDER_UNAVAILABLE" }]);
  expect(runWorker(['{"prepare":true,"audio":"AQI="}'])).toEqual([{ error: "INVALID_AUDIO" }]);
});

it("reuses one recognizer with fresh PCM16LE streams and one response per input", () => {
  expect(runWorker([good, '{"audio":"AAA="}', good])).toEqual([
    { text: "1:-1,0.5" }, { error: "ASR_PROVIDER_UNAVAILABLE" }, { text: "2:-1,0.5" },
  ]);
});

it("rejects malformed, unaligned or oversized audio and recovers at the next line", () => {
  const invalid = ["not JSON", "null", '{"audio":""}', '{"audio":"???"}', '{"audio":"AA=="}',
    JSON.stringify({ audio: Buffer.alloc(960002).toString("base64") }), "x".repeat(1_300_000)];
  expect(runWorker([...invalid, good])).toEqual([
    ...invalid.map(() => ({ error: "INVALID_AUDIO" })), { text: "1:-1,0.5" },
  ]);
});

it("has no startup output and reports initialization errors only on request", () => {
  expect(runWorker([good], "invalid")).toEqual([{ error: "ASR_PROVIDER_UNAVAILABLE" }]);
});


it("warms Qwen3-ASR once and reuses it across PCM windows", () => {
  expect(runWorker(['{"prepare":true}', good, good], "auto", true)).toEqual([
    { text: "" }, { text: "1:-1,0.5" }, { text: "2:-1,0.5" },
  ]);
});
