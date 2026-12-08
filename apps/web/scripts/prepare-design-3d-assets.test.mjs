import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { prepareDesign3DAssets } from "./prepare-design-3d-assets.mjs";

test("prepares missing and changed assets without rewriting matching bundled assets", (t) => {
  const webRoot = mkdtempSync(join(tmpdir(), "wsx-design-3d-assets-"));
  t.after(() => rmSync(webRoot, { recursive: true, force: true }));
  for (const relative of [
    "forma-3d/LICENSE",
    "forma-3d/lib/edge.mjs",
    "forma-3d/wasm/forma.wasm",
    "three/LICENSE",
    "three/examples/jsm/libs/draco/gltf/draco_decoder.wasm",
    "three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js",
  ]) {
    const source = join(webRoot, "node_modules", relative);
    mkdirSync(dirname(source), { recursive: true });
    writeFileSync(source, relative);
  }

  const relative = "forma/wasm/forma.wasm";
  const target = join(webRoot, "public/design-3d/vendor", relative);
  prepareDesign3DAssets(webRoot);
  assert.equal(readFileSync(target, "utf8"), "forma-3d/wasm/forma.wasm");

  const previousTime = 1_600_000_000;
  utimesSync(target, previousTime, previousTime);
  prepareDesign3DAssets(webRoot);
  assert.equal(statSync(target).mtimeMs, previousTime * 1000);

  writeFileSync(join(webRoot, "node_modules/forma-3d/wasm/forma.wasm"), "updated model data");
  prepareDesign3DAssets(webRoot);
  assert.equal(readFileSync(target, "utf8"), "updated model data");
});
