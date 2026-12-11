import { cpSync, existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

const source = process.env.WORKSPACEX_AIDT_SPEECH_RUNTIME;
if (source) {
  const root = resolve(source);
  const qwenBin = process.platform === "win32" ? "speech.exe" : "speech";
  const isQwen = existsSync(resolve(root, qwenBin)) && existsSync(resolve(root, "model.gguf"));
  if (!isQwen) {
    const kokoroBin = existsSync(resolve(root, "aidt-kokoro")) ? "aidt-kokoro" : "futurelab-kokoro";
    for (const path of [kokoroBin, "model/model.int8.onnx", "model/voices.bin"]) {
      if (!statSync(resolve(root, path)).isFile()) throw new Error(`Incomplete AIDT speech runtime: ${path}`);
    }
  }
  cpSync(root, new URL("../speech-output/", import.meta.url), { recursive: true, dereference: true });
}
