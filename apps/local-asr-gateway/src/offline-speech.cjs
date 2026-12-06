const { resolve } = require("node:path");
const { OfflineTts, writeWave } = require("sherpa-onnx-node");

async function main() {
  const [modelDir, output] = process.argv.slice(2);
  if (!modelDir || !output) throw new Error("Usage: offline-speech.cjs <model-dir> <output.wav>");
  const outputPath = resolve(output);
  process.chdir(modelDir);

  process.stdin.setEncoding("utf8");
  let text = "";
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 560) throw new Error("Voice reply is too long");
  }
  text = text.trim();
  if (!text || [...text].length > 280) throw new Error("Invalid voice reply");

  // This runs under the packaged standalone Node so a slow answer can be
  // canceled without blocking or replacing the ASR gateway.
  const tts = await OfflineTts.createAsync({
    model: {
      kokoro: {
        model: "model.int8.onnx",
        voices: "voices.bin",
        tokens: "tokens.txt",
        dataDir: "espeak-ng-data",
        lexicon: "lexicon-us-en.txt,lexicon-zh.txt",
      },
      numThreads: 2,
      provider: "cpu",
    },
    ruleFsts: "number-zh.fst,date-zh.fst",
    maxNumSentences: 1,
  });
  if (tts.numSpeakers !== 103) throw new Error("Unexpected Kokoro model version");
  const audio = await tts.generateAsync({
    text,
    generationConfig: { sid: 3, speed: 0.96 },
    enableExternalBuffer: false,
  });
  if (audio.sampleRate !== 24000 || audio.samples.length === 0) throw new Error("No speech samples were generated");
  writeWave(outputPath, audio);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Offline speech failed");
  process.exitCode = 1;
});
