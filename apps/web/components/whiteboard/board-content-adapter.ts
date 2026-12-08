import { WHITEBOARD_ASSET_LIMITS, WhiteboardImageMime } from '@repo/contracts/whiteboard-asset';
import { readContentObject, type CanonicalContentObject, type DrawingTool, type ShapeVariant, type WhiteboardObject } from "@repo/whiteboard-core";
import type { BoardImageMime } from "./board-session-image-assets";

export type BoardShapeVariant = ShapeVariant;
export type BoardDrawingTool = Exclude<DrawingTool, "eraser">;
export type BoardStructuredKind = Extract<CanonicalContentObject["type"], "tile" | "web-tile" | "table" | "icon" | "template">;
export type BoardContentData = CanonicalContentObject;

/** Renderer-facing name keeps the web boundary explicit while validation stays canonical. */
export function readBoardContent(object: WhiteboardObject): BoardContentData | undefined {
  return readContentObject(object) ?? undefined;
}

const IMAGE_MIME = new Set<string>(WhiteboardImageMime.options);
const imageMimeByExtension: Readonly<Record<string, BoardImageMime>> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml",
};
const imageMimeAliases: Readonly<Record<string, BoardImageMime>> = {
  "image/jpg": "image/jpeg", "image/pjpeg": "image/jpeg", "image/x-png": "image/png",
};

export function boardImageFileMime(file: Pick<File, "name" | "type">): BoardImageMime | undefined {
  const declared = file.type.trim().toLowerCase();
  if (IMAGE_MIME.has(declared)) return declared as BoardImageMime;
  if (Object.hasOwn(imageMimeAliases, declared)) return imageMimeAliases[declared];
  if (declared && declared !== "application/octet-stream") return undefined;
  const extension = file.name.match(/\.([a-z]+)$/i)?.[1]?.toLowerCase();
  return extension && Object.hasOwn(imageMimeByExtension, extension) ? imageMimeByExtension[extension] : undefined;
}

export function isBoardImageFile(file: File): boolean {
  return file.type.startsWith("image/") || Boolean(boardImageFileMime(file));
}

export function boardImageFileName(source: File | string, mime?: BoardImageMime): string {
  let base = typeof source === "string" ? "" : source.name;
  if (typeof source === "string") {
    try {
      base = new URL(source).pathname.split("/").filter(Boolean).at(-1) ?? "";
      base = decodeURIComponent(base);
    } catch { /* Use the available basename or the default label. */ }
  }
  base = base.replace(/[/\\\x00-\x1f]/g, "_").trim();
  if (!base || base === "." || base === "..") {
    const suffix = Object.entries(imageMimeByExtension).find(([, type]) => type === mime)?.[0];
    return suffix ? `图片.${suffix}` : "图片";
  }
  const suffix = base.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? "";
  return base.length <= 255 ? base : base.slice(0, 255 - suffix.length).replace(/[\uD800-\uDBFF]$/, "") + suffix;
}
const MAX_IMAGE_BYTES = WHITEBOARD_ASSET_LIMITS.bytes;

export async function readBoundedBytes(source: Pick<Response, "body" | "arrayBuffer"> | Blob, limit: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const checkAbort = () => { if (signal?.aborted) throw new Error("IMAGE_READ_ABORTED"); };
  checkAbort();
  if (!("body" in source) || !source.body) {
    if ("size" in source && source.size > limit) throw new Error("IMAGE_TOO_LARGE");
    const buffer = typeof source.arrayBuffer === "function" ? await source.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("IMAGE_READ_FAILED"));
      reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error("IMAGE_READ_FAILED"));
      reader.readAsArrayBuffer(source as Blob);
    });
    checkAbort();
    const bytes = new Uint8Array(buffer);
    if (bytes.length > limit) throw new Error("IMAGE_TOO_LARGE");
    return bytes;
  }
  const reader = source.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      checkAbort();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        cancel();
        throw new Error("IMAGE_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function pngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function gifDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 10) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
}

function jpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  for (let offset = 2; offset + 8 < bytes.length;) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1]!;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) return { height: (bytes[offset + 5]! << 8) | bytes[offset + 6]!, width: (bytes[offset + 7]! << 8) | bytes[offset + 8]! };
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (length < 2) return null;
    offset += length + 2;
  }
  return null;
}

function webpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 21) return null;
  const chunk = new TextDecoder().decode(bytes.subarray(12, 16));
  if (chunk === "VP8X") {
    if (bytes.length < 30) return null;
    return { width: 1 + bytes[24]! + (bytes[25]! << 8) + (bytes[26]! << 16), height: 1 + bytes[27]! + (bytes[28]! << 8) + (bytes[29]! << 16) };
  }
  if (chunk === "VP8L") {
    if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
    return { width: 1 + bytes[21]! + ((bytes[22]! & 0x3f) << 8), height: 1 + (bytes[22]! >> 6) + (bytes[23]! << 2) + ((bytes[24]! & 0x0f) << 10) };
  }
  if (chunk === "VP8 ") {
    if (bytes.length < 30 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff, height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff };
  }
  return null;
}

function sanitizeSvg(bytes: Uint8Array): { bytes: Uint8Array; width: number; height: number } {
  const source = new TextDecoder().decode(bytes);
  if (/<!doctype|<!entity/i.test(source)) throw new Error("IMAGE_MAGIC_INVALID");
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  if (document.querySelector("parsererror") || document.documentElement.localName !== "svg") throw new Error("IMAGE_MAGIC_INVALID");
  document.querySelectorAll("script,foreignObject,iframe,object,embed,audio,video,style,image,use,link,feImage").forEach((node) => node.remove());
  for (const element of Array.from(document.querySelectorAll("*"))) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase(), value = attribute.value.trim();
      const externalUrl = /url\s*\(/i.test(value) && !/^url\(\s*#[^)]+\s*\)$/i.test(value);
      if (name.startsWith("on") || ((name === "href" || name.endsWith(":href")) && !value.startsWith("#")) || externalUrl || (name === "style" && /expression\s*\(/i.test(value))) element.removeAttribute(attribute.name);
    }
  }
  const root = document.documentElement;
  const viewBox = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const width = Number.parseFloat(root.getAttribute("width") ?? "") || (viewBox?.length === 4 ? viewBox[2]! : 0);
  const height = Number.parseFloat(root.getAttribute("height") ?? "") || (viewBox?.length === 4 ? viewBox[3]! : 0);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new Error("IMAGE_DIMENSIONS_INVALID");
  return { bytes: new TextEncoder().encode(new XMLSerializer().serializeToString(document)), width: Math.round(width), height: Math.round(height) };
}

export type BoardRasterDecoder = (blob: Blob, signal?: AbortSignal) => Promise<{ width: number; height: number; close?: () => void }>;
const MAX_IMAGE_DIMENSION = WHITEBOARD_ASSET_LIMITS.dimension;
const MAX_IMAGE_PIXELS = WHITEBOARD_ASSET_LIMITS.pixels;
const IMAGE_DECODE_TIMEOUT_MS = 15_000;
const IMAGE_FETCH_TIMEOUT_MS = 30_000;

export async function browserRasterDecoder(blob: Blob, signal?: AbortSignal): Promise<{ width: number; height: number; close?: () => void }> {
  if (signal?.aborted) throw new Error("IMAGE_DECODE_ABORTED");
  if (typeof createImageBitmap === "function") {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (action: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
        action();
      };
      const abort = () => finish(() => reject(new Error("IMAGE_DECODE_ABORTED")));
      const timeout = setTimeout(() => finish(() => reject(new Error("IMAGE_DECODE_TIMEOUT"))), IMAGE_DECODE_TIMEOUT_MS);
      signal?.addEventListener("abort", abort, { once: true });
      void createImageBitmap(blob).then((decoded) => {
        if (settled) {
          decoded.close();
          return;
        }
        finish(() => resolve(decoded));
      }, (error) => finish(() => reject(error)));
    });
  }
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob), image = new Image();
    let settled = false;
    const dispose = () => { clearTimeout(timeout); signal?.removeEventListener("abort", abort); image.onload = null; image.onerror = null; image.src = ""; URL.revokeObjectURL(objectUrl); };
    const finish = (action: () => void) => { if (settled) return; settled = true; dispose(); action(); };
    const abort = () => finish(() => reject(new Error("IMAGE_DECODE_ABORTED")));
    const timeout = setTimeout(() => finish(() => reject(new Error("IMAGE_DECODE_TIMEOUT"))), IMAGE_DECODE_TIMEOUT_MS);
    image.onload = () => { const value = { width: image.naturalWidth, height: image.naturalHeight }; finish(() => resolve(value)); };
    image.onerror = () => finish(() => reject(new Error("IMAGE_DECODE_FAILED")));
    signal?.addEventListener("abort", abort, { once: true });
    image.src = objectUrl;
  });
}

function safeDimensions(width: number, height: number): { width: number; height: number } {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_IMAGE_PIXELS) throw new Error("IMAGE_DIMENSIONS_INVALID");
  return { width, height };
}

export interface VerifiedBoardImage {
  bytes: Uint8Array;
  blob: Blob;
  mimeType: BoardImageMime;
  byteSize: number;
  contentDigest: string;
  magicMimeType: BoardImageMime;
  intrinsicWidth: number;
  intrinsicHeight: number;
}

export async function verifyBoardImageBytes(source: Blob, declaredMime: string, decodeRaster: BoardRasterDecoder = browserRasterDecoder, signal?: AbortSignal): Promise<VerifiedBoardImage> {
  if (!IMAGE_MIME.has(declaredMime)) throw new Error("IMAGE_MIME_INVALID");
  let bytes: Uint8Array = await readBoundedBytes(source, MAX_IMAGE_BYTES, signal);
  const mimeType = declaredMime as BoardImageMime;
  const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096))).trimStart();
  const valid = mimeType === "image/png" ? bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    : mimeType === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : mimeType === "image/gif" ? text.startsWith("GIF87a") || text.startsWith("GIF89a")
    : mimeType === "image/webp" ? text.startsWith("RIFF") && text.slice(8, 12) === "WEBP"
    : /^<svg[\s>]/i.test(text) || /^<\?xml[\s\S]*<svg[\s>]/i.test(text);
  if (!valid) throw new Error("IMAGE_MAGIC_INVALID");
  let dimensions: { width: number; height: number };
  if (mimeType === "image/svg+xml") {
    const sanitized = sanitizeSvg(bytes);
    bytes = sanitized.bytes;
    dimensions = safeDimensions(sanitized.width, sanitized.height);
  } else {
    const claimed = mimeType === "image/png" ? pngDimensions(bytes) : mimeType === "image/gif" ? gifDimensions(bytes) : mimeType === "image/jpeg" ? jpegDimensions(bytes) : webpDimensions(bytes);
    if (!claimed) throw new Error("IMAGE_DIMENSIONS_INVALID");
    safeDimensions(claimed.width, claimed.height);
    let decoded: Awaited<ReturnType<BoardRasterDecoder>>;
    try { decoded = await decodeRaster(new Blob([new Uint8Array(bytes)], { type: mimeType }), signal); }
    catch (error) {
      if (error instanceof Error && ["IMAGE_DECODE_ABORTED", "IMAGE_DECODE_TIMEOUT"].includes(error.message)) throw error;
      throw new Error("IMAGE_DECODE_FAILED");
    }
    try {
      dimensions = safeDimensions(decoded.width, decoded.height);
      if (claimed && (claimed.width !== dimensions.width || claimed.height !== dimensions.height)) throw new Error("IMAGE_DIMENSIONS_MISMATCH");
    } finally { decoded.close?.(); }
  }
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error("IMAGE_TOO_LARGE");
  const digestInput = new Uint8Array(bytes).buffer;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", digestInput));
  return { bytes, blob: new Blob([new Uint8Array(bytes)], { type: mimeType }), mimeType, byteSize: bytes.length, contentDigest: `sha256:${[...digest].map(value => value.toString(16).padStart(2, "0")).join("")}`, magicMimeType: mimeType, intrinsicWidth: dimensions.width, intrinsicHeight: dimensions.height };
}

export async function inspectRemoteImageUrl(raw: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<VerifiedBoardImage & { url: string }> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("IMAGE_URL_INVALID"); }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("IMAGE_URL_INVALID");
  const timeoutController = new AbortController();
  const fetchSignal = signal ? AbortSignal.any([signal, timeoutController.signal]) : timeoutController.signal;
  const timeout = setTimeout(() => timeoutController.abort(new Error("IMAGE_FETCH_TIMEOUT")), IMAGE_FETCH_TIMEOUT_MS);
  let response: Response | undefined;
  let bytes: Uint8Array<ArrayBuffer>;
  let mimeType: string;
  try {
    response = await fetcher(url.toString(), {
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      signal: fetchSignal, headers: { Range: `bytes=0-${MAX_IMAGE_BYTES - 1}` },
    });
    if (!response.ok || response.redirected) throw new Error("IMAGE_FETCH_FAILED");
    const parsedRange = response.headers.get("content-range")?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
    if (response.status === 206 && (!parsedRange || Number(parsedRange[1]) !== 0 || Number(parsedRange[2]) >= MAX_IMAGE_BYTES || Number(parsedRange[2]) + 1 !== Number(parsedRange[3]))) throw new Error("IMAGE_RANGE_INVALID");
    const encoding = response.headers.get("content-encoding")?.trim().toLowerCase();
    const comparableLength = !encoding || encoding === "identity";
    const contentLength = Number(parsedRange?.[3] ?? response.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) throw new Error("IMAGE_TOO_LARGE");
    mimeType = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!IMAGE_MIME.has(mimeType)) throw new Error("IMAGE_MIME_INVALID");
    bytes = await readBoundedBytes(response, MAX_IMAGE_BYTES, fetchSignal);
    if (comparableLength && contentLength && bytes.length !== contentLength) throw new Error("IMAGE_SIZE_MISMATCH");
  } catch (error) {
    if (response?.body && !response.bodyUsed) void response.body.cancel().catch(() => {});
    if (timeoutController.signal.aborted && !signal?.aborted) throw timeoutController.signal.reason;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  return { url: url.toString(), ...await verifyBoardImageBytes(new Blob([bytes], { type: mimeType }), mimeType, browserRasterDecoder, signal) };
}
