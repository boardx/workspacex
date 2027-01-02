#!/usr/bin/env node
/**
 * Thin-client packaging gate for the Tauri 2 desktop bundle (`WorkspaceX` v0.3.22+).
 *
 * Enforces that default desktop installers and staged resources NEVER bundle:
 * - Local AI model weights (`.gguf`, `.ggml`, `.onnx`, `.onnx_data`, `.safetensors`,
 *   `.bin` model weights, `.pt`, `.pth`, `.ckpt`, `.tflite`, `.mlmodel*`, `.mlpackage`)
 * - Extensionless or renamed model blobs detected via magic bytes (`GGUF`, `GGML`/`GGJT`,
 *   `Safetensors` JSON header, PyTorch `PK` zip with `data.pkl`, `ONNX` ModelProto wire
 *   signature, `TFL3` FlatBuffer header, raw Python `pickle` tensor streams) or
 *   Ollama/OCI content-addressed `sha256-*` layer filenames
 * - Suspicious, oversized, corrupt, or weight-bearing archives (`.tar`, `.tar.gz`, `.tgz`,
 *   `.zip`, `.tar.bz2`, `.tbz2`, `.bz2`, `.7z`, `.zst`, `.tar.zst`, `.xz`, `.tar.xz`, `.rar`)
 * - Broken, cycling, or root-escaping symlinks in staged resources or `tauri.conf.json`
 *   `bundle.resources` / `bundle.externalBin` targets
 * - Final DMG/NSIS installer artifacts or manifests exceeding the thin-client size budget
 *   or failing SHA-256 digest verification.
 *
 * Exit codes: 0 = pass, 1 = policy/bundle violation, 2 = unknown/invalid CLI flag.
 */
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  readSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, inflateRawSync } from "node:zlib";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, "..", "..", "..");
export const DEFAULT_TARGET_DIR = join(REPO_ROOT, "apps", "desktop-tauri", "src-tauri", "resources");
export const DEFAULT_TAURI_CONF = join(REPO_ROOT, "apps", "desktop-tauri", "src-tauri", "tauri.conf.json");
export const DEFAULT_AIDT_STUDIO_DIST = join(REPO_ROOT, "apps", "aidt-studio", "dist");
export const DEFAULT_AIDT_STUDIO_PUBLIC = join(REPO_ROOT, "apps", "aidt-studio", "public");
export const DEFAULT_WEB_PUBLIC = join(REPO_ROOT, "apps", "web", "public");

export const DEFAULT_MAX_MB = 600;
export const DEFAULT_MAX_SINGLE_BLOB_MB = 30;
export const DEFAULT_MAX_ARCHIVE_MB = 5;
export const MAX_ALLOWLISTED_RUNTIME_BINARY_MB = 180;

/**
 * Cryptographically pinned in-browser WebAssembly MediaPipe assets served under
 * same-origin CSP (`connect-src 'self'`, see `apps/web/public/meeting-background/README.md`).
 * Any size mismatch, SHA-256 mismatch, or path deviation is rejected fail-closed.
 */
export const ALLOWLISTED_BROWSER_WASM_ASSETS = Object.freeze([
  Object.freeze({
    pathSuffix: "meeting-background/selfie_landscape.tflite",
    sha256: "490e9ea734313e0de10fa0cd9e3c6133e36ea4db2b7a49bde9ef019f72796b8e",
    sizeBytes: 250177,
  }),
]);

export const FORBIDDEN_WEIGHT_EXTENSIONS = Object.freeze([
  ".gguf", ".ggml", ".onnx", ".onnx_data", ".safetensors", ".bin",
  ".ckpt", ".pt", ".pth", ".tflite", ".mlmodel", ".mlmodelc", ".mlpackage",
]);

export const FORBIDDEN_MODEL_DIRS = Object.freeze([
  "asr-models", "speech-output", "stt-runtime", "sdcpp-runtime",
  "ollama-runtime", "kokoro-tts-macos", "ollama-models", ".ollama",
]);

export const UNCONDITIONAL_FORBIDDEN_ARCHIVE_EXTENSIONS = Object.freeze([
  ".tar.bz2", ".tar.xz", ".tar.zst", ".tbz2", ".txz", ".tzst",
  ".7z", ".rar", ".bz2", ".xz", ".zst",
]);

export const INSPECTABLE_ARCHIVE_EXTENSIONS = Object.freeze([".tar.gz", ".tgz", ".tar", ".zip"]);

const ALLOWLISTED_RUNTIME_BIN_DATA_RE =
  /^(icudtl|snapshot_blob|natives_blob|v8_context_snapshot(\.[a-z0-9_-]+)?)\.bin$/i;

const ALLOWLISTED_BINARY_NAMES = new Set([
  "node", "node.exe", "aidt-engine", "aidt-engine.exe", "aidt-pdf", "aidt-pdf.exe",
  "workspacex-desktop-tauri", "workspacex-desktop-tauri.exe",
  "workspacex-supervisor", "workspacex-supervisor.exe",
  "python", "python3", "python.exe",
]);

const ALLOWLISTED_SHARED_LIB_EXTENSIONS = new Set([".dylib", ".so", ".dll", ".exe", ".node"]);
const FORBIDDEN_EXT_SET = new Set(FORBIDDEN_WEIGHT_EXTENSIONS);
const FORBIDDEN_DIR_SET = new Set(FORBIDDEN_MODEL_DIRS);
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const OLLAMA_LAYER_BLOB_NAME_RE = /^sha256[-_:][0-9a-f]{16,64}$/i;
const RAW_SHA256_BLOB_NAME_RE = /^[0-9a-f]{64}$/i;
const SUSPICIOUS_MODEL_ARCHIVE_NAME_RE =
  /(^|[/\\_.-])(models?|weights?|checkpoints?|ckpt|gguf|ggml|onnx|safetensors|pytorch|tflite|mlmodel|whisper|kokoro|sensevoice|ollama|sdcpp|flux|lora|llm|tts|asr|stt)([/\\_.-]|$)/i;
const PICKLE_MODEL_MARKER_RE =
  /(torch|_rebuild_tensor|ordereddict|state_dict|numpy\.core\.multiarray|safetensors|gguf|onnx)/i;

export class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliUsageError";
  }
}

const errText = (err) => (err instanceof Error ? err.message : String(err));
const toMb = (bytes) => Number((bytes / (1024 * 1024)).toFixed(2));

function matchWeightExtension(lowerName) {
  const ext = extname(lowerName);
  if (ext === ".bin") return ALLOWLISTED_RUNTIME_BIN_DATA_RE.test(lowerName) ? null : ".bin";
  if (FORBIDDEN_EXT_SET.has(ext) || ext.startsWith(".mlmodel")) return ext;
  return null;
}

function matchUnconditionalForbiddenArchiveExtension(lowerName) {
  return UNCONDITIONAL_FORBIDDEN_ARCHIVE_EXTENSIONS.find((ext) => lowerName.endsWith(ext)) ?? null;
}

function matchInspectableArchiveExtension(lowerName) {
  return INSPECTABLE_ARCHIVE_EXTENSIONS.find((ext) => lowerName.endsWith(ext)) ?? null;
}

function isOllamaOrOciLayerFilename(relPath, lowerName) {
  if (OLLAMA_LAYER_BLOB_NAME_RE.test(lowerName)) return true;
  if (RAW_SHA256_BLOB_NAME_RE.test(lowerName)) {
    const norm = relPath.replace(/\\/g, "/").toLowerCase();
    return norm.includes("/blobs/") || norm.startsWith("blobs/");
  }
  return false;
}

function hasNativeExecutableMagic(head) {
  if (!head || head.length < 4) return false;
  if (head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46) return true;
  const u32be = head.readUInt32BE(0);
  if (
    u32be === 0xfeedface || u32be === 0xcefaedfe || u32be === 0xfeedfacf ||
    u32be === 0xcffaedfe || u32be === 0xcafebabe || u32be === 0xbebafeca
  ) {
    return true;
  }
  if (head[0] === 0x4d && head[1] === 0x5a) {
    if (head.length >= 64) {
      const peOffset = head.readUInt32LE(60);
      return peOffset >= 64 && peOffset < 16 * 1024 * 1024;
    }
    return true;
  }
  return false;
}

function isAllowlistedBinary(lowerName, fileSize, head) {
  if (fileSize > MAX_ALLOWLISTED_RUNTIME_BINARY_MB * 1024 * 1024) return false;
  if (ALLOWLISTED_BINARY_NAMES.has(lowerName)) return true;
  const ext = extname(lowerName);
  if (ALLOWLISTED_SHARED_LIB_EXTENSIONS.has(ext) || /\.so(\.\d+)*$/i.test(lowerName)) {
    return hasNativeExecutableMagic(head);
  }
  return false;
}

function readSlice(fd, offset, length) {
  if (length <= 0) return Buffer.alloc(0);
  const buf = Buffer.allocUnsafe(length);
  const bytesRead = readSync(fd, buf, 0, length, offset);
  return bytesRead === length ? buf : buf.subarray(0, bytesRead);
}

function readProtobufVarint(buf, offset) {
  let result = 0n;
  let shift = 0n;
  for (let i = 0; i < 10; i += 1) {
    if (offset + i >= buf.length) return null;
    const byte = buf[offset + i];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: result, nextOffset: offset + i + 1 };
    shift += 7n;
  }
  return null;
}

const VALID_ONNX_MODEL_FIELDS = new Map([
  [1, 0], [2, 2], [3, 2], [4, 2], [5, 0], [6, 2], [7, 2], [8, 2], [14, 2], [20, 2], [25, 2],
]);
const VALID_ONNX_GRAPH_SUBTAGS = new Set([0x0a, 0x12, 0x2a, 0x32, 0x5a, 0x62, 0x6a, 0x72, 0x7a]);

/** Detects ONNX `ModelProto` protobuf wire format on extensionless or renamed files. */
function detectOnnxProtobufSignature(sample, totalSize) {
  if (!sample || sample.length < 8 || totalSize < 8) return false;
  const b0 = sample[0];
  if (b0 !== 0x08 && b0 !== 0x12 && b0 !== 0x3a && b0 !== 0x42) return false;

  let cursor = 0;
  let fieldCount = 0;
  let irVersion = null;
  let hasGraph = false;
  let hasOpsetOrProducer = false;

  while (cursor < sample.length && fieldCount < 32) {
    const tagInfo = readProtobufVarint(sample, cursor);
    if (!tagInfo || tagInfo.value <= 0n || tagInfo.value > 2048n) return false;
    const tagNum = Number(tagInfo.value);
    const fieldNum = tagNum >> 3;
    const wireType = tagNum & 0x07;
    if (VALID_ONNX_MODEL_FIELDS.get(fieldNum) !== wireType) return false;
    cursor = tagInfo.nextOffset;
    fieldCount += 1;

    if (wireType === 0) {
      const valInfo = readProtobufVarint(sample, cursor);
      if (!valInfo) return false;
      cursor = valInfo.nextOffset;
      if (fieldNum === 1) {
        if (valInfo.value < 1n || valInfo.value > 30n) return false;
        irVersion = Number(valInfo.value);
      }
    } else if (wireType === 2) {
      const lenInfo = readProtobufVarint(sample, cursor);
      if (!lenInfo) return false;
      const len = Number(lenInfo.value);
      if (!Number.isSafeInteger(len) || len < 0 || lenInfo.nextOffset + len > totalSize) return false;
      const payloadStart = lenInfo.nextOffset;

      if (fieldNum === 2 || fieldNum === 3 || fieldNum === 4) {
        if (len > 256 || payloadStart + len > sample.length) return false;
        const str = sample.subarray(payloadStart, payloadStart + len).toString("utf8");
        if (!/^[\x20-\x7e]*$/.test(str)) return false;
        if (fieldNum === 2 && len > 0) hasOpsetOrProducer = true;
      } else if (fieldNum === 8) {
        if (len === 0 || len > 512) return false;
        if (payloadStart < sample.length && sample[payloadStart] !== 0x0a && sample[payloadStart] !== 0x10) {
          return false;
        }
        hasOpsetOrProducer = true;
      } else if (fieldNum === 7) {
        if (len < 2) return false;
        if (payloadStart < sample.length && !VALID_ONNX_GRAPH_SUBTAGS.has(sample[payloadStart])) {
          return false;
        }
        hasGraph = true;
      }

      if (payloadStart + len > sample.length) {
        return irVersion !== null && hasGraph && (hasOpsetOrProducer || fieldCount >= 2);
      }
      cursor = payloadStart + len;
    } else {
      return false;
    }
  }

  return cursor === sample.length && irVersion !== null && hasGraph && (hasOpsetOrProducer || fieldCount >= 3);
}

/** Inspects a buffer prefix for GGUF, GGML/GGJT, TFL3, Safetensors, ONNX, and Pickle headers. */
function detectMagicModelFormat(sample, totalSize) {
  if (!sample || sample.length < 4 || totalSize < 4) return null;

  if (sample[0] === 0x47 && sample[1] === 0x47 && sample[2] === 0x55 && sample[3] === 0x46) {
    return { type: "forbidden_magic_gguf", format: "gguf" };
  }

  if (sample.length >= 8) {
    const tag4 = sample.subarray(0, 4).toString("ascii");
    if (tag4 === "ggmf" || tag4 === "ggjt" || tag4 === "fmgg" || tag4 === "tjgg") {
      const ver = tag4.startsWith("gg") ? sample.readUInt32BE(4) : sample.readUInt32LE(4);
      const verLe = sample.readUInt32LE(4);
      if ((ver >= 1 && ver <= 10) || (verLe >= 1 && verLe <= 10)) {
        return { type: "forbidden_magic_ggml", format: tag4 };
      }
    } else if (tag4 === "ggml" || tag4 === "lmgg") {
      const nVocab = sample.readUInt32LE(4);
      if (nVocab > 0 && nVocab <= 1_000_000) return { type: "forbidden_magic_ggml", format: tag4 };
    }
  }

  if (sample.length >= 8 && sample.subarray(4, 8).toString("ascii") === "TFL3") {
    const rootOffset = sample.readUInt32LE(0);
    if (rootOffset >= 4 && rootOffset <= totalSize) {
      return { type: "forbidden_magic_tflite", format: "tflite" };
    }
  }

  if (sample.length >= 10) {
    const headerLen = sample.readBigUInt64LE(0);
    if (headerLen >= 2n && headerLen <= 64n * 1024n * 1024n && 8n + headerLen <= BigInt(totalSize)) {
      const avail = Math.min(sample.length - 8, Number(headerLen < 65536n ? headerLen : 65536n));
      if (avail >= 2) {
        const text = sample.subarray(8, 8 + avail).toString("utf8").trimStart();
        if (text.startsWith("{") && (text.includes('"dtype"') || text.includes('"__metadata__"'))) {
          return { type: "forbidden_magic_safetensors", format: "safetensors" };
        }
      }
    }
  }

  if (detectOnnxProtobufSignature(sample, totalSize)) {
    return { type: "forbidden_magic_onnx", format: "onnx" };
  }

  if (sample[0] === 0x80 && sample[1] >= 0x02 && sample[1] <= 0x05) {
    if (PICKLE_MODEL_MARKER_RE.test(sample.toString("latin1"))) {
      return { type: "forbidden_magic_pickle", format: `pickle_v${sample[1]}` };
    }
  }

  return null;
}

function listZipEntries(fd, fileSize) {
  const entries = [];
  const maxTail = Math.min(fileSize, 65557);
  const tail = readSlice(fd, fileSize - maxTail, maxTail);

  let eocdPos = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      eocdPos = i;
      break;
    }
  }

  if (eocdPos >= 0 && eocdPos + 22 <= tail.length) {
    const totalRecords = tail.readUInt16LE(eocdPos + 10);
    const cdSize = tail.readUInt32LE(eocdPos + 12);
    const cdOffset = tail.readUInt32LE(eocdPos + 16);
    if (totalRecords === 0 && cdSize === 0) return { ok: true, entries: [] };
    if (cdSize > 0 && cdOffset + cdSize <= fileSize && cdSize <= 16 * 1024 * 1024) {
      const cd = readSlice(fd, cdOffset, cdSize);
      let cursor = 0;
      while (cursor + 46 <= cd.length && entries.length < 4096) {
        if (cd[cursor] !== 0x50 || cd[cursor + 1] !== 0x4b || cd[cursor + 2] !== 0x01 || cd[cursor + 3] !== 0x02) {
          break;
        }
        const method = cd.readUInt16LE(cursor + 10);
        const compSize = cd.readUInt32LE(cursor + 20);
        const uncompSize = cd.readUInt32LE(cursor + 24);
        const nameLen = cd.readUInt16LE(cursor + 28);
        const extraLen = cd.readUInt16LE(cursor + 30);
        const commentLen = cd.readUInt16LE(cursor + 32);
        const localHeaderOffset = cd.readUInt32LE(cursor + 42);
        const nameStart = cursor + 46;
        const nameEnd = nameStart + nameLen;
        if (nameEnd > cd.length) break;
        entries.push({
          name: cd.subarray(nameStart, nameEnd).toString("utf8"),
          method, compSize, uncompSize, localHeaderOffset,
        });
        cursor = nameEnd + extraLen + commentLen;
      }
      if (entries.length > 0) return { ok: true, entries };
    }
  }

  const head = readSlice(fd, 0, Math.min(fileSize, 1024 * 1024));
  let offset = 0;
  while (offset + 30 <= head.length && entries.length < 512) {
    if (head[offset] === 0x50 && head[offset + 1] === 0x4b && head[offset + 2] === 0x03 && head[offset + 3] === 0x04) {
      const method = head.readUInt16LE(offset + 8);
      const compSize = head.readUInt32LE(offset + 18);
      const uncompSize = head.readUInt32LE(offset + 22);
      const nameLen = head.readUInt16LE(offset + 26);
      const extraLen = head.readUInt16LE(offset + 28);
      const nameStart = offset + 30;
      const nameEnd = nameStart + nameLen;
      if (nameEnd > head.length) break;
      entries.push({
        name: head.subarray(nameStart, nameEnd).toString("utf8"),
        method, compSize, uncompSize, localHeaderOffset: offset,
      });
      const step = 30 + nameLen + extraLen + compSize;
      offset += step > 0 ? step : 4;
    } else {
      offset += 1;
    }
  }
  return { ok: entries.length > 0, entries };
}

function readZipEntryPrefix(fd, fileSize, entry, maxPrefixBytes = 65536) {
  if (entry.uncompSize <= 0 || entry.localHeaderOffset + 30 > fileSize) return null;
  const lh = readSlice(fd, entry.localHeaderOffset, 30);
  if (lh.length < 30 || lh[0] !== 0x50 || lh[1] !== 0x4b || lh[2] !== 0x03 || lh[3] !== 0x04) return null;
  const dataOffset = entry.localHeaderOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
  if (dataOffset >= fileSize) return null;
  if (entry.method === 0) {
    const toRead = Math.min(entry.compSize || entry.uncompSize, maxPrefixBytes, fileSize - dataOffset);
    return readSlice(fd, dataOffset, toRead);
  }
  if (entry.method === 8 && entry.compSize > 0 && entry.compSize <= 8 * 1024 * 1024) {
    try {
      return inflateRawSync(
        readSlice(fd, dataOffset, Math.min(entry.compSize, fileSize - dataOffset)),
        { maxOutputLength: maxPrefixBytes },
      );
    } catch {
      return null;
    }
  }
  return null;
}

function checkArchiveEntryPath(entryPath) {
  const normalized = entryPath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  if (normalized.startsWith("/") || segments.includes("..")) return `unsafe_entry_path:${entryPath}`;
  for (const seg of segments) {
    const lowerSeg = seg.toLowerCase();
    if (FORBIDDEN_DIR_SET.has(lowerSeg)) return `dir:${lowerSeg}`;
    const segWeightExt = matchWeightExtension(lowerSeg);
    if (segWeightExt && (segWeightExt.startsWith(".mlmodel") || segWeightExt === ".mlpackage")) {
      return `ext:${segWeightExt}`;
    }
  }
  const base = (segments[segments.length - 1] ?? "").toLowerCase();
  if (!base) return null;
  const weightExt = matchWeightExtension(base);
  if (weightExt) return `ext:${weightExt}`;
  const uncondArch = matchUnconditionalForbiddenArchiveExtension(base);
  if (uncondArch) return `archive:${uncondArch}`;
  if (isOllamaOrOciLayerFilename(normalized, base)) return `ollama_blob:${base}`;
  if (
    base === "data.pkl" || base === "model.bin" || base.includes("weights") ||
    base === "pytorch_model.bin.index.json" || base === "model.safetensors.index.json"
  ) {
    return `marker:${base}`;
  }
  return null;
}

function inspectTarBuffer(tarBuf, relPath, maxSingleBlobBytes, maxArchiveUnpackedBytes) {
  const violations = [];
  if (tarBuf.length === 0) return violations;

  const directMagic = detectMagicModelFormat(tarBuf.subarray(0, Math.min(tarBuf.length, 65536)), tarBuf.length);
  if (directMagic) {
    violations.push({
      type: directMagic.type,
      path: relPath,
      detail: `Compressed stream wraps ${directMagic.format} model payload`,
      sizeBytes: tarBuf.length,
    });
    return violations;
  }

  if (tarBuf.length < 512) {
    violations.push({
      type: "corrupt_or_unallowlisted_archive",
      path: relPath,
      detail: "Archive stream is smaller than a 512-byte TAR header.",
    });
    return violations;
  }

  let offset = 0;
  let totalUnpacked = 0;
  let parsedEntries = 0;
  let pendingPaxPath = null;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) {
      offset += 512;
      continue;
    }

    const chksumRaw = header.subarray(148, 156).toString("ascii").replace(/\0.*$/, "").trim();
    const expectedSum = Number.parseInt(chksumRaw, 8);
    let unsignedSum = 0;
    let signedSum = 0;
    for (let i = 0; i < 512; i += 1) {
      const b = i >= 148 && i < 156 ? 0x20 : header[i];
      unsignedSum += b;
      signedSum += b > 127 ? b - 256 : b;
    }
    if (!Number.isFinite(expectedSum) || (expectedSum !== unsignedSum && expectedSum !== signedSum)) {
      violations.push({ type: "corrupt_or_unallowlisted_archive", path: relPath, detail: "Invalid TAR header checksum." });
      return violations;
    }

    const rawName = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
    const prefix = header.subarray(345, 500).toString("utf8").replace(/\0.*$/, "");
    const sizeOctal = header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
    const entrySize = sizeOctal ? Number.parseInt(sizeOctal, 8) : 0;
    const typeFlag = header[156] === 0 ? "0" : String.fromCharCode(header[156]);
    const linkName = header.subarray(157, 257).toString("utf8").replace(/\0.*$/, "");

    if (!Number.isFinite(entrySize) || entrySize < 0 || offset + 512 + entrySize > tarBuf.length) {
      violations.push({ type: "corrupt_or_unallowlisted_archive", path: relPath, detail: "Invalid or truncated TAR entry." });
      return violations;
    }

    const payloadStart = offset + 512;
    const payloadEnd = payloadStart + entrySize;

    if (typeFlag === "L") {
      pendingPaxPath = tarBuf.subarray(payloadStart, payloadEnd).toString("utf8").replace(/\0.*$/, "");
    } else if (typeFlag === "x") {
      const m = tarBuf.subarray(payloadStart, payloadEnd).toString("utf8").match(/\d+ path=([^\n]+)\n/);
      if (m) pendingPaxPath = m[1];
    } else {
      const entryName = pendingPaxPath || (prefix ? `${prefix}/${rawName}` : rawName);
      pendingPaxPath = null;
      parsedEntries += 1;
      totalUnpacked += entrySize;

      if (totalUnpacked > maxArchiveUnpackedBytes) {
        violations.push({ type: "oversized_archive", path: relPath, unpackedBytes: totalUnpacked, maxArchiveUnpackedBytes });
        return violations;
      }

      const reason = checkArchiveEntryPath(entryName);
      if (reason) violations.push({ type: "forbidden_archive_model_entry", path: relPath, entry: entryName, match: reason });

      if (typeFlag === "2" || typeFlag === "1") {
        if (isAbsolute(linkName) || linkName.replace(/\\/g, "/").split("/").includes("..")) {
          violations.push({ type: "forbidden_archive_escaping_link", path: relPath, entry: entryName, target: linkName });
        }
        const linkReason = checkArchiveEntryPath(linkName);
        if (linkReason) {
          violations.push({ type: "forbidden_archive_model_entry", path: relPath, entry: `${entryName} -> ${linkName}`, match: linkReason });
        }
      }

      if ((typeFlag === "0" || typeFlag === "") && entrySize > 0) {
        const sample = tarBuf.subarray(payloadStart, Math.min(payloadEnd, payloadStart + 65536));
        const innerMagic = detectMagicModelFormat(sample, entrySize);
        if (innerMagic) {
          violations.push({ type: "forbidden_archive_model_entry", path: relPath, entry: entryName, match: `magic:${innerMagic.format}` });
        }
        const lowerBase = basename(entryName.replace(/\\/g, "/")).toLowerCase();
        if (entrySize > maxSingleBlobBytes && !isAllowlistedBinary(lowerBase, entrySize, sample)) {
          violations.push({ type: "oversized_opaque_blob", path: `${relPath}!${entryName}`, sizeBytes: entrySize });
        }
      }
    }

    offset = payloadStart + Math.ceil(entrySize / 512) * 512;
  }

  if (parsedEntries === 0) {
    violations.push({ type: "corrupt_or_unallowlisted_archive", path: relPath, detail: "TAR stream contained zero valid entries." });
  }
  return violations;
}

function inspectFileContent(fullPath, relPath, lowerName, fileSize, { maxSingleBlobBytes, maxArchiveBytes }) {
  const violations = [];
  let head = Buffer.alloc(0);
  const maxArchiveUnpackedBytes = Math.max(maxArchiveBytes * 5, 25 * 1024 * 1024);

  let fd;
  try {
    fd = openSync(fullPath, "r");
  } catch (err) {
    violations.push({ type: "unreadable_file", path: relPath, detail: errText(err) });
    return { violations, head };
  }

  try {
    head = readSlice(fd, 0, Math.min(fileSize, 65536));

    const magicMatch = detectMagicModelFormat(head, fileSize);
    if (magicMatch) {
      violations.push({ type: magicMatch.type, path: relPath, format: magicMatch.format, sizeBytes: fileSize });
      return { violations, head };
    }

    const heavyArchiveMagic =
      (head.length >= 6 && head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf && head[4] === 0x27 && head[5] === 0x1c && "7z") ||
      (head.length >= 6 && head[0] === 0x52 && head[1] === 0x61 && head[2] === 0x72 && head[3] === 0x21 && head[4] === 0x1a && head[5] === 0x07 && "rar") ||
      (head.length >= 6 && head[0] === 0xfd && head[1] === 0x37 && head[2] === 0x7a && head[3] === 0x58 && head[4] === 0x5a && head[5] === 0x00 && "xz") ||
      (head.length >= 4 && head[0] === 0x28 && head[1] === 0xb5 && head[2] === 0x2f && head[3] === 0xfd && "zstd") ||
      (head.length >= 3 && head[0] === 0x42 && head[1] === 0x5a && head[2] === 0x68 && "bzip2");

    if (heavyArchiveMagic) {
      violations.push({ type: "forbidden_magic_archive", path: relPath, format: heavyArchiveMagic, sizeBytes: fileSize });
      return { violations, head };
    }

    const isZipMagic =
      head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b &&
      ((head[2] === 0x03 && head[3] === 0x04) || (head[2] === 0x05 && head[3] === 0x06));

    if (isZipMagic || lowerName.endsWith(".zip")) {
      if (SUSPICIOUS_MODEL_ARCHIVE_NAME_RE.test(lowerName)) {
        violations.push({ type: "forbidden_model_archive", path: relPath, format: "zip", sizeBytes: fileSize });
      }
      if (fileSize > maxArchiveBytes) {
        violations.push({ type: "oversized_archive", path: relPath, format: "zip", sizeBytes: fileSize, maxArchiveBytes });
      }
      if (!isZipMagic) {
        violations.push({ type: "corrupt_or_unallowlisted_archive", path: relPath, format: "zip", detail: "Missing PK zip header." });
        return { violations, head };
      }
      const zipInfo = listZipEntries(fd, fileSize);
      if (!zipInfo.ok) {
        violations.push({ type: "corrupt_or_unallowlisted_archive", path: relPath, format: "zip", detail: "Unparseable ZIP directory." });
        return { violations, head };
      }
      let totalUncomp = 0;
      for (const entry of zipInfo.entries) {
        totalUncomp += entry.uncompSize || 0;
        const reason = checkArchiveEntryPath(entry.name);
        if (reason) violations.push({ type: "forbidden_archive_model_entry", path: relPath, entry: entry.name, match: reason });
        const entryPrefix = readZipEntryPrefix(fd, fileSize, entry);
        if (entryPrefix) {
          const innerMagic = detectMagicModelFormat(entryPrefix, Math.max(entry.uncompSize, entryPrefix.length));
          if (innerMagic) {
            violations.push({ type: "forbidden_archive_model_entry", path: relPath, entry: entry.name, match: `magic:${innerMagic.format}` });
          }
        }
        const lowerBase = basename(entry.name.replace(/\\/g, "/")).toLowerCase();
        if (entry.uncompSize > maxSingleBlobBytes && !ALLOWLISTED_BINARY_NAMES.has(lowerBase)) {
          violations.push({ type: "oversized_opaque_blob", path: `${relPath}!${entry.name}`, sizeBytes: entry.uncompSize });
        }
      }
      if (totalUncomp > maxArchiveUnpackedBytes) {
        violations.push({ type: "oversized_archive", path: relPath, format: "zip", unpackedBytes: totalUncomp, maxArchiveUnpackedBytes });
      }
      return { violations, head };
    }

    const isGzipMagic = head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b;
    const isTarGzExt = lowerName.endsWith(".tar.gz") || lowerName.endsWith(".tgz");
    if (isGzipMagic || isTarGzExt) {
      if (SUSPICIOUS_MODEL_ARCHIVE_NAME_RE.test(lowerName)) {
        violations.push({ type: "forbidden_model_archive", path: relPath, format: "tar.gz", sizeBytes: fileSize });
      }
      if (fileSize > maxArchiveBytes) {
        violations.push({ type: "oversized_archive", path: relPath, format: "tar.gz", sizeBytes: fileSize, maxArchiveBytes });
        return { violations, head };
      }
      if (!isGzipMagic) {
        violations.push({ type: "corrupt_or_unallowlisted_archive", path: relPath, format: "tar.gz", detail: "Missing GZIP header." });
        return { violations, head };
      }
      try {
        const gunzipped = gunzipSync(readSlice(fd, 0, fileSize), { maxOutputLength: maxArchiveUnpackedBytes });
        violations.push(...inspectTarBuffer(gunzipped, relPath, maxSingleBlobBytes, maxArchiveUnpackedBytes));
      } catch (err) {
        violations.push({ type: "corrupt_or_unallowlisted_archive", path: relPath, format: "gzip", detail: errText(err) });
      }
      return { violations, head };
    }

    const isTarMagic = head.length >= 262 && head.subarray(257, 262).toString("ascii") === "ustar";
    if (isTarMagic || lowerName.endsWith(".tar")) {
      if (SUSPICIOUS_MODEL_ARCHIVE_NAME_RE.test(lowerName)) {
        violations.push({ type: "forbidden_model_archive", path: relPath, format: "tar", sizeBytes: fileSize });
      }
      if (fileSize > maxArchiveBytes) {
        violations.push({ type: "oversized_archive", path: relPath, format: "tar", sizeBytes: fileSize, maxArchiveBytes });
        return { violations, head };
      }
      violations.push(...inspectTarBuffer(readSlice(fd, 0, fileSize), relPath, maxSingleBlobBytes, maxArchiveUnpackedBytes));
      return { violations, head };
    }
  } finally {
    closeSync(fd);
  }

  return { violations, head };
}

function inspectPathStringForModelMarkers(rawPath) {
  const normalized = rawPath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  const issues = [];
  for (const seg of segments) {
    const lowerSeg = seg.toLowerCase();
    if (FORBIDDEN_DIR_SET.has(lowerSeg)) issues.push({ type: "forbidden_model_dir", match: lowerSeg });
    const wExt = matchWeightExtension(lowerSeg);
    if (wExt && (wExt.startsWith(".mlmodel") || wExt === ".mlpackage")) {
      issues.push({ type: "forbidden_weight_extension", extension: wExt });
    }
  }
  const base = (segments[segments.length - 1] ?? "").toLowerCase();
  if (base) {
    const wExt = matchWeightExtension(base);
    if (wExt) issues.push({ type: "forbidden_weight_extension", extension: wExt });
    const archExt = matchUnconditionalForbiddenArchiveExtension(base);
    if (archExt) issues.push({ type: "forbidden_archive_extension", extension: archExt });
    if (isOllamaOrOciLayerFilename(normalized, base)) {
      issues.push({ type: "forbidden_ollama_or_oci_blob", match: base });
    }
  }
  return issues;
}

function isStrictOrSameSubpath(canonicalRoot, candidateRealPath) {
  const rel = relative(canonicalRoot, candidateRealPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function streamSha256File(filePath) {
  const hash = createHash("sha256");
  const fd = openSync(filePath, "r");
  try {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while ((bytesRead = readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(chunk.subarray(0, bytesRead));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

function matchAllowlistedBrowserWasmAssetPath(relPath) {
  if (typeof relPath !== "string" || relPath === "") return null;
  const normalized = relPath.replace(/\\/g, "/");
  return (
    ALLOWLISTED_BROWSER_WASM_ASSETS.find(
      (entry) => normalized === entry.pathSuffix || normalized.endsWith(`/${entry.pathSuffix}`),
    ) ?? null
  );
}

function isAllowlistedBrowserWasmAssetOnDisk(fullPath, relPath, fileSize) {
  const entry = matchAllowlistedBrowserWasmAssetPath(relPath);
  if (!entry || fileSize !== entry.sizeBytes) return false;
  try {
    return streamSha256File(fullPath).toLowerCase() === entry.sha256;
  } catch {
    return false;
  }
}

function parsePositiveNumberFlag(flagName, rawVal) {
  if (rawVal === undefined || rawVal === null || String(rawVal).trim() === "") {
    throw new CliUsageError(`Missing value for ${flagName}`);
  }
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num <= 0) {
    throw new CliUsageError(`Invalid ${flagName} value: ${rawVal} (must be a positive number)`);
  }
  return num;
}

function parseStringFlag(flagName, rawVal) {
  if (rawVal === undefined || rawVal === null || String(rawVal).trim() === "" || String(rawVal).startsWith("--")) {
    throw new CliUsageError(`Missing value for ${flagName}`);
  }
  return String(rawVal);
}

export function parseArgs(argv) {
  let dir = DEFAULT_TARGET_DIR;
  let dirExplicit = false;
  let tauriConf = null;
  let tauriConfExplicit = false;
  let maxMb = DEFAULT_MAX_MB;
  let maxArtifactMb = null;
  let maxSingleBlobMb = DEFAULT_MAX_SINGLE_BLOB_MB;
  let maxArchiveMb = DEFAULT_MAX_ARCHIVE_MB;
  let manifest = null;
  const artifacts = [];
  let expectedSha256 = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dir") { dir = parseStringFlag("--dir", argv[++i]); dirExplicit = true; }
    else if (arg.startsWith("--dir=")) { dir = parseStringFlag("--dir", arg.slice(6)); dirExplicit = true; }
    else if (arg === "--tauri-conf") { tauriConf = parseStringFlag("--tauri-conf", argv[++i]); tauriConfExplicit = true; }
    else if (arg.startsWith("--tauri-conf=")) { tauriConf = parseStringFlag("--tauri-conf", arg.slice(13)); tauriConfExplicit = true; }
    else if (arg === "--max-mb") { maxMb = parsePositiveNumberFlag("--max-mb", argv[++i]); }
    else if (arg.startsWith("--max-mb=")) { maxMb = parsePositiveNumberFlag("--max-mb", arg.slice(9)); }
    else if (arg === "--max-artifact-mb") { maxArtifactMb = parsePositiveNumberFlag("--max-artifact-mb", argv[++i]); }
    else if (arg.startsWith("--max-artifact-mb=")) { maxArtifactMb = parsePositiveNumberFlag("--max-artifact-mb", arg.slice(18)); }
    else if (arg === "--max-single-blob-mb") { maxSingleBlobMb = parsePositiveNumberFlag("--max-single-blob-mb", argv[++i]); }
    else if (arg.startsWith("--max-single-blob-mb=")) { maxSingleBlobMb = parsePositiveNumberFlag("--max-single-blob-mb", arg.slice(21)); }
    else if (arg === "--max-archive-mb") { maxArchiveMb = parsePositiveNumberFlag("--max-archive-mb", argv[++i]); }
    else if (arg.startsWith("--max-archive-mb=")) { maxArchiveMb = parsePositiveNumberFlag("--max-archive-mb", arg.slice(17)); }
    else if (arg === "--manifest") { manifest = parseStringFlag("--manifest", argv[++i]); }
    else if (arg.startsWith("--manifest=")) { manifest = parseStringFlag("--manifest", arg.slice(11)); }
    else if (arg === "--artifact") { artifacts.push(parseStringFlag("--artifact", argv[++i])); }
    else if (arg.startsWith("--artifact=")) { artifacts.push(parseStringFlag("--artifact", arg.slice(11))); }
    else if (arg === "--expected-sha256") { expectedSha256 = parseStringFlag("--expected-sha256", argv[++i]); }
    else if (arg.startsWith("--expected-sha256=")) { expectedSha256 = parseStringFlag("--expected-sha256", arg.slice(18)); }
    else if (arg === "--help" || arg === "-h") {
      return {
        help: true, dir, dirExplicit, tauriConf, tauriConfExplicit,
        maxMb, maxArtifactMb: maxArtifactMb ?? maxMb, maxSingleBlobMb, maxArchiveMb,
        manifest, artifacts, expectedSha256,
      };
    } else {
      throw new CliUsageError(`Unknown argument: ${arg}`);
    }
  }

  if (expectedSha256 !== null && !SHA256_HEX_RE.test(expectedSha256)) {
    throw new CliUsageError(`Invalid --expected-sha256 value: '${expectedSha256}' (must be a 64-char hex digest)`);
  }
  if (expectedSha256 !== null && artifacts.length !== 1) {
    throw new CliUsageError("--expected-sha256 requires exactly one --artifact <path>");
  }

  return {
    help: false, dir, dirExplicit, tauriConf, tauriConfExplicit,
    maxMb, maxArtifactMb: maxArtifactMb ?? maxMb, maxSingleBlobMb, maxArchiveMb,
    manifest, artifacts, expectedSha256,
  };
}

export function checkThinClientBundle({
  dir = DEFAULT_TARGET_DIR,
  maxMb = DEFAULT_MAX_MB,
  maxSingleBlobMb = DEFAULT_MAX_SINGLE_BLOB_MB,
  maxArchiveMb = DEFAULT_MAX_ARCHIVE_MB,
} = {}) {
  const rootAbs = resolve(dir);
  const violations = [];
  let totalBytes = 0;
  let fileCount = 0;

  let rootStat;
  try {
    rootStat = lstatSync(rootAbs);
  } catch (err) {
    return {
      ok: false, dir: rootAbs, maxMb, maxSingleBlobMb, maxArchiveMb,
      totalBytes: 0, totalMb: 0, fileCount: 0,
      message: "Thin-client packaging gate failed: target directory does not exist or is unreadable.",
      violations: [{ type: "missing_target_dir", path: rootAbs, detail: errText(err) }],
    };
  }

  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return {
      ok: false, dir: rootAbs, maxMb, maxSingleBlobMb, maxArchiveMb,
      totalBytes: 0, totalMb: 0, fileCount: 0,
      message: "Thin-client packaging gate failed: target path must be a real directory (not a file or symlink).",
      violations: [{ type: "invalid_target_dir", path: rootAbs, detail: "Target must be a real directory." }],
    };
  }

  const canonicalRoot = realpathSync(rootAbs);
  const maxSingleBlobBytes = maxSingleBlobMb * 1024 * 1024;
  const maxArchiveBytes = maxArchiveMb * 1024 * 1024;
  const visitedCanonicalDirs = new Set([canonicalRoot]);
  const stack = [{ dirPath: rootAbs, ancestorRealDirs: new Set([canonicalRoot]) }];

  const scanRegularFile = (fullPath, relPath, lowerName, fileSize) => {
    if (isAllowlistedBrowserWasmAssetOnDisk(fullPath, relPath, fileSize)) {
      return;
    }
    const weightExt = matchWeightExtension(lowerName);
    if (weightExt) {
      violations.push({ type: "forbidden_weight_extension", path: relPath, extension: weightExt, sizeBytes: fileSize });
    }
    const uncondArchiveExt = matchUnconditionalForbiddenArchiveExtension(lowerName);
    if (uncondArchiveExt) {
      violations.push({ type: "forbidden_archive_extension", path: relPath, extension: uncondArchiveExt, sizeBytes: fileSize });
    }
    if (isOllamaOrOciLayerFilename(relPath, lowerName)) {
      violations.push({ type: "forbidden_ollama_or_oci_blob", path: relPath, sizeBytes: fileSize });
    }
    const { violations: contentViolations, head } = inspectFileContent(
      fullPath, relPath, lowerName, fileSize, { maxSingleBlobBytes, maxArchiveBytes },
    );
    violations.push(...contentViolations);

    if (!matchInspectableArchiveExtension(lowerName) && fileSize > maxSingleBlobBytes && !isAllowlistedBinary(lowerName, fileSize, head)) {
      violations.push({ type: "oversized_opaque_blob", path: relPath, sizeBytes: fileSize, maxSingleBlobMb });
    }
  };

  while (stack.length > 0) {
    const { dirPath: currentDir, ancestorRealDirs } = stack.pop();
    let entries;
    try {
      entries = readdirSync(currentDir);
    } catch (err) {
      violations.push({ type: "unreadable_dir", path: relative(rootAbs, currentDir) || ".", detail: errText(err) });
      continue;
    }

    for (const name of entries) {
      const fullPath = join(currentDir, name);
      const relPath = relative(rootAbs, fullPath);
      const lowerName = name.toLowerCase();

      let st;
      try {
        st = lstatSync(fullPath);
      } catch (err) {
        violations.push({ type: "unreadable_entry", path: relPath, detail: errText(err) });
        continue;
      }

      if (st.isSymbolicLink()) {
        if (FORBIDDEN_DIR_SET.has(lowerName)) {
          violations.push({ type: "forbidden_model_dir", path: relPath, match: lowerName });
        }
        const symWeightExt = matchWeightExtension(lowerName);
        if (symWeightExt) {
          violations.push({ type: "forbidden_weight_extension", path: relPath, extension: symWeightExt });
        }

        let rawLinkTarget = "";
        try {
          rawLinkTarget = readlinkSync(fullPath);
          for (const issue of inspectPathStringForModelMarkers(rawLinkTarget)) {
            violations.push({ ...issue, path: relPath, symlinkTarget: rawLinkTarget });
          }
        } catch {
          // Handled by realpathSync below
        }

        let resolvedTarget;
        try {
          resolvedTarget = realpathSync(fullPath);
        } catch (err) {
          violations.push({
            type: "dangling_or_unresolvable_symlink",
            path: relPath,
            symlinkTarget: rawLinkTarget || undefined,
            detail: errText(err),
          });
          continue;
        }

        for (const issue of inspectPathStringForModelMarkers(resolvedTarget)) {
          violations.push({ ...issue, path: relPath, symlinkTarget: resolvedTarget });
        }

        if (!isStrictOrSameSubpath(canonicalRoot, resolvedTarget)) {
          violations.push({ type: "external_symlink", path: relPath, target: resolvedTarget });
          continue;
        }

        try {
          const targetStat = statSync(resolvedTarget);
          if (targetStat.isDirectory()) {
            if (ancestorRealDirs.has(resolvedTarget)) {
              violations.push({ type: "symlink_cycle", path: relPath, target: resolvedTarget });
            } else if (!visitedCanonicalDirs.has(resolvedTarget)) {
              visitedCanonicalDirs.add(resolvedTarget);
              stack.push({ dirPath: resolvedTarget, ancestorRealDirs: new Set([...ancestorRealDirs, resolvedTarget]) });
            }
          } else if (targetStat.isFile()) {
            scanRegularFile(resolvedTarget, relPath, basename(resolvedTarget).toLowerCase(), targetStat.size);
          }
        } catch (err) {
          violations.push({ type: "dangling_or_unresolvable_symlink", path: relPath, detail: errText(err) });
        }
        continue;
      }

      if (st.isDirectory()) {
        if (FORBIDDEN_DIR_SET.has(lowerName)) {
          violations.push({ type: "forbidden_model_dir", path: relPath, match: lowerName });
        } else {
          const dirWeightExt = matchWeightExtension(lowerName);
          if (dirWeightExt && (dirWeightExt.startsWith(".mlmodel") || dirWeightExt === ".mlpackage")) {
            violations.push({ type: "forbidden_weight_extension", path: relPath, extension: dirWeightExt });
          }
        }
        let realSubDir = fullPath;
        try { realSubDir = realpathSync(fullPath); } catch { /* keep lexical */ }
        visitedCanonicalDirs.add(realSubDir);
        stack.push({ dirPath: fullPath, ancestorRealDirs: new Set([...ancestorRealDirs, realSubDir]) });
        continue;
      }

      if (st.isFile()) {
        fileCount += 1;
        totalBytes += st.size;
        scanRegularFile(fullPath, relPath, lowerName, st.size);
      }
    }
  }

  const totalMb = toMb(totalBytes);
  if (totalBytes > maxMb * 1024 * 1024) {
    violations.push({ type: "max_size_exceeded", path: ".", totalBytes, totalMb, maxMb });
  }

  const ok = violations.length === 0;
  return {
    ok, dir: rootAbs, maxMb, maxSingleBlobMb, maxArchiveMb, totalBytes, totalMb, fileCount,
    message: ok
      ? `Thin-client bundle check passed (${fileCount} files, ${totalMb} MB <= ${maxMb} MB).`
      : "Thin-client packaging gate failed: default installers must NOT bundle local model weights, disguised model blobs, weight-bearing/oversized archives, escaping/broken symlinks, or heavy AI model directories.",
    violations,
  };
}

/** Validates `tauri.conf.json` `bundle.resources` and `bundle.externalBin` targets and containment. */
export function checkTauriConfig({
  tauriConfPath = DEFAULT_TAURI_CONF,
  allowedRoot = null,
  maxMb = DEFAULT_MAX_MB,
  maxSingleBlobMb = DEFAULT_MAX_SINGLE_BLOB_MB,
  maxArchiveMb = DEFAULT_MAX_ARCHIVE_MB,
} = {}) {
  const absConf = resolve(tauriConfPath);
  const violations = [];

  let confLstat;
  try {
    confLstat = lstatSync(absConf);
  } catch (err) {
    return {
      ok: false, configPath: absConf,
      violations: [{ type: "invalid_tauri_conf", path: absConf, detail: errText(err) }],
    };
  }
  if (confLstat.isSymbolicLink() || !confLstat.isFile()) {
    return {
      ok: false, configPath: absConf,
      violations: [{ type: "invalid_tauri_conf", path: absConf, detail: "tauri.conf.json must be a regular file." }],
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(readFileSync(absConf, "utf8"));
  } catch (err) {
    return {
      ok: false, configPath: absConf,
      violations: [{ type: "invalid_tauri_conf", path: absConf, detail: errText(err) }],
    };
  }

  const confDir = dirname(absConf);
  const canonicalConfDir = realpathSync(confDir);
  const canonicalAllowedRoot = allowedRoot ? realpathSync(resolve(allowedRoot)) : canonicalConfDir;
  const maxSingleBlobBytes = maxSingleBlobMb * 1024 * 1024;
  const maxArchiveBytes = maxArchiveMb * 1024 * 1024;

  const bundle = parsed?.bundle ?? {};
  const rawResources = bundle.resources;
  const resourcePairs = [];

  if (Array.isArray(rawResources)) {
    for (const item of rawResources) {
      if (typeof item === "string") resourcePairs.push([item, item]);
      else violations.push({ type: "invalid_tauri_resource_entry", path: absConf, detail: "Entry must be string." });
    }
  } else if (rawResources && typeof rawResources === "object") {
    for (const [src, dest] of Object.entries(rawResources)) resourcePairs.push([src, String(dest ?? "")]);
  } else if (rawResources !== undefined && rawResources !== null) {
    violations.push({ type: "invalid_tauri_resource_entry", path: absConf, detail: "bundle.resources must be array or object." });
  }

  const verifyContainmentChain = (startDir, targetLexical, kindPrefix, specLabel) => {
    const relSteps = relative(startDir, targetLexical);
    if (relSteps.startsWith("..") || isAbsolute(relSteps)) {
      const checkReal = existsSync(targetLexical) ? realpathSync(targetLexical) : targetLexical;
      if (!isStrictOrSameSubpath(canonicalAllowedRoot, checkReal)) {
        violations.push({ type: `${kindPrefix}_outside_root`, spec: specLabel, path: targetLexical, allowedRoot: canonicalAllowedRoot });
        return null;
      }
    }

    if (!relSteps.startsWith("..") && !isAbsolute(relSteps)) {
      let cursor = startDir;
      for (const part of relSteps.split(/[/\\]/).filter(Boolean)) {
        cursor = join(cursor, part);
        let st;
        try {
          st = lstatSync(cursor);
        } catch (err) {
          violations.push({ type: `${kindPrefix}_missing`, spec: specLabel, path: cursor, detail: errText(err) });
          return null;
        }
        if (st.isSymbolicLink()) {
          let rawLink = "";
          try {
            rawLink = readlinkSync(cursor);
            for (const issue of inspectPathStringForModelMarkers(rawLink)) {
              violations.push({ ...issue, spec: specLabel, path: cursor, symlinkTarget: rawLink });
            }
          } catch { /* handled below */ }
          let resolvedLink;
          try {
            resolvedLink = realpathSync(cursor);
          } catch (err) {
            violations.push({
              type: `${kindPrefix}_broken_symlink`,
              spec: specLabel, path: cursor, symlinkTarget: rawLink || undefined, detail: errText(err),
            });
            return null;
          }
          for (const issue of inspectPathStringForModelMarkers(resolvedLink)) {
            violations.push({ ...issue, spec: specLabel, path: cursor, symlinkTarget: resolvedLink });
          }
          if (!isStrictOrSameSubpath(canonicalAllowedRoot, resolvedLink)) {
            violations.push({
              type: `${kindPrefix}_external_symlink`,
              spec: specLabel, path: cursor, target: resolvedLink, allowedRoot: canonicalAllowedRoot,
            });
            return null;
          }
        }
      }
    }

    let finalReal;
    try {
      finalReal = realpathSync(targetLexical);
    } catch (err) {
      violations.push({ type: `${kindPrefix}_missing`, spec: specLabel, path: targetLexical, detail: errText(err) });
      return null;
    }
    if (!isStrictOrSameSubpath(canonicalAllowedRoot, finalReal)) {
      violations.push({ type: `${kindPrefix}_outside_root`, spec: specLabel, path: finalReal, allowedRoot: canonicalAllowedRoot });
      return null;
    }
    return finalReal;
  };

  let resourceTargetsChecked = 0;
  for (const [srcSpec, destSpec] of resourcePairs) {
    resourceTargetsChecked += 1;
    for (const issue of inspectPathStringForModelMarkers(srcSpec)) {
      violations.push({ ...issue, spec: srcSpec, source: "tauri.conf.json:bundle.resources" });
    }
    for (const issue of inspectPathStringForModelMarkers(destSpec)) {
      violations.push({ ...issue, spec: destSpec, source: "tauri.conf.json:bundle.resources" });
    }
    if (isAbsolute(srcSpec)) {
      violations.push({ type: "tauri_resource_outside_root", spec: srcSpec, detail: "Absolute paths are forbidden." });
      continue;
    }
    const globIdx = srcSpec.search(/[*?[\]]/);
    const cleanPrefix = globIdx >= 0 ? srcSpec.slice(0, globIdx).replace(/[/\\]+$/, "") || "." : srcSpec;
    const canonicalTarget = verifyContainmentChain(confDir, resolve(confDir, cleanPrefix), "tauri_resource", srcSpec);
    if (!canonicalTarget) continue;

    const targetStat = statSync(canonicalTarget);
    if (targetStat.isDirectory()) {
      const subScan = checkThinClientBundle({ dir: canonicalTarget, maxMb, maxSingleBlobMb, maxArchiveMb });
      for (const v of subScan.violations) violations.push({ ...v, resourceSpec: srcSpec });
    } else if (targetStat.isFile()) {
      if (!isAllowlistedBrowserWasmAssetOnDisk(canonicalTarget, srcSpec, targetStat.size)) {
        const lowerBase = basename(canonicalTarget).toLowerCase();
        const { violations: fv, head } = inspectFileContent(
          canonicalTarget, srcSpec, lowerBase, targetStat.size, { maxSingleBlobBytes, maxArchiveBytes },
        );
        for (const v of fv) violations.push({ ...v, resourceSpec: srcSpec });
        if (targetStat.size > maxSingleBlobBytes && !isAllowlistedBinary(lowerBase, targetStat.size, head)) {
          violations.push({ type: "oversized_opaque_blob", path: srcSpec, sizeBytes: targetStat.size, maxSingleBlobMb });
        }
      }
    }
  }

  let externalBinTargetsChecked = 0;
  const rawExternalBins = bundle.externalBin;
  if (rawExternalBins !== undefined && rawExternalBins !== null) {
    if (!Array.isArray(rawExternalBins)) {
      violations.push({ type: "invalid_tauri_external_bin", path: absConf, detail: "externalBin must be an array." });
    } else {
      for (const binSpec of rawExternalBins) {
        externalBinTargetsChecked += 1;
        if (typeof binSpec !== "string" || binSpec.trim() === "") {
          violations.push({ type: "invalid_tauri_external_bin", path: absConf, detail: "externalBin entry must be string." });
          continue;
        }
        for (const issue of inspectPathStringForModelMarkers(binSpec)) {
          violations.push({ ...issue, spec: binSpec, source: "tauri.conf.json:bundle.externalBin" });
        }
        if (isAbsolute(binSpec)) {
          violations.push({ type: "tauri_external_bin_outside_root", spec: binSpec, detail: "Absolute paths are forbidden." });
          continue;
        }
        const lexicalBin = resolve(confDir, binSpec);
        const lexicalParent = dirname(lexicalBin);
        const binPrefix = basename(lexicalBin);
        const canonicalParent = verifyContainmentChain(confDir, lexicalParent, "tauri_external_bin", binSpec);
        if (!canonicalParent) continue;

        let parentEntries = [];
        try {
          parentEntries = readdirSync(canonicalParent);
        } catch (err) {
          violations.push({ type: "tauri_external_bin_missing", spec: binSpec, path: canonicalParent, detail: errText(err) });
          continue;
        }

        const matches = parentEntries.filter(
          (e) => e === binPrefix || e === `${binPrefix}.exe` || e.startsWith(`${binPrefix}-`),
        );
        if (matches.length === 0) {
          violations.push({ type: "tauri_external_bin_missing", spec: binSpec, path: lexicalBin });
          continue;
        }

        for (const matchName of matches) {
          const canonicalBin = verifyContainmentChain(confDir, join(lexicalParent, matchName), "tauri_external_bin", binSpec);
          if (!canonicalBin) continue;
          const binStat = statSync(canonicalBin);
          if (!binStat.isFile()) {
            violations.push({ type: "invalid_tauri_external_bin", spec: binSpec, path: canonicalBin });
            continue;
          }
          const { violations: bv } = inspectFileContent(
            canonicalBin, `${binSpec} (${matchName})`, matchName.toLowerCase(), binStat.size,
            { maxSingleBlobBytes, maxArchiveBytes },
          );
          for (const v of bv) violations.push({ ...v, externalBinSpec: binSpec });
          if (binStat.size > MAX_ALLOWLISTED_RUNTIME_BINARY_MB * 1024 * 1024) {
            violations.push({ type: "oversized_external_bin", spec: binSpec, path: canonicalBin, sizeBytes: binStat.size });
          }
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    configPath: absConf,
    version: typeof parsed?.version === "string" ? parsed.version : null,
    identifier: typeof parsed?.identifier === "string" ? parsed.identifier : null,
    resourceTargetsChecked,
    externalBinTargetsChecked,
    violations,
  };
}

/** Verifies a final packaged installer artifact (`.dmg`, NSIS `.exe`, or `.app` directory). */
export function checkThinClientArtifact({
  artifactPath,
  expectedSha256 = null,
  maxArtifactMb = DEFAULT_MAX_MB,
  maxSingleBlobMb = DEFAULT_MAX_SINGLE_BLOB_MB,
  maxArchiveMb = DEFAULT_MAX_ARCHIVE_MB,
}) {
  const absArtifact = resolve(artifactPath);
  const violations = [];

  let lst;
  try {
    lst = lstatSync(absArtifact);
  } catch (err) {
    return {
      ok: false, artifact: absArtifact,
      message: "Thin-client artifact verification failed: artifact does not exist.",
      violations: [{ type: "artifact_missing", path: absArtifact, detail: errText(err) }],
    };
  }

  let canonicalArtifact = absArtifact;
  if (lst.isSymbolicLink()) {
    try {
      canonicalArtifact = realpathSync(absArtifact);
    } catch (err) {
      return {
        ok: false, artifact: absArtifact,
        message: "Thin-client artifact verification failed: artifact is a broken symlink.",
        violations: [{ type: "artifact_broken_symlink", path: absArtifact, detail: errText(err) }],
      };
    }
  }

  const st = statSync(canonicalArtifact);
  if (st.isDirectory()) {
    const bundleRes = checkThinClientBundle({ dir: canonicalArtifact, maxMb: maxArtifactMb, maxSingleBlobMb, maxArchiveMb });
    return {
      ok: bundleRes.ok, artifact: canonicalArtifact, kind: "directory_bundle",
      sizeBytes: bundleRes.totalBytes, sizeMb: bundleRes.totalMb, maxArtifactMb,
      fileCount: bundleRes.fileCount, sha256: null, message: bundleRes.message, violations: bundleRes.violations,
    };
  }
  if (!st.isFile()) {
    return {
      ok: false, artifact: canonicalArtifact,
      message: "Thin-client artifact verification failed: artifact is not a regular file.",
      violations: [{ type: "artifact_invalid_type", path: canonicalArtifact }],
    };
  }
  if (st.size <= 0) violations.push({ type: "artifact_empty", path: canonicalArtifact });

  const lowerName = basename(canonicalArtifact).toLowerCase();
  const weightExt = matchWeightExtension(lowerName);
  if (weightExt) {
    violations.push({ type: "forbidden_weight_extension", path: canonicalArtifact, extension: weightExt, sizeBytes: st.size });
  }

  const fd = openSync(canonicalArtifact, "r");
  try {
    const head = readSlice(fd, 0, Math.min(st.size, 65536));
    const magicMatch = detectMagicModelFormat(head, st.size);
    if (magicMatch) {
      violations.push({ type: magicMatch.type, path: canonicalArtifact, format: magicMatch.format, sizeBytes: st.size });
    }
    if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
      for (const entry of listZipEntries(fd, st.size).entries) {
        const reason = checkArchiveEntryPath(entry.name);
        if (reason) violations.push({ type: "forbidden_archive_model_entry", path: canonicalArtifact, entry: entry.name, match: reason });
      }
    }
  } finally {
    closeSync(fd);
  }

  const sizeMb = toMb(st.size);
  if (st.size > maxArtifactMb * 1024 * 1024) {
    violations.push({ type: "artifact_max_size_exceeded", path: canonicalArtifact, sizeBytes: st.size, sizeMb, maxArtifactMb });
  }

  const actualSha256 = streamSha256File(canonicalArtifact);
  if (expectedSha256 && actualSha256.toLowerCase() !== expectedSha256.toLowerCase()) {
    violations.push({
      type: "artifact_sha256_mismatch",
      path: canonicalArtifact,
      expected: expectedSha256.toLowerCase(),
      actual: actualSha256.toLowerCase(),
    });
  }

  const ok = violations.length === 0;
  return {
    ok, artifact: canonicalArtifact, kind: "installer_file",
    sizeBytes: st.size, sizeMb, maxArtifactMb, sha256: actualSha256,
    message: ok
      ? `Thin-client artifact check passed (${basename(canonicalArtifact)}: ${sizeMb} MB <= ${maxArtifactMb} MB, sha256=${actualSha256}).`
      : "Thin-client artifact verification failed.",
    violations,
  };
}

export function checkThinClientManifest({
  manifestPath,
  maxMb = DEFAULT_MAX_MB,
  maxArtifactMb = maxMb,
  maxSingleBlobMb = DEFAULT_MAX_SINGLE_BLOB_MB,
  maxArchiveMb = DEFAULT_MAX_ARCHIVE_MB,
}) {
  const absManifest = resolve(manifestPath);
  const violations = [];
  let parsed;

  try {
    parsed = JSON.parse(readFileSync(absManifest, "utf8"));
  } catch (err) {
    return {
      ok: false, manifest: absManifest,
      message: "Thin-client manifest verification failed: manifest cannot be read or parsed.",
      violations: [{ type: "invalid_manifest", path: absManifest, detail: errText(err) }],
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    violations.push({ type: "invalid_manifest_schema", path: absManifest, detail: "Root must be a JSON object." });
  }
  if (typeof parsed?.sha256 !== "string" || !SHA256_HEX_RE.test(parsed.sha256)) {
    violations.push({ type: "invalid_manifest_schema", path: absManifest, detail: "Missing valid 64-char hex sha256." });
  }
  if (!Array.isArray(parsed?.entries)) {
    violations.push({ type: "invalid_manifest_schema", path: absManifest, detail: "Missing entries array." });
  }

  let totalBytes = 0;
  const maxSingleBlobBytes = maxSingleBlobMb * 1024 * 1024;
  const maxArchiveBytes = maxArchiveMb * 1024 * 1024;
  const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];

  for (let idx = 0; idx < entries.length; idx += 1) {
    const entry = entries[idx];
    if (
      !entry || typeof entry !== "object" || typeof entry.path !== "string" || entry.path.trim() === "" ||
      typeof entry.size !== "number" || !Number.isFinite(entry.size) || entry.size < 0
    ) {
      violations.push({ type: "invalid_manifest_entry", index: idx });
      continue;
    }
    if (entry.sha256 !== undefined && (typeof entry.sha256 !== "string" || !SHA256_HEX_RE.test(entry.sha256))) {
      violations.push({ type: "invalid_manifest_entry", index: idx, path: entry.path });
    }

    totalBytes += entry.size;
    const normalized = entry.path.replace(/\\/g, "/");
    const segments = normalized.split("/").filter(Boolean);
    if (isAbsolute(entry.path) || segments.includes("..")) {
      violations.push({ type: "invalid_manifest_entry_path", index: idx, path: entry.path });
    }

    for (const seg of segments.slice(0, -1)) {
      const lowerSeg = seg.toLowerCase();
      if (FORBIDDEN_DIR_SET.has(lowerSeg)) {
        violations.push({ type: "forbidden_model_dir", path: entry.path, match: lowerSeg });
      } else {
        const segWeightExt = matchWeightExtension(lowerSeg);
        if (segWeightExt && (segWeightExt.startsWith(".mlmodel") || segWeightExt === ".mlpackage")) {
          violations.push({ type: "forbidden_weight_extension", path: entry.path, extension: segWeightExt });
        }
      }
    }

    const base = basename(normalized).toLowerCase();
    const allowBrowserAsset = matchAllowlistedBrowserWasmAssetPath(normalized);
    const isVerifiedManifestBrowserAsset =
      allowBrowserAsset !== null &&
      entry.size === allowBrowserAsset.sizeBytes &&
      typeof entry.sha256 === "string" &&
      entry.sha256.toLowerCase() === allowBrowserAsset.sha256;
    if (FORBIDDEN_DIR_SET.has(base)) violations.push({ type: "forbidden_model_dir", path: entry.path, match: base });
    const weightExt = isVerifiedManifestBrowserAsset ? null : matchWeightExtension(base);
    if (weightExt) violations.push({ type: "forbidden_weight_extension", path: entry.path, extension: weightExt, sizeBytes: entry.size });
    const uncondArchExt = matchUnconditionalForbiddenArchiveExtension(base);
    if (uncondArchExt) violations.push({ type: "forbidden_archive_extension", path: entry.path, extension: uncondArchExt, sizeBytes: entry.size });

    const inspectArchExt = matchInspectableArchiveExtension(base);
    if (inspectArchExt) {
      if (SUSPICIOUS_MODEL_ARCHIVE_NAME_RE.test(base)) {
        violations.push({ type: "forbidden_model_archive", path: entry.path, extension: inspectArchExt, sizeBytes: entry.size });
      }
      if (entry.size > maxArchiveBytes) {
        violations.push({ type: "oversized_archive", path: entry.path, sizeBytes: entry.size, maxArchiveBytes });
      }
    }
    if (isOllamaOrOciLayerFilename(normalized, base)) {
      violations.push({ type: "forbidden_ollama_or_oci_blob", path: entry.path, sizeBytes: entry.size });
    }
    if (!inspectArchExt && entry.size > maxSingleBlobBytes && !ALLOWLISTED_BINARY_NAMES.has(base)) {
      violations.push({ type: "oversized_opaque_blob", path: entry.path, sizeBytes: entry.size, maxSingleBlobMb });
    }
  }

  const totalMb = toMb(totalBytes);
  if (totalBytes > maxMb * 1024 * 1024) {
    violations.push({ type: "max_size_exceeded", path: absManifest, totalBytes, totalMb, maxMb });
  }

  const declaredArtifactSize = parsed?.artifactSize !== undefined ? parsed.artifactSize : parsed?.sizeBytes;
  if (declaredArtifactSize !== undefined) {
    if (typeof declaredArtifactSize !== "number" || !Number.isFinite(declaredArtifactSize) || declaredArtifactSize <= 0) {
      violations.push({ type: "invalid_manifest_schema", path: absManifest, detail: "Invalid artifactSize." });
    } else if (declaredArtifactSize > maxArtifactMb * 1024 * 1024) {
      violations.push({ type: "manifest_artifact_max_size_exceeded", path: absManifest, artifactSizeBytes: declaredArtifactSize, maxArtifactMb });
    }
  }

  let verifiedArtifactSha256 = null;
  let verifiedArtifactSizeBytes = null;
  if (parsed?.artifactPath !== undefined) {
    if (typeof parsed.artifactPath !== "string" || parsed.artifactPath.trim() === "") {
      violations.push({ type: "invalid_manifest_schema", path: absManifest, detail: "Invalid artifactPath." });
    } else {
      const artifactAbs = isAbsolute(parsed.artifactPath)
        ? parsed.artifactPath
        : resolve(dirname(absManifest), parsed.artifactPath);
      try {
        const st = statSync(artifactAbs);
        if (!st.isFile()) {
          violations.push({ type: "manifest_artifact_missing", path: artifactAbs });
        } else {
          verifiedArtifactSizeBytes = st.size;
          if (st.size <= 0) violations.push({ type: "manifest_artifact_empty", path: artifactAbs });
          if (st.size > maxArtifactMb * 1024 * 1024) {
            violations.push({
              type: "manifest_artifact_max_size_exceeded",
              path: artifactAbs, artifactSizeBytes: st.size, artifactSizeMb: toMb(st.size), maxArtifactMb,
            });
          }
          if (typeof declaredArtifactSize === "number" && Number.isFinite(declaredArtifactSize) && st.size !== declaredArtifactSize) {
            violations.push({ type: "manifest_artifact_size_mismatch", path: artifactAbs, expected: declaredArtifactSize, actual: st.size });
          }
          verifiedArtifactSha256 = streamSha256File(artifactAbs);
          if (typeof parsed.sha256 === "string" && verifiedArtifactSha256.toLowerCase() !== parsed.sha256.toLowerCase()) {
            violations.push({
              type: "manifest_sha256_mismatch",
              path: artifactAbs,
              expected: parsed.sha256.toLowerCase(),
              actual: verifiedArtifactSha256.toLowerCase(),
            });
          }
        }
      } catch (err) {
        violations.push({ type: "manifest_artifact_missing", path: artifactAbs, detail: errText(err) });
      }
    }
  }

  const ok = violations.length === 0;
  return {
    ok, manifest: absManifest, entryCount: entries.length, fileCount: entries.length,
    totalBytes, totalMb, maxMb, maxArtifactMb, verifiedArtifactSizeBytes, verifiedArtifactSha256,
    message: ok
      ? `Thin-client manifest check passed (${entries.length} entries, ${totalMb} MB <= ${maxMb} MB).`
      : "Thin-client manifest verification failed.",
    violations,
  };
}

export function checkDefaultWorkspaceThinClient({
  maxMb = DEFAULT_MAX_MB,
  maxSingleBlobMb = DEFAULT_MAX_SINGLE_BLOB_MB,
  maxArchiveMb = DEFAULT_MAX_ARCHIVE_MB,
} = {}) {
  const tauriConfCheck = checkTauriConfig({ tauriConfPath: DEFAULT_TAURI_CONF, maxMb, maxSingleBlobMb, maxArchiveMb });
  const resourcesCheck = checkThinClientBundle({ dir: DEFAULT_TARGET_DIR, maxMb, maxSingleBlobMb, maxArchiveMb });

  const aidtAlreadyStaged = existsSync(join(DEFAULT_TARGET_DIR, "aidt-studio", "index.html"));
  const upstreamAidtDir = existsSync(DEFAULT_AIDT_STUDIO_DIST)
    ? DEFAULT_AIDT_STUDIO_DIST
    : existsSync(DEFAULT_AIDT_STUDIO_PUBLIC)
      ? DEFAULT_AIDT_STUDIO_PUBLIC
      : null;

  const aidtStudioCheck = upstreamAidtDir
    ? checkThinClientBundle({ dir: upstreamAidtDir, maxMb, maxSingleBlobMb, maxArchiveMb })
    : null;

  const webPublicAlreadyStaged = existsSync(join(DEFAULT_TARGET_DIR, "web-standalone", "apps", "web", "public"));
  const webPublicCheck =
    !webPublicAlreadyStaged && existsSync(DEFAULT_WEB_PUBLIC)
      ? checkThinClientBundle({ dir: DEFAULT_WEB_PUBLIC, maxMb, maxSingleBlobMb, maxArchiveMb })
      : null;

  const seenViolationKeys = new Set();
  const violations = [];
  for (const v of [
    ...tauriConfCheck.violations,
    ...resourcesCheck.violations,
    ...(aidtStudioCheck ? aidtStudioCheck.violations : []),
    ...(webPublicCheck ? webPublicCheck.violations : []),
  ]) {
    const key = JSON.stringify([v.type, v.path ?? v.spec ?? "", v.extension ?? v.match ?? ""]);
    if (!seenViolationKeys.has(key)) {
      seenViolationKeys.add(key);
      violations.push(v);
    }
  }

  const effectiveBytes =
    resourcesCheck.totalBytes +
    (!aidtAlreadyStaged && aidtStudioCheck ? aidtStudioCheck.totalBytes : 0) +
    (!webPublicAlreadyStaged && webPublicCheck ? webPublicCheck.totalBytes : 0);
  const effectiveFileCount =
    resourcesCheck.fileCount +
    (!aidtAlreadyStaged && aidtStudioCheck ? aidtStudioCheck.fileCount : 0) +
    (!webPublicAlreadyStaged && webPublicCheck ? webPublicCheck.fileCount : 0);
  const effectiveMb = toMb(effectiveBytes);

  if (effectiveBytes > maxMb * 1024 * 1024 && !violations.some((v) => v.type === "max_size_exceeded")) {
    violations.push({ type: "max_size_exceeded", path: DEFAULT_TARGET_DIR, totalBytes: effectiveBytes, totalMb: effectiveMb, maxMb });
  }

  const ok =
    tauriConfCheck.ok &&
    resourcesCheck.ok &&
    (aidtStudioCheck ? aidtStudioCheck.ok : true) &&
    (webPublicCheck ? webPublicCheck.ok : true) &&
    violations.length === 0;

  return {
    ok,
    dir: resourcesCheck.dir,
    maxMb, maxSingleBlobMb, maxArchiveMb,
    fileCount: effectiveFileCount,
    totalBytes: effectiveBytes,
    totalMb: effectiveMb,
    aidtAlreadyStaged,
    tauriConfCheck: {
      ok: tauriConfCheck.ok,
      configPath: tauriConfCheck.configPath,
      version: tauriConfCheck.version,
      identifier: tauriConfCheck.identifier,
      resourceTargetsChecked: tauriConfCheck.resourceTargetsChecked,
      externalBinTargetsChecked: tauriConfCheck.externalBinTargetsChecked,
    },
    stagedResourcesCheck: {
      ok: resourcesCheck.ok,
      dir: resourcesCheck.dir,
      fileCount: resourcesCheck.fileCount,
      totalBytes: resourcesCheck.totalBytes,
      totalMb: resourcesCheck.totalMb,
    },
    aidtStudioCheck: aidtStudioCheck
      ? {
          ok: aidtStudioCheck.ok,
          dir: aidtStudioCheck.dir,
          fileCount: aidtStudioCheck.fileCount,
          totalBytes: aidtStudioCheck.totalBytes,
          totalMb: aidtStudioCheck.totalMb,
        }
      : null,
    message: ok
      ? `Thin-client workspace check passed (tauri.conf.json v${tauriConfCheck.version ?? "unknown"}, ${effectiveFileCount} files, ${effectiveMb} MB <= ${maxMb} MB).`
      : "Thin-client workspace packaging gate failed.",
    violations,
  };
}

function emitAndExit(result) {
  if (!result.ok) {
    console.error(JSON.stringify(result, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(result, null, 2));
}

function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(
      JSON.stringify(
        { ok: false, exitCode: 2, message: errText(err), violations: [{ type: "invalid_arguments", detail: String(err) }] },
        null,
        2,
      ),
    );
    process.exit(2);
  }

  if (parsed.help) {
    console.log(
      `Usage: node apps/desktop-tauri/scripts/check-thin-client-bundle.mjs \\\n` +
        `  [--dir <path>] [--tauri-conf <path>] [--artifact <path> [--expected-sha256 <hex>]] \\\n` +
        `  [--manifest <path>] [--max-mb <number>] [--max-artifact-mb <number>] \\\n` +
        `  [--max-single-blob-mb <number>] [--max-archive-mb <number>]`,
    );
    process.exit(0);
  }

  const hasExplicitSelector =
    parsed.dirExplicit || parsed.tauriConfExplicit || parsed.manifest !== null || parsed.artifacts.length > 0;

  if (!hasExplicitSelector) {
    emitAndExit(checkDefaultWorkspaceThinClient({
      maxMb: parsed.maxMb, maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    }));
    return;
  }

  if (parsed.dirExplicit && !parsed.tauriConfExplicit && !parsed.manifest && parsed.artifacts.length === 0) {
    emitAndExit(checkThinClientBundle({
      dir: parsed.dir, maxMb: parsed.maxMb, maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    }));
    return;
  }
  if (parsed.manifest && !parsed.dirExplicit && !parsed.tauriConfExplicit && parsed.artifacts.length === 0) {
    emitAndExit(checkThinClientManifest({
      manifestPath: parsed.manifest, maxMb: parsed.maxMb, maxArtifactMb: parsed.maxArtifactMb,
      maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    }));
    return;
  }
  if (parsed.artifacts.length === 1 && !parsed.dirExplicit && !parsed.tauriConfExplicit && !parsed.manifest) {
    emitAndExit(checkThinClientArtifact({
      artifactPath: parsed.artifacts[0], expectedSha256: parsed.expectedSha256,
      maxArtifactMb: parsed.maxArtifactMb, maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    }));
    return;
  }
  if (parsed.tauriConfExplicit && !parsed.dirExplicit && !parsed.manifest && parsed.artifacts.length === 0) {
    emitAndExit(checkTauriConfig({
      tauriConfPath: parsed.tauriConf, maxMb: parsed.maxMb,
      maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    }));
    return;
  }

  const violations = [];
  let ok = true;
  const combined = { ok: true };

  if (parsed.tauriConfExplicit) {
    const confRes = checkTauriConfig({
      tauriConfPath: parsed.tauriConf, maxMb: parsed.maxMb,
      maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    });
    combined.tauriConfCheck = confRes;
    ok = ok && confRes.ok;
    violations.push(...confRes.violations);
  }
  if (parsed.dirExplicit) {
    const dirRes = checkThinClientBundle({
      dir: parsed.dir, maxMb: parsed.maxMb,
      maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    });
    combined.dirCheck = dirRes;
    combined.fileCount = dirRes.fileCount;
    combined.totalBytes = dirRes.totalBytes;
    combined.totalMb = dirRes.totalMb;
    ok = ok && dirRes.ok;
    violations.push(...dirRes.violations);
  }
  if (parsed.manifest) {
    const manifestRes = checkThinClientManifest({
      manifestPath: parsed.manifest, maxMb: parsed.maxMb, maxArtifactMb: parsed.maxArtifactMb,
      maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
    });
    combined.manifestCheck = manifestRes;
    ok = ok && manifestRes.ok;
    violations.push(...manifestRes.violations);
  }
  if (parsed.artifacts.length > 0) {
    combined.artifactChecks = parsed.artifacts.map((artifactPath) =>
      checkThinClientArtifact({
        artifactPath, expectedSha256: parsed.expectedSha256,
        maxArtifactMb: parsed.maxArtifactMb, maxSingleBlobMb: parsed.maxSingleBlobMb, maxArchiveMb: parsed.maxArchiveMb,
      }),
    );
    for (const ac of combined.artifactChecks) {
      ok = ok && ac.ok;
      violations.push(...ac.violations);
    }
  }

  combined.ok = ok && violations.length === 0;
  combined.violations = violations;
  emitAndExit(combined);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
