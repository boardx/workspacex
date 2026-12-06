import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, cpSync, createReadStream, mkdirSync, mkdtempSync, openSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const destination = fileURLToPath(new URL("../speech-output/", import.meta.url));
const modelName = "kokoro-int8-multi-lang-v1_1";
const modelDigest = "259c9c8bc906d6078e4e0570421885dabb68b539c2f970fcbb890a58eeaf3e9c";

async function stagePortableSpeech() {
  const scratch = mkdtempSync(join(tmpdir(), "wsx-kokoro-"));
  try {
    const supplied = process.env.WORKSPACEX_KOKORO_ARCHIVE;
    const archive = supplied ? resolve(supplied) : join(scratch, "model.tar.bz2");
    if (!supplied) {
      execFileSync("curl", [
        "--fail", "--silent", "--show-error", "--location", "--max-time", "300", "--output", archive,
        `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/${modelName}.tar.bz2`,
      ], { stdio: "inherit" });
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    if (hash.digest("hex") !== modelDigest) throw new Error("Kokoro archive has an unexpected SHA-256 digest");
    // Git Bash's tar can interpret a Windows drive letter in -f as a remote host.
    const tar = process.platform === "win32" && process.env.SystemRoot
      ? join(process.env.SystemRoot, "System32", "tar.exe")
      : "tar";
    const archiveInput = openSync(archive, "r");
    try {
      execFileSync(tar, ["-xjf", "-"], { cwd: scratch, stdio: [archiveInput, "inherit", "inherit"] });
    } finally {
      closeSync(archiveInput);
    }
    const model = join(scratch, modelName);
    mkdirSync(destination, { recursive: true });
    const staged = join(destination, "model");
    rmSync(staged, { recursive: true, force: true });
    // Keep the publisher's notices and language data with the model.
    cpSync(model, staged, { recursive: true });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv.includes("--portable")) {
  await stagePortableSpeech();
} else if (process.env.WORKSPACEX_AIDT_SPEECH_RUNTIME) {
  const source = process.env.WORKSPACEX_AIDT_SPEECH_RUNTIME;
  const root = resolve(source);
  for (const path of ["futurelab-kokoro", "model/model.int8.onnx", "model/voices.bin", "licenses/Kokoro-LICENSE"]) {
    if (!statSync(resolve(root, path)).isFile()) throw new Error(`Incomplete AIDT speech runtime: ${path}`);
  }
  cpSync(root, destination, { recursive: true, dereference: true });
}
