import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync, gzipSync } from "node:zlib";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = join(__dirname, "check-thin-client-bundle.mjs");
const TEMPLATE_PATH = join(__dirname, "isolated-preview.sb.tmpl");

function runGate(args) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: "utf8",
  });
}

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeNested(root, relPath, content = "ok") {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
}

/** Builds a spec-compliant stored or raw-deflated ZIP archive in memory. */
function buildSyntheticZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, data = Buffer.from("x"), deflate = false } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const compBuf = deflate ? deflateRawSync(rawBuf) : rawBuf;
    const method = deflate ? 8 : 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // PK\x03\x04
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(compBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHeader, nameBuf, compBuf);

    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0); // PK\x01\x02
    cdHeader.writeUInt16LE(20, 4);
    cdHeader.writeUInt16LE(20, 6);
    cdHeader.writeUInt16LE(method, 10);
    cdHeader.writeUInt32LE(compBuf.length, 20);
    cdHeader.writeUInt32LE(rawBuf.length, 24);
    cdHeader.writeUInt16LE(nameBuf.length, 28);
    cdHeader.writeUInt32LE(offset, 42);

    cdParts.push(cdHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // PK\x05\x06
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

/** Builds a spec-compliant POSIX USTAR tar archive in memory. */
function buildSyntheticTar(entries) {
  const blocks = [];
  for (const { name, data = Buffer.from(""), typeFlag = "0", linkName = "" } of entries) {
    const payload = typeFlag === "2" ? Buffer.alloc(0) : Buffer.isBuffer(data) ? data : Buffer.from(data);
    const header = Buffer.alloc(512, 0);
    header.write(name.slice(0, 100), 0, "utf8");
    header.write("0000644\0", 100, "ascii");
    header.write("0000000\0", 108, "ascii");
    header.write("0000000\0", 116, "ascii");
    header.write(`${payload.length.toString(8).padStart(11, "0")}\0`, 124, "ascii");
    header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136, "ascii");
    header.fill(0x20, 148, 156); // spaces for checksum calculation
    header[156] = typeFlag.charCodeAt(0);
    if (linkName) {
      header.write(linkName.slice(0, 100), 157, "utf8");
    }
    header.write("ustar\0", 257, "ascii");
    header.write("00", 263, "ascii");

    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i];
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");

    blocks.push(header);
    if (payload.length > 0) {
      blocks.push(payload);
      const rem = payload.length % 512;
      if (rem !== 0) blocks.push(Buffer.alloc(512 - rem, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0)); // EOF two zero blocks
  return Buffer.concat(blocks);
}

function buildSafetensorsBlob() {
  const headerJson = Buffer.from(
    JSON.stringify({
      __metadata__: { format: "pt" },
      "model.weight": { dtype: "F16", shape: [2, 2], data_offsets: [0, 8] },
    }),
    "utf8",
  );
  const lenPrefix = Buffer.alloc(8);
  lenPrefix.writeBigUInt64LE(BigInt(headerJson.length), 0);
  return Buffer.concat([lenPrefix, headerJson, Buffer.alloc(8, 0)]);
}

/** Builds a valid ONNX ModelProto protobuf binary payload. */
function buildOnnxModelProtoBlob() {
  const producer = Buffer.from("pytorch", "utf8");
  // GraphProto: name (field 2 -> 0x12) = "main_graph", node (field 1 -> 0x0a)
  const graphName = Buffer.from("main_graph", "utf8");
  const nodeProto = Buffer.from([0x22, 0x04, 0x52, 0x65, 0x6c, 0x75]); // op_type = "Relu"
  const graphBody = Buffer.concat([
    Buffer.from([0x12, graphName.length]),
    graphName,
    Buffer.from([0x0a, nodeProto.length]),
    nodeProto,
  ]);
  // OperatorSetIdProto: domain="" (0x0a 0x00), version=17 (0x10 0x11)
  const opsetBody = Buffer.from([0x0a, 0x00, 0x10, 0x11]);

  return Buffer.concat([
    Buffer.from([0x08, 0x09]), // ir_version = 9
    Buffer.from([0x12, producer.length]), // producer_name = "pytorch"
    producer,
    Buffer.from([0x3a, graphBody.length]), // graph = GraphProto
    graphBody,
    Buffer.from([0x42, opsetBody.length]), // opset_import
    opsetBody,
  ]);
}

function buildTfliteBlob() {
  const buf = Buffer.alloc(32, 0);
  buf.writeUInt32LE(16, 0); // FlatBuffer root table offset
  buf.write("TFL3", 4, "ascii");
  return buf;
}

function createCleanStagedDir(root) {
  writeNested(root, "web-standalone/server.js", "console.log('ready');");
  writeNested(root, "web-standalone/.gitkeep", "");
  writeNested(root, "web-standalone/v8_context_snapshot.bin", Buffer.alloc(128, 0));
  // Legitimate non-model PGlite SQL extension tar.gz (small, clean SQL + control files)
  const cleanPgliteExt = gzipSync(
    buildSyntheticTar([
      { name: "amcheck.control", data: "comment = 'functions for verifying relation integrity'\n" },
      { name: "amcheck--1.3.sql", data: "CREATE FUNCTION bt_index_check(index regclass) RETURNS void;\n" },
    ]),
  );
  writeNested(
    root,
    "web-standalone/node_modules/@electric-sql/pglite/dist/amcheck.tar.gz",
    cleanPgliteExt,
  );
  writeNested(root, "aidt-studio/index.html", "<html></html>");
  writeNested(root, "aidt-studio/app.js", "export const ok = true;");
  writeNested(root, "aidt-studio/audio/clip-001.m4a", Buffer.alloc(1024, 1));
  writeNested(root, "aidt-engine/aidt-engine", Buffer.alloc(2048, 2));
  writeNested(root, "aidt-pdf/sample.pdf", "%PDF-1.4");
  writeNested(root, ".gitkeep", "");
}

test("passes on a clean thin-client staged directory (including clean PGlite SQL tar.gz)", () => {
  const dir = makeTempDir("thin-client-clean-");
  try {
    createCleanStagedDir(dir);
    const res = runGate(["--dir", dir, "--max-mb", "600"]);
    assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stderr}`);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.violations, []);
    assert.equal(parsed.fileCount, 10);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const ext of [
  ".gguf",
  ".ggml",
  ".onnx",
  ".onnx_data",
  ".safetensors",
  ".bin",
  ".ckpt",
  ".pt",
  ".pth",
  ".tflite",
  ".mlmodel",
  ".mlmodelc",
  ".mlpackage",
]) {
  test(`fails closed when forbidden weight file (${ext}) is present`, () => {
    const dir = makeTempDir("thin-client-ext-");
    try {
      createCleanStagedDir(dir);
      writeNested(dir, `web-standalone/dummy-model${ext}`, Buffer.alloc(64, 0));
      const res = runGate(["--dir", dir]);
      assert.equal(res.status, 1, `Expected exit 1 for ${ext}`);
      const parsed = JSON.parse(res.stderr);
      assert.equal(parsed.ok, false);
      assert.ok(
        parsed.violations.some(
          (v) => v.type === "forbidden_weight_extension" && v.extension === ext,
        ),
        `Expected forbidden_weight_extension for ${ext}, got: ${JSON.stringify(parsed.violations)}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

for (const bundleExt of [".mlmodelc", ".mlpackage"]) {
  test(`fails closed when a macOS CoreML ${bundleExt} directory bundle is present`, () => {
    const dir = makeTempDir("thin-client-coreml-dir-");
    try {
      createCleanStagedDir(dir);
      writeNested(dir, `aidt-engine/whisper${bundleExt}/Data/com.apple.CoreML/model.mil`, "mil");
      const res = runGate(["--dir", dir]);
      assert.equal(res.status, 1);
      const parsed = JSON.parse(res.stderr);
      assert.equal(parsed.ok, false);
      assert.ok(
        parsed.violations.some(
          (v) => v.type === "forbidden_weight_extension" && v.extension === bundleExt,
        ),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

for (const forbiddenDir of [
  "asr-models",
  "speech-output",
  "stt-runtime",
  "sdcpp-runtime",
  "ollama-runtime",
  "kokoro-tts-macos",
  "ollama-models",
  ".ollama",
]) {
  test(`fails closed when forbidden model directory (${forbiddenDir}) is present`, () => {
    const dir = makeTempDir("thin-client-dir-");
    try {
      createCleanStagedDir(dir);
      writeNested(dir, `${forbiddenDir}/placeholder.txt`, "not-allowed");
      const res = runGate(["--dir", dir]);
      assert.equal(res.status, 1, `Expected exit 1 for ${forbiddenDir}`);
      const parsed = JSON.parse(res.stderr);
      assert.equal(parsed.ok, false);
      assert.ok(
        parsed.violations.some(
          (v) => v.type === "forbidden_model_dir" && v.match === forbiddenDir,
        ),
        `Expected forbidden_model_dir for ${forbiddenDir}, got: ${JSON.stringify(parsed.violations)}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("fails closed on extensionless file with GGUF magic bytes", () => {
  const dir = makeTempDir("thin-client-gguf-magic-");
  try {
    createCleanStagedDir(dir);
    writeNested(
      dir,
      "web-standalone/opaque-layer",
      Buffer.from([0x47, 0x47, 0x55, 0x46, 0x03, 0x00, 0x00, 0x00]),
    );
    const res = runGate(["--dir", dir]);
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stderr);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.violations.some((v) => v.type === "forbidden_magic_gguf"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed on extensionless / renamed file with ONNX ModelProto protobuf signature", () => {
  const dir = makeTempDir("thin-client-onnx-magic-");
  try {
    createCleanStagedDir(dir);
    writeNested(dir, "aidt-engine/encoder_blob", buildOnnxModelProtoBlob());
    const res = runGate(["--dir", dir]);
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stderr);
    assert.equal(parsed.ok, false);
    assert.ok(
      parsed.violations.some((v) => v.type === "forbidden_magic_onnx"),
      `Expected forbidden_magic_onnx, got: ${JSON.stringify(parsed.violations)}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed on renamed file with TFLite TFL3 magic bytes and GGJT magic bytes", () => {
  const dir = makeTempDir("thin-client-tflite-ggml-");
  try {
    createCleanStagedDir(dir);
    writeNested(dir, "web-standalone/audio-filter.dat", buildTfliteBlob());
    const tflRes = runGate(["--dir", dir]);
    assert.equal(tflRes.status, 1);
    assert.ok(
      JSON.parse(tflRes.stderr).violations.some((v) => v.type === "forbidden_magic_tflite"),
    );

    rmSync(join(dir, "web-standalone/audio-filter.dat"));
    const ggjt = Buffer.from([0x67, 0x67, 0x6a, 0x74, 0x03, 0x00, 0x00, 0x00]);
    writeNested(dir, "web-standalone/legacy-blob", ggjt);
    const ggmlRes = runGate(["--dir", dir]);
    assert.equal(ggmlRes.status, 1);
    assert.ok(
      JSON.parse(ggmlRes.stderr).violations.some((v) => v.type === "forbidden_magic_ggml"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed on Ollama sha256-<hex> content-addressed layer blob filename even without GGUF header", () => {
  const dir = makeTempDir("thin-client-ollama-blob-");
  try {
    createCleanStagedDir(dir);
    const fakeDigest = "a".repeat(64);
    writeNested(dir, `web-standalone/sha256-${fakeDigest}`, Buffer.alloc(128, 0x11));
    const res = runGate(["--dir", dir]);
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stderr);
    assert.ok(parsed.violations.some((v) => v.type === "forbidden_ollama_or_oci_blob"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const fakeName of ["model.txt", "weights.dat"]) {
  test(`fails closed on renamed file (${fakeName}) with Safetensors JSON header`, () => {
    const dir = makeTempDir("thin-client-st-magic-");
    try {
      createCleanStagedDir(dir);
      writeNested(dir, `web-standalone/${fakeName}`, buildSafetensorsBlob());
      const res = runGate(["--dir", dir]);
      assert.equal(res.status, 1);
      const parsed = JSON.parse(res.stderr);
      assert.equal(parsed.ok, false);
      assert.ok(parsed.violations.some((v) => v.type === "forbidden_magic_safetensors"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

for (const [archiveName, innerEntry, innerData, deflate] of [
  ["payload.dat", "hidden/model.gguf", "dummy", false],
  ["bundle.zip", "nested/voice.onnx", "dummy", false],
  ["checkpoint.dat", "archive/data.pkl", "dummy", false],
  ["disguised.zip", "innocent/extensionless_layer", Buffer.from("GGUF\x03\x00\x00\x00"), true],
  ["onnx-pack.zip", "innocent/blob", buildOnnxModelProtoBlob(), true],
]) {
  test(`fails closed on ZIP archive (${archiveName}) containing hidden ${innerEntry}`, () => {
    const dir = makeTempDir("thin-client-zip-");
    try {
      createCleanStagedDir(dir);
      const zipBuf = buildSyntheticZip([{ name: innerEntry, data: innerData, deflate }]);
      writeNested(dir, `web-standalone/${archiveName}`, zipBuf);
      const res = runGate(["--dir", dir]);
      assert.equal(res.status, 1);
      const parsed = JSON.parse(res.stderr);
      assert.equal(parsed.ok, false);
      assert.ok(
        parsed.violations.some(
          (v) => v.type === "forbidden_archive_model_entry" && v.entry === innerEntry,
        ),
        `Expected forbidden_archive_model_entry for ${innerEntry}, got: ${JSON.stringify(parsed.violations)}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("fails closed on .tar and .tar.gz archives containing weight files, extensionless GGUF magic, or escaping symlinks", () => {
  const dir = makeTempDir("thin-client-tar-inspect-");
  try {
    createCleanStagedDir(dir);

    // 1. Plain .tar with extensionless GGUF magic inside
    const badTar = buildSyntheticTar([
      { name: "assets/readme.txt", data: "hello" },
      { name: "assets/opaque_blob", data: Buffer.from([0x47, 0x47, 0x55, 0x46, 0x03, 0, 0, 0]) },
    ]);
    writeNested(dir, "web-standalone/pack.tar", badTar);
    const r1 = runGate(["--dir", dir]);
    assert.equal(r1.status, 1);
    assert.ok(
      JSON.parse(r1.stderr).violations.some(
        (v) => v.type === "forbidden_archive_model_entry" && v.match === "magic:gguf",
      ),
    );
    rmSync(join(dir, "web-standalone/pack.tar"));

    // 2. .tar.gz containing hidden .tflite weight
    const badTgz = gzipSync(
      buildSyntheticTar([{ name: "sub/detector.tflite", data: Buffer.alloc(32, 1) }]),
    );
    writeNested(dir, "web-standalone/innocent.tgz", badTgz);
    const r2 = runGate(["--dir", dir]);
    assert.equal(r2.status, 1);
    assert.ok(
      JSON.parse(r2.stderr).violations.some(
        (v) => v.type === "forbidden_archive_model_entry" && v.match === "ext:.tflite",
      ),
    );
    rmSync(join(dir, "web-standalone/innocent.tgz"));

    // 3. .tar.gz containing an escaping symlink entry
    const symTgz = gzipSync(
      buildSyntheticTar([{ name: "sub/link", typeFlag: "2", linkName: "../../../.ollama/models" }]),
    );
    writeNested(dir, "web-standalone/escape.tar.gz", symTgz);
    const r3 = runGate(["--dir", dir]);
    assert.equal(r3.status, 1);
    assert.ok(
      JSON.parse(r3.stderr).violations.some((v) => v.type === "forbidden_archive_escaping_link"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const [archiveFile, magicBytes] of [
  ["models.tar.gz", [0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00]],
  ["weights.tgz", [0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00]],
  ["pack.7z", [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]],
  ["layer.zst", [0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00]],
  ["archive.tar.bz2", [0x42, 0x5a, 0x68, 0x39, 0x31, 0x41]],
  ["extensionless_zstd_blob", [0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x00]],
]) {
  test(`fails closed on suspicious, corrupt, or heavy archive (${archiveFile})`, () => {
    const dir = makeTempDir("thin-client-arch-");
    try {
      createCleanStagedDir(dir);
      writeNested(dir, `web-standalone/${archiveFile}`, Buffer.from(magicBytes));
      const res = runGate(["--dir", dir]);
      assert.equal(res.status, 1);
      const parsed = JSON.parse(res.stderr);
      assert.equal(parsed.ok, false);
      assert.ok(parsed.violations.length > 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("fails closed when a clean archive exceeds --max-archive-mb budget", () => {
  const dir = makeTempDir("thin-client-oversized-arch-");
  try {
    createCleanStagedDir(dir);
    // Uncompressible pseudo-random bytes inside zip > 1 MB
    const pseudoRandom = Buffer.alloc(1.3 * 1024 * 1024);
    for (let i = 0; i < pseudoRandom.length; i += 1) pseudoRandom[i] = (i * 73 + 19) & 0xff;
    writeNested(
      dir,
      "web-standalone/assets-pack.zip",
      buildSyntheticZip([{ name: "chunk.raw", data: pseudoRandom }]),
    );
    const res = runGate(["--dir", dir, "--max-archive-mb", "1"]);
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stderr).violations.some((v) => v.type === "oversized_archive"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed on raw Python pickle model blob", () => {
  const dir = makeTempDir("thin-client-pickle-");
  try {
    createCleanStagedDir(dir);
    const picklePayload = Buffer.concat([
      Buffer.from([0x80, 0x04, 0x95]),
      Buffer.from("torch._utils._rebuild_tensor_v2", "ascii"),
    ]);
    writeNested(dir, "web-standalone/opaque-weights", picklePayload);
    const res = runGate(["--dir", dir]);
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stderr);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.violations.some((v) => v.type === "forbidden_magic_pickle"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed on oversized extensionless blob and fake .dll without native executable magic", () => {
  const dir = makeTempDir("thin-client-blob-");
  try {
    createCleanStagedDir(dir);
    // Allowlisted runtime binary `aidt-engine` of 1.5 MB passes when --max-single-blob-mb 1
    writeNested(dir, "aidt-engine/aidt-engine", Buffer.alloc(1.5 * 1024 * 1024, 0x41));
    // Genuine Mach-O shared library (.dylib) of 1.5 MB passes
    const machOBuf = Buffer.alloc(1.5 * 1024 * 1024, 0);
    machOBuf.writeUInt32BE(0xcffaedfe, 0);
    writeNested(dir, "aidt-engine/libhelper.dylib", machOBuf);

    const okRes = runGate(["--dir", dir, "--max-mb", "600", "--max-single-blob-mb", "1"]);
    assert.equal(okRes.status, 0, `Allowlisted/native binary should pass: ${okRes.stderr}`);

    // Disguised raw float weights renamed to `fake-weights.dll` (no PE MZ header) MUST fail closed!
    writeNested(dir, "web-standalone/fake-weights.dll", Buffer.alloc(1.5 * 1024 * 1024, 0x42));
    const fakeDllRes = runGate(["--dir", dir, "--max-mb", "600", "--max-single-blob-mb", "1"]);
    assert.equal(fakeDllRes.status, 1);
    assert.ok(
      JSON.parse(fakeDllRes.stderr).violations.some((v) => v.type === "oversized_opaque_blob"),
    );

    rmSync(join(dir, "web-standalone/fake-weights.dll"));
    // Unallowlisted extensionless opaque blob of 1.5 MB fails closed
    writeNested(dir, "web-standalone/opaque-blob", Buffer.alloc(1.5 * 1024 * 1024, 0x42));
    const badRes = runGate(["--dir", dir, "--max-mb", "600", "--max-single-blob-mb", "1"]);
    assert.equal(badRes.status, 1);
    assert.ok(
      JSON.parse(badRes.stderr).violations.some((v) => v.type === "oversized_opaque_blob"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed when total unpacked size exceeds --max-mb", () => {
  const dir = makeTempDir("thin-client-size-");
  try {
    createCleanStagedDir(dir);
    writeNested(dir, "aidt-engine/aidt-engine", Buffer.alloc(1.5 * 1024 * 1024, 0));
    const res = runGate(["--dir", dir, "--max-mb", "1"]);
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stderr);
    assert.equal(parsed.ok, false);
    assert.ok(
      parsed.violations.some((v) => v.type === "max_size_exceeded" && v.maxMb === 1),
      `Expected max_size_exceeded, got: ${JSON.stringify(parsed.violations)}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed on external symlink, dangling symlink, and directory symlink cycle", () => {
  const dir = makeTempDir("thin-client-symlink-");
  const outside = makeTempDir("thin-client-outside-");
  try {
    createCleanStagedDir(dir);
    const externalModelDir = join(outside, "ollama-models");
    writeNested(externalModelDir, "manifest.json", "{}");
    symlinkSync(externalModelDir, join(dir, "web-standalone/external-link"));

    const extRes = runGate(["--dir", dir]);
    assert.equal(extRes.status, 1, "External symlink MUST fail closed");
    const extParsed = JSON.parse(extRes.stderr);
    assert.ok(extParsed.violations.some((v) => v.type === "external_symlink"));
    assert.ok(extParsed.violations.some((v) => v.type === "forbidden_model_dir"));

    // Replace with a dangling symlink
    rmSync(join(dir, "web-standalone/external-link"));
    symlinkSync(join(dir, "does-not-exist-target"), join(dir, "web-standalone/dangling-link"));

    const dangRes = runGate(["--dir", dir]);
    assert.equal(dangRes.status, 1, "Dangling symlink MUST fail closed");
    assert.ok(
      JSON.parse(dangRes.stderr).violations.some(
        (v) => v.type === "dangling_or_unresolvable_symlink",
      ),
    );

    // Replace with an internal directory symlink cycle
    rmSync(join(dir, "web-standalone/dangling-link"));
    symlinkSync(join(dir, "web-standalone"), join(dir, "web-standalone/loop-self"));
    const loopRes = runGate(["--dir", dir]);
    assert.equal(loopRes.status, 1, "Symlink cycle MUST fail closed");
    assert.ok(JSON.parse(loopRes.stderr).violations.some((v) => v.type === "symlink_cycle"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("Windows NSIS bundles Chinese and English for OS-selected install and uninstall dialogs", () => {
  const config = JSON.parse(readFileSync(join(__dirname, "../src-tauri/tauri.conf.json"), "utf8"));
  const { languages, displayLanguageSelector } = config.bundle.windows.nsis;
  assert.equal(displayLanguageSelector, false);
  assert.equal(languages?.[0], "English", "Fallback for other system languages");
  assert.ok(languages.includes("SimpChinese"));
  assert.ok(languages.includes("TradChinese"));
});

test("inspects --tauri-conf bundle.resources and bundle.externalBin (clean passes, escaping/broken/model targets fail closed)", () => {
  const base = makeTempDir("thin-client-tauri-conf-");
  const outside = makeTempDir("thin-client-tauri-outside-");
  try {
    const srcTauri = join(base, "src-tauri");
    writeNested(srcTauri, "resources/web-standalone/server.js", "console.log('ok');");
    writeNested(srcTauri, "resources/aidt-studio/index.html", "<html></html>");
    writeNested(srcTauri, "binaries/helper-aarch64-apple-darwin", Buffer.from([0xcf, 0xfa, 0xed, 0xfe]));

    // 1. Clean tauri.conf.json with valid resources + externalBin -> PASS
    const cleanConf = writeNested(
      srcTauri,
      "tauri.conf.json",
      JSON.stringify({
        version: "0.3.28",
        identifier: "com.workspacex.local",
        bundle: {
          resources: {
            "resources/web-standalone": "web-standalone",
            "resources/aidt-studio": "aidt-studio",
          },
          externalBin: ["binaries/helper"],
        },
      }),
    );
    const okRes = runGate(["--tauri-conf", cleanConf]);
    assert.equal(okRes.status, 0, `Clean tauri.conf.json should pass: ${okRes.stderr}`);
    assert.equal(JSON.parse(okRes.stdout).ok, true);

    // 2. bundle.resources symlink escaping to external model directory -> FAIL CLOSED
    const extModels = join(outside, "ollama-models");
    writeNested(extModels, "qwen.txt", "x");
    symlinkSync(extModels, join(srcTauri, "resources/linked-models"));
    const escapeConf = writeNested(
      srcTauri,
      "tauri-escape.conf.json",
      JSON.stringify({
        version: "0.3.28",
        bundle: {
          resources: {
            "resources/linked-models": "linked-models",
          },
        },
      }),
    );
    const escRes = runGate(["--tauri-conf", escapeConf]);
    assert.equal(escRes.status, 1);
    const escViolations = JSON.parse(escRes.stderr).violations;
    assert.ok(escViolations.some((v) => v.type === "tauri_resource_external_symlink"));

    // 3. bundle.externalBin missing or containing disguised GGUF magic -> FAIL CLOSED
    writeNested(
      srcTauri,
      "binaries/sneaky-aarch64-apple-darwin",
      Buffer.from([0x47, 0x47, 0x55, 0x46, 0x03, 0, 0, 0]),
    );
    const badBinConf = writeNested(
      srcTauri,
      "tauri-badbin.conf.json",
      JSON.stringify({
        version: "0.3.28",
        bundle: {
          externalBin: ["binaries/sneaky", "binaries/missing-sidecar"],
        },
      }),
    );
    const binRes = runGate(["--tauri-conf", badBinConf]);
    assert.equal(binRes.status, 1);
    const binViolations = JSON.parse(binRes.stderr).violations;
    assert.ok(binViolations.some((v) => v.type === "forbidden_magic_gguf"));
    assert.ok(binViolations.some((v) => v.type === "tauri_external_bin_missing"));
  } finally {
    rmSync(base, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("verifies --artifact installer size budget and SHA-256 digest", () => {
  const dir = makeTempDir("thin-client-artifact-");
  try {
    const payload = Buffer.alloc(512 * 1024, 0x5a);
    const dmgPath = writeNested(dir, "WorkspaceX_0.3.28_aarch64.dmg", payload);
    const expectedSha = createHash("sha256").update(payload).digest("hex");

    // 1. Clean artifact within budget & matching SHA-256 -> PASS
    const passRes = runGate([
      "--artifact",
      dmgPath,
      "--expected-sha256",
      expectedSha,
      "--max-artifact-mb",
      "2",
    ]);
    assert.equal(passRes.status, 0, `Artifact check should pass: ${passRes.stderr}`);
    const passJson = JSON.parse(passRes.stdout);
    assert.equal(passJson.ok, true);
    assert.equal(passJson.sha256, expectedSha);

    // 2. Artifact exceeding --max-artifact-mb -> FAIL CLOSED
    const overRes = runGate(["--artifact", dmgPath, "--max-artifact-mb", "0.25"]);
    assert.equal(overRes.status, 1);
    assert.ok(
      JSON.parse(overRes.stderr).violations.some((v) => v.type === "artifact_max_size_exceeded"),
    );

    // 3. Artifact SHA-256 mismatch -> FAIL CLOSED
    const shaRes = runGate(["--artifact", dmgPath, "--expected-sha256", "f".repeat(64)]);
    assert.equal(shaRes.status, 1);
    assert.ok(
      JSON.parse(shaRes.stderr).violations.some((v) => v.type === "artifact_sha256_mismatch"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifies synthetic --manifest: clean passes, hidden weights, oversized on-disk artifact, or SHA-256 mismatch fails closed", () => {
  const dir = makeTempDir("thin-client-manifest-");
  try {
    const artifactPayload = Buffer.alloc(1.5 * 1024 * 1024, 0x33);
    const artifactPath = writeNested(dir, "WorkspaceX-synthetic.dmg", artifactPayload);
    const actualSha256 = createHash("sha256").update(artifactPayload).digest("hex");

    // 1. Clean manifest with matching SHA-256 & artifactSize -> PASS
    const cleanManifest = writeNested(
      dir,
      "clean-manifest.json",
      JSON.stringify({
        artifactPath: "WorkspaceX-synthetic.dmg",
        artifactSize: artifactPayload.length,
        sha256: actualSha256,
        entries: [
          { path: "web-standalone/server.js", size: 1024 },
          { path: "aidt-engine/aidt-engine", size: 2048 },
        ],
      }),
    );
    const passRes = runGate(["--manifest", cleanManifest]);
    assert.equal(passRes.status, 0, `Clean manifest should pass: ${passRes.stderr}`);
    const passParsed = JSON.parse(passRes.stdout);
    assert.equal(passParsed.ok, true);
    assert.equal(passParsed.verifiedArtifactSha256, actualSha256);

    // 2. Manifest claiming tiny entries while on-disk DMG exceeds --max-artifact-mb 1 -> FAIL CLOSED
    const bloatedArtifactRes = runGate(["--manifest", cleanManifest, "--max-artifact-mb", "1"]);
    assert.equal(bloatedArtifactRes.status, 1);
    assert.ok(
      JSON.parse(bloatedArtifactRes.stderr).violations.some(
        (v) => v.type === "manifest_artifact_max_size_exceeded",
      ),
    );

    // 3. Manifest containing hidden .gguf entry -> FAIL CLOSED
    const ggufManifest = writeNested(
      dir,
      "gguf-manifest.json",
      JSON.stringify({
        artifactPath,
        sha256: actualSha256,
        entries: [
          { path: "web-standalone/server.js", size: 1024 },
          { path: "resources/hidden-llm.gguf", size: 4096 },
        ],
      }),
    );
    const ggufRes = runGate(["--manifest", ggufManifest]);
    assert.equal(ggufRes.status, 1);
    assert.ok(
      JSON.parse(ggufRes.stderr).violations.some(
        (v) => v.type === "forbidden_weight_extension" && v.extension === ".gguf",
      ),
    );

    // 4. Manifest with mismatched SHA-256 -> FAIL CLOSED
    const badShaManifest = writeNested(
      dir,
      "bad-sha-manifest.json",
      JSON.stringify({
        artifactPath,
        sha256: "0".repeat(64),
        entries: [{ path: "web-standalone/server.js", size: 1024 }],
      }),
    );
    const shaRes = runGate(["--manifest", badShaManifest]);
    assert.equal(shaRes.status, 1);
    assert.ok(
      JSON.parse(shaRes.stderr).violations.some((v) => v.type === "manifest_sha256_mismatch"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails closed when target directory does not exist (exit 1)", () => {
  const base = makeTempDir("thin-client-missing-");
  const missing = join(base, "does-not-exist");
  try {
    const res = runGate(["--dir", missing]);
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stderr);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.violations.some((v) => v.type === "missing_target_dir"));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

for (const badArgs of [
  ["--unknown-flag"],
  ["-z"],
  ["unexpected-positional"],
  ["--max-mb", "0"],
  ["--max-single-blob-mb", "not-a-number"],
  ["--expected-sha256", "not-64-hex"],
]) {
  test(`fails closed with exit code 2 on invalid/unknown CLI flags (${badArgs.join(" ")})`, () => {
    const res = runGate(badArgs);
    assert.equal(
      res.status,
      2,
      `Expected exit code 2 for ${JSON.stringify(badArgs)}, got ${res.status}: ${res.stderr}`,
    );
    const parsed = JSON.parse(res.stderr);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.exitCode, 2);
  });
}

test("assemble-isolated-macos-preview binds version 0.3.28 and renders isolated-preview.sb.tmpl with canonical realpaths", async () => {
  const mod = await import("./assemble-isolated-macos-preview.mjs");
  assert.equal(mod.PREVIEW_VERSION, "0.3.28");
  if (process.platform === "win32") {
    // Darwin Seatbelt (.sb.tmpl) forbids Windows backslash drive paths by design.
    return;
  }

  const rawTmp = makeTempDir("wsx-preview-sbpl-test-");
  try {
    const symlinkHomeParent = join(rawTmp, "fake-home-real");
    mkdirSync(symlinkHomeParent, { recursive: true });
    const symlinkHomeAlias = join(rawTmp, "fake-home-link");
    symlinkSync(symlinkHomeParent, symlinkHomeAlias);

    const outDir = join(rawTmp, "out");
    const renderedInfo = mod.renderIsolatedPreviewSeatbeltProfile({
      templatePath: TEMPLATE_PATH,
      realUserHome: symlinkHomeAlias,
      outDir,
      coreGatewayPort: 43110,
      aidtEnginePort: 43111,
      webStandalonePort: 43112,
    });

    const expectedCanonicalHome = realpathSync(symlinkHomeParent);
    assert.equal(renderedInfo.canonicalRealUserHome, expectedCanonicalHome);
    assert.equal(renderedInfo.canonicalOutDir, realpathSync(outDir));

    const sbContent = readFileSync(renderedInfo.renderedProfilePath, "utf8");
    assert.ok(!/__[A-Z0-9_]+__/.test(sbContent), "All SBPL placeholders must be substituted");
    assert.ok(sbContent.includes("(deny default)"));
    assert.ok(sbContent.includes(`(deny file-read* (subpath "${expectedCanonicalHome}"))`));
    assert.ok(sbContent.includes(`(deny file-write* (subpath "${expectedCanonicalHome}"))`));
    assert.ok(sbContent.includes(`(local ip "localhost:43110")`));
    assert.ok(sbContent.includes(`(local ip "localhost:43111")`));
    assert.ok(sbContent.includes(`(local ip "localhost:43112")`));

    // Denied host service ports (11434, 3200, 3100) must be rejected fail-closed
    assert.throws(() =>
      mod.renderIsolatedPreviewSeatbeltProfile({
        templatePath: TEMPLATE_PATH,
        realUserHome: symlinkHomeAlias,
        outDir,
        coreGatewayPort: 11434,
        aidtEnginePort: 43111,
        webStandalonePort: 43112,
      }),
    );
  } finally {
    rmSync(rawTmp, { recursive: true, force: true });
  }
});

test("stage-web-standalone hoistPnpmVirtualStore hoists transitive .pnpm deps (styled-jsx, @swc/helpers) and version overrides without .pnpm paths", async () => {
  const { hoistPnpmVirtualStore } = await import("./stage-web-standalone.mjs");
  const rawTmp = makeTempDir("wsx-pnpm-hoist-test-");
  try {
    const standaloneDir = join(rawTmp, "standalone");
    const destDir = join(rawTmp, "dest");
    const nextVenv = join(standaloneDir, "node_modules", ".pnpm", "next@14.2.35", "node_modules");
    const styledVenv = join(standaloneDir, "node_modules", ".pnpm", "styled-jsx@5.1.1", "node_modules");
    const swcVenv = join(standaloneDir, "node_modules", ".pnpm", "@swc+helpers@0.5.5", "node_modules");
    const semverV1 = join(standaloneDir, "node_modules", ".pnpm", "semver@6.3.1", "node_modules", "semver");
    const semverV2 = join(standaloneDir, "node_modules", ".pnpm", "semver@7.6.0", "node_modules", "semver");
    const legacyPkgVenv = join(standaloneDir, "node_modules", ".pnpm", "legacy-pkg@1.0.0", "node_modules");

    mkdirSync(join(nextVenv, "next"), { recursive: true });
    writeFileSync(
      join(nextVenv, "next", "index.cjs"),
      "module.exports = { styled: require('styled-jsx'), semver: require('semver') };\n",
    );
    mkdirSync(join(styledVenv, "styled-jsx"), { recursive: true });
    writeFileSync(join(styledVenv, "styled-jsx", "package.json"), '{"name":"styled-jsx","version":"5.1.1","main":"index.cjs"}\n');
    writeFileSync(join(styledVenv, "styled-jsx", "index.cjs"), "module.exports = 'styled-jsx-ok';\n");
    mkdirSync(join(swcVenv, "@swc", "helpers"), { recursive: true });
    writeFileSync(join(swcVenv, "@swc", "helpers", "index.cjs"), "module.exports = 'swc-ok';\n");
    mkdirSync(semverV1, { recursive: true });
    writeFileSync(join(semverV1, "index.cjs"), "module.exports = '6.3.1';\n");
    writeFileSync(join(semverV1, "package.json"), '{"name":"semver","main":"index.cjs"}\n');
    mkdirSync(semverV2, { recursive: true });
    writeFileSync(join(semverV2, "index.cjs"), "module.exports = '7.6.0';\n");
    writeFileSync(join(semverV2, "package.json"), '{"name":"semver","main":"index.cjs"}\n');
    mkdirSync(join(legacyPkgVenv, "legacy-pkg"), { recursive: true });
    writeFileSync(join(legacyPkgVenv, "legacy-pkg", "index.cjs"), "module.exports = require('semver');\n");

    if (process.platform !== "win32") {
      symlinkSync(join(styledVenv, "styled-jsx"), join(nextVenv, "styled-jsx"));
      symlinkSync(semverV2, join(nextVenv, "semver"));
      symlinkSync(semverV1, join(legacyPkgVenv, "semver"));
    }

    const res = hoistPnpmVirtualStore(standaloneDir, destDir);
    assert.ok(res.hoistedCount >= 5);
    assert.equal(existsSync(join(destDir, "node_modules", ".pnpm")), false);
    assert.equal(existsSync(join(destDir, "node_modules", "styled-jsx", "package.json")), true);
    assert.equal(existsSync(join(destDir, "node_modules", "@swc", "helpers", "index.cjs")), true);
    if (process.platform !== "win32") {
      assert.equal(res.nestedOverrideCount, 1);
      const { createRequire } = await import("node:module");
      const reqFromDest = createRequire(join(destDir, "package.json"));
      assert.deepEqual(reqFromDest("./node_modules/next/index.cjs"), {
        styled: "styled-jsx-ok",
        semver: "7.6.0",
      });
      assert.equal(reqFromDest("./node_modules/legacy-pkg/index.cjs"), "6.3.1");
    }
  } finally {
    rmSync(rawTmp, { recursive: true, force: true });
  }
});

test("allows SHA-256 pinned meeting-background/selfie_landscape.tflite while rejecting tampered or relocated .tflite files", async () => {
  const { ALLOWLISTED_BROWSER_WASM_ASSETS, DEFAULT_WEB_PUBLIC } = await import("./check-thin-client-bundle.mjs");
  const pinned = ALLOWLISTED_BROWSER_WASM_ASSETS[0];
  assert.equal(pinned.pathSuffix, "meeting-background/selfie_landscape.tflite");

  const realAssetPath = join(DEFAULT_WEB_PUBLIC, "meeting-background", "selfie_landscape.tflite");
  if (!existsSync(realAssetPath)) return;
  const realBytes = readFileSync(realAssetPath);
  const actualSha = createHash("sha256").update(realBytes).digest("hex");
  assert.equal(realBytes.length, pinned.sizeBytes);
  assert.equal(actualSha, pinned.sha256);

  const dir = makeTempDir("thin-client-meeting-bg-");
  try {
    createCleanStagedDir(dir);
    writeNested(dir, "web-standalone/apps/web/public/meeting-background/selfie_landscape.tflite", realBytes);
    const okRes = runGate(["--dir", dir]);
    assert.equal(okRes.status, 0, `Expected pinned selfie_landscape.tflite to pass, got: ${okRes.stderr}`);
    assert.deepEqual(JSON.parse(okRes.stdout).violations, []);

    // Relocating the exact same bytes to another path MUST fail closed
    const relocatedDir = makeTempDir("thin-client-meeting-bg-relocated-");
    try {
      createCleanStagedDir(relocatedDir);
      writeNested(relocatedDir, "web-standalone/apps/web/public/other/selfie_landscape.tflite", realBytes);
      const badPathRes = runGate(["--dir", relocatedDir]);
      assert.equal(badPathRes.status, 1);
      const badPathViolations = JSON.parse(badPathRes.stderr).violations;
      assert.ok(badPathViolations.some((v) => v.type === "forbidden_weight_extension"));
      assert.ok(badPathViolations.some((v) => v.type === "forbidden_magic_tflite"));
    } finally {
      rmSync(relocatedDir, { recursive: true, force: true });
    }

    // Flipping 1 byte at the exact allowlisted path (preserving size & TFL3 magic) MUST fail closed
    const tampered = Buffer.from(realBytes);
    tampered[tampered.length - 1] ^= 0xff;
    writeNested(dir, "web-standalone/apps/web/public/meeting-background/selfie_landscape.tflite", tampered);
    const tamperedRes = runGate(["--dir", dir]);
    assert.equal(tamperedRes.status, 1);
    const tamperedViolations = JSON.parse(tamperedRes.stderr).violations;
    assert.ok(tamperedViolations.some((v) => v.type === "forbidden_weight_extension"));
    assert.ok(tamperedViolations.some((v) => v.type === "forbidden_magic_tflite"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
