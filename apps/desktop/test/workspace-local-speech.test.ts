import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { localSpeechEngine } from "../src/workspace-local-speech";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function installedResources(...files: string[]) {
  const root = mkdtempSync(join(tmpdir(), "wsx-voice-package-"));
  roots.push(root);
  for (const file of files) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "");
  }
  return root;
}

describe("packaged local speech", () => {
  const model = "speech-output/model/model.int8.onnx";
  const worker = "bundle/apps/local-asr-gateway/src/offline-speech.cjs";

  it("uses the separately packaged Node process on Windows x64", () => {
    const resources = installedResources(model, worker, "bin/node.exe", "speech-output/model/espeak-ng-data/phontab");
    expect(localSpeechEngine(resources, "win32", "x64")).toEqual({
      root: join(resources, "speech-output"),
      executable: join(resources, "bin", "node.exe"),
      worker: join(resources, worker),
    });
    expect(localSpeechEngine(resources, "win32", "arm64")).toBeNull();
  });

  it("leaves local voice unavailable when the shipped Windows pronunciation data is missing", () => {
    const resources = installedResources(model, worker, "bin/node.exe");
    expect(localSpeechEngine(resources, "win32", "x64")).toBeNull();
  });

  it("preserves the native Apple Silicon speech engine", () => {
    const resources = installedResources(model, "speech-output/futurelab-kokoro");
    expect(localSpeechEngine(resources, "darwin", "arm64")).toEqual({
      root: join(resources, "speech-output"),
      executable: join(resources, "speech-output", "futurelab-kokoro"),
    });
  });
});
