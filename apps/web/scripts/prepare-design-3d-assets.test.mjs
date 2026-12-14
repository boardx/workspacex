import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { prepareDesign3DAssets } from "./prepare-design-3d-assets.mjs";

const fixtureFiles = [
  "forma-3d/LICENSE",
  "forma-3d/lib/edge.mjs",
  "forma-3d/wasm/forma.wasm",
  "three/LICENSE",
  "three/examples/jsm/libs/draco/gltf/draco_decoder.wasm",
  "three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js",
];

function createFixture(t) {
  const webRoot = mkdtempSync(join(tmpdir(), "wsx-design-3d-assets-"));
  t.after(() => {
    setTreeMode(webRoot, 0o755, 0o644);
    rmSync(webRoot, { recursive: true, force: true });
  });
  for (const relative of fixtureFiles) {
    const source = join(webRoot, "node_modules", relative);
    mkdirSync(dirname(source), { recursive: true });
    writeFileSync(source, relative);
  }
  return webRoot;
}

function setTreeMode(rootPath, dirMode, fileMode) {
  if ((dirMode & 0o200) !== 0) {
    chmodSync(rootPath, dirMode);
  }
  const entries = readdirSync(rootPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(rootPath, entry.name);
    if (entry.isDirectory()) {
      setTreeMode(fullPath, dirMode, fileMode);
    } else {
      chmodSync(fullPath, fileMode);
    }
  }
  if ((dirMode & 0o200) === 0) {
    chmodSync(rootPath, dirMode);
  }
}

test("prepares missing and changed assets without rewriting matching bundled assets", (t) => {
  const webRoot = createFixture(t);

  const relative = "forma/wasm/forma.wasm";
  const target = join(webRoot, "public/design-3d/vendor", relative);
  prepareDesign3DAssets(webRoot);
  assert.equal(readFileSync(target, "utf8"), "forma-3d/wasm/forma.wasm");

  const previousTime = 1_600_000_000;
  utimesSync(target, previousTime, previousTime);
  prepareDesign3DAssets(webRoot);
  assert.equal(statSync(target).mtimeMs, previousTime * 1000);

  // Same-length change exercises byte comparison after size match.
  const sameLengthUpdate = "X".repeat("forma-3d/wasm/forma.wasm".length);
  writeFileSync(join(webRoot, "node_modules/forma-3d/wasm/forma.wasm"), sameLengthUpdate);
  prepareDesign3DAssets(webRoot);
  assert.equal(readFileSync(target, "utf8"), sameLengthUpdate);

  // Different-length change exercises size mismatch fast-path.
  writeFileSync(join(webRoot, "node_modules/forma-3d/wasm/forma.wasm"), "updated model data");
  prepareDesign3DAssets(webRoot);
  assert.equal(readFileSync(target, "utf8"), "updated model data");
});

test("skips writing identical bundled assets inside a read-only target directory", (t) => {
  const webRoot = createFixture(t);
  prepareDesign3DAssets(webRoot);

  const vendorRoot = join(webRoot, "public/design-3d/vendor");
  setTreeMode(vendorRoot, 0o555, 0o444);

  // Identical bundled assets must succeed without attempting writes on read-only paths.
  assert.doesNotThrow(() => prepareDesign3DAssets(webRoot));

  // Verify the fixture actually enforces read-only permissions for non-root users.
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    writeFileSync(join(webRoot, "node_modules/forma-3d/wasm/forma.wasm"), "changed payload");
    assert.throws(() => prepareDesign3DAssets(webRoot), { code: /EACCES|EROFS|EPERM/ });
  }
});
