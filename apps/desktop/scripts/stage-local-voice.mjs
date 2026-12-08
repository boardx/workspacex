import { cpSync, statSync } from "node:fs";
import { resolve } from "node:path";

const source = process.env.WORKSPACEX_AIDT_SPEECH_RUNTIME;
if (source) {
  const root = resolve(source);
  for (const path of ["futurelab-kokoro", "model/model.int8.onnx", "model/voices.bin", "licenses/Kokoro-LICENSE"]) {
    if (!statSync(resolve(root, path)).isFile()) throw new Error(`Incomplete AIDT speech runtime: ${path}`);
  }
  cpSync(root, new URL("../speech-output/", import.meta.url), { recursive: true, dereference: true });
}
