// Private stdin/stdout worker for the desktop client. Keep the model warm,
// but give every revisable dictation window its own independent stream.
const { once } = require("node:events");
const { statSync } = require("node:fs");

const SAMPLE_RATE = 16_000;
const MAX_BYTES = 30 * SAMPLE_RATE * 2;
const MAX_LINE = Math.ceil(MAX_BYTES / 3) * 4 + 128;
const INVALID_AUDIO = { error: "INVALID_AUDIO" };
const UNAVAILABLE = { error: "ASR_PROVIDER_UNAVAILABLE" };

function loadRecognizer(...args) {
  try {
    const file = path => statSync(path).isFile();
    let modelConfig;
    if (args[0] === "qwen3-asr") {
      const [, convFrontend, encoder, decoder, tokenizer] = args;
      if (![convFrontend, encoder, decoder].every(file) || !statSync(tokenizer).isDirectory()) return null;
      modelConfig = { qwen3Asr: { convFrontend, encoder, decoder, tokenizer } };
    } else {
      const [model, tokens, language = "auto"] = args;
      if (!["auto", "zh", "en"].includes(language) || !file(model) || !file(tokens)) return null;
      modelConfig = { senseVoice: { model, language, useInverseTextNormalization: 1 }, tokens };
    }
    const { OfflineRecognizer } = require("sherpa-onnx-node");
    return new OfflineRecognizer({
      featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
      modelConfig: { ...modelConfig, numThreads: 2, provider: "cpu", debug: 0 },
      decodingMethod: "greedy_search",
    });
  } catch {
    return null;
  }
}

function transcribe(recognizer, line) {
  let audio;
  try {
    const request = JSON.parse(line);
    if (request.prepare === true) {
      // Recognizer construction is synchronous. Confirm readiness without
      // creating a stream, decoding silence or accepting any audio.
      if (Object.keys(request).length !== 1) return INVALID_AUDIO;
      return recognizer ? { text: "" } : UNAVAILABLE;
    }
    audio = request.audio;
  } catch {
    return INVALID_AUDIO;
  }
  if (typeof audio !== "string" || !audio) return INVALID_AUDIO;
  const pcm = Buffer.from(audio, "base64");
  if (!pcm.length || pcm.length > MAX_BYTES || pcm.length % 2 || pcm.toString("base64") !== audio) {
    return INVALID_AUDIO;
  }
  if (!recognizer) return UNAVAILABLE;
  try {
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    const stream = recognizer.createStream();
    stream.acceptWaveform({ samples, sampleRate: SAMPLE_RATE });
    recognizer.decode(stream);
    const { text } = recognizer.getResult(stream);
    return { text: text.replace(/<\|[^|]*\|>/g, "").trim() };
  } catch {
    // Never echo input, model paths or native exception details over the pipe.
    return UNAVAILABLE;
  }
}

async function run() {
  const recognizer = loadRecognizer(...process.argv.slice(2));
  let line = "";
  let overflow = false;
  async function reply() {
    const result = overflow ? INVALID_AUDIO : transcribe(recognizer, line);
    line = "";
    overflow = false;
    if (!process.stdout.write(JSON.stringify(result) + "\n")) await once(process.stdout, "drain");
  }
  // Discard oversized requests up to their delimiter without accumulating
  // unbounded input or misaligning subsequent request/response pairs.
  for await (const chunk of process.stdin.setEncoding("utf8")) {
    const parts = chunk.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (line.length + parts[i].length > MAX_LINE) overflow = true;
      if (!overflow) line += parts[i];
      if (i < parts.length - 1) await reply();
    }
  }
  if (line || overflow) await reply();
}

run().catch(() => { process.exitCode = 1; });
