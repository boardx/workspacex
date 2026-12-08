import { WhiteboardAssetMetadata } from '@repo/contracts/whiteboard-asset';
import { apiUrl,getStoredSessionToken } from '@/lib/api-client';
import { readBoundedBytes } from './board-content-adapter';
import type { CanonicalContentObject } from "@repo/whiteboard-core";

export type BoardImageMime = Extract<CanonicalContentObject, { type: "image" }>["mimeType"];

export interface BoardSessionImageAsset {
  assetId: string;
  objectUrl: string;
  blob: Blob;
  mimeType: BoardImageMime;
  byteSize: number;
  contentDigest: string;
  intrinsicWidth: number;
  intrinsicHeight: number;
}

const assets = new Map<string, BoardSessionImageAsset>();
const MAX_SESSION_IMAGE_BYTES = 200 * 1024 * 1024;
let retainedBytes = 0;

/** Bytes live only in this browser session. The canonical document stores the opaque handle and verified metadata. */
export function registerBoardSessionImageAsset(input: Omit<BoardSessionImageAsset, "assetId" | "objectUrl">): BoardSessionImageAsset {
  if (input.byteSize !== input.blob.size) throw new Error("SESSION_ASSET_SIZE_MISMATCH");
  if (retainedBytes + input.byteSize > MAX_SESSION_IMAGE_BYTES) throw new Error("SESSION_ASSET_CAPACITY_EXCEEDED");
  const assetId = `local-session-${crypto.randomUUID()}`;
  const asset = { ...input, assetId, objectUrl: URL.createObjectURL(input.blob) };
  assets.set(assetId, asset);
  retainedBytes += input.byteSize;
  return asset;
}

export function getBoardSessionImageAsset(assetId: string | null | undefined): BoardSessionImageAsset | undefined {
  return assetId ? assets.get(assetId) : undefined;
}

export function revokeBoardSessionImageAsset(assetId: string): void {
  const asset = assets.get(assetId);
  if (!asset) return;
  URL.revokeObjectURL(asset.objectUrl);
  assets.delete(assetId);
  retainedBytes = Math.max(0, retainedBytes - asset.byteSize);
}

function checkAssetMetadata(actual: WhiteboardAssetMetadata, expected: WhiteboardAssetMetadata) {
  if (actual.contentDigest !== expected.contentDigest || actual.byteSize !== expected.byteSize ||
      actual.mimeType !== expected.mimeType || actual.magicMimeType !== expected.magicMimeType ||
      actual.intrinsicWidth !== expected.intrinsicWidth || actual.intrinsicHeight !== expected.intrinsicHeight) {
    throw new Error("IMAGE_ASSET_INTEGRITY");
  }
}

const ASSET_TRANSFER_TIMEOUT_MS = 30_000;

type PendingDownload = {
  metadata: WhiteboardAssetMetadata;
  controller: AbortController;
  promise: Promise<BoardSessionImageAsset>;
  subscribers: number;
};

/** A mounted board owns its URLs. Handles never share a cache across boards/users. */
export class BoardDurableImageSession {
  private readonly cache = new Map<string, BoardSessionImageAsset & WhiteboardAssetMetadata>();
  private readonly pending = new Map<string, PendingDownload>();
  private readonly controller = new AbortController();
  private bytes = 0;

  constructor(private readonly boardId: string, private readonly changed: () => void, private readonly fetcher: typeof fetch = (...args) => globalThis.fetch(...args)) {}

  get(assetId: string | null | undefined) {
    return assetId ? this.cache.get(assetId) : undefined;
  }

  private checkOpen(signal?: AbortSignal) {
    if (this.controller.signal.aborted || signal?.aborted) throw new Error("IMAGE_SESSION_CLOSED");
  }

  private async request(path: string, init: RequestInit) {
    this.checkOpen(init.signal ?? undefined);
    const token = getStoredSessionToken();
    if (!token) throw new Error("IMAGE_ACCESS_DENIED");
    const response = await this.fetcher(apiUrl(`/whiteboards/${encodeURIComponent(this.boardId)}/assets${path}`), {
      ...init, credentials: "include", cache: "no-store", redirect: "error",
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
    if (!response.ok || init.signal?.aborted) {
      void response.body?.cancel().catch(() => {});
      this.checkOpen(init.signal ?? undefined);
      if ([401, 403, 404].includes(response.status)) {
        this.dispose();
        throw new Error("IMAGE_ACCESS_DENIED");
      }
      if (response.status === 429) throw new Error("IMAGE_ASSET_RATE_LIMITED");
      if (response.status === 413) throw new Error("IMAGE_TOO_LARGE");
      if (response.status === 400 && init.method === "POST") throw new Error("IMAGE_DECODE_FAILED");
      throw new Error("IMAGE_ASSET_UNAVAILABLE");
    }
    return response;
  }

  private async transfer<T>(signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    this.checkOpen(signal);
    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), ASSET_TRANSFER_TIMEOUT_MS);
    const transferSignal = AbortSignal.any([this.controller.signal, timeoutController.signal, ...(signal ? [signal] : [])]);
    try {
      return await run(transferSignal);
    } catch (error) {
      if (timeoutController.signal.aborted && !signal?.aborted && !this.controller.signal.aborted) throw new Error("IMAGE_ASSET_TIMEOUT");
      if (signal?.aborted) throw new Error("IMAGE_SESSION_CLOSED");
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async upload(blob: Blob, fileName: string, signal?: AbortSignal) {
    const body = new FormData();
    body.append("file", blob, fileName);
    const metadata = await this.transfer(signal, async transferSignal => {
      const response = await this.request("", { method: "POST", body, signal: transferSignal });
      try {
        const receipt = await readBoundedBytes(response, 16 * 1024, transferSignal);
        return WhiteboardAssetMetadata.parse(JSON.parse(new TextDecoder().decode(receipt)));
      } catch {
        this.checkOpen(transferSignal);
        throw new Error("IMAGE_ASSET_INTEGRITY");
      }
    });
    await this.ensure(metadata, signal);
    return metadata;
  }

  async ensure(input: WhiteboardAssetMetadata, signal?: AbortSignal): Promise<BoardSessionImageAsset> {
    this.checkOpen(signal);
    const metadata = WhiteboardAssetMetadata.parse(input);
    const cached = this.cache.get(metadata.assetId);
    if (cached) {
      checkAssetMetadata(cached, metadata);
      return cached;
    }

    const pending = this.pending.get(metadata.assetId);
    if (pending) {
      checkAssetMetadata(pending.metadata, metadata);
      return this.subscribe(pending, signal);
    }

    const controller = new AbortController();
    const promise = this.transfer(controller.signal, transferSignal => this.download(metadata, transferSignal));
    const entry = { metadata, promise, controller, subscribers: 0 };
    this.pending.set(metadata.assetId, entry);
    const clear = () => {
      if (this.pending.get(metadata.assetId) === entry) this.pending.delete(metadata.assetId);
    };
    void promise.then(clear, clear);
    return this.subscribe(entry, signal);
  }

  private subscribe(entry: PendingDownload, signal?: AbortSignal): Promise<BoardSessionImageAsset> {
    if (!signal) {
      entry.subscribers++;
      return entry.promise;
    }
    entry.subscribers++;
    return new Promise((resolve, reject) => {
      const finish = () => {
        signal.removeEventListener("abort", abort);
        entry.subscribers--;
      };
      const abort = () => {
        finish();
        if (!entry.subscribers && this.pending.get(entry.metadata.assetId) === entry) {
          this.pending.delete(entry.metadata.assetId);
          entry.controller.abort();
        }
        reject(new Error("IMAGE_SESSION_CLOSED"));
      };
      signal.addEventListener("abort", abort, { once: true });
      void entry.promise.then(asset => {
        if (signal.aborted) return;
        finish();
        resolve(asset);
      }, error => {
        if (signal.aborted) return;
        finish();
        reject(error);
      });
    });
  }

  private async download(metadata: WhiteboardAssetMetadata, signal: AbortSignal) {
    const response = await this.request(`/${encodeURIComponent(metadata.assetId)}/content`, { signal });
    const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (mime !== metadata.mimeType) {
      void response.body?.cancel().catch(() => {});
      throw new Error("IMAGE_ASSET_INTEGRITY");
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = await readBoundedBytes(response, metadata.byteSize, signal);
    } catch (error) {
      this.checkOpen(signal);
      if (error instanceof Error && error.message === "IMAGE_TOO_LARGE") throw new Error("IMAGE_ASSET_INTEGRITY");
      throw error;
    }
    if (bytes.byteLength !== metadata.byteSize) throw new Error("IMAGE_ASSET_INTEGRITY");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const contentDigest = `sha256:${Array.from(digest, value => value.toString(16).padStart(2, "0")).join("")}`;
    this.checkOpen(signal);
    if (contentDigest !== metadata.contentDigest) throw new Error("IMAGE_ASSET_INTEGRITY");
    if (this.bytes + bytes.byteLength > MAX_SESSION_IMAGE_BYTES) throw new Error("SESSION_ASSET_CAPACITY_EXCEEDED");
    const blob = new Blob([bytes], { type: metadata.mimeType });
    const asset = { ...metadata, blob, objectUrl: URL.createObjectURL(blob) };
    this.bytes += bytes.byteLength;
    this.cache.set(metadata.assetId, asset);
    this.changed();
    return asset;
  }

  dispose() {
    if (this.controller.signal.aborted) return;
    this.controller.abort();
    for (const asset of this.cache.values()) URL.revokeObjectURL(asset.objectUrl);
    this.cache.clear();
    this.bytes = 0;
    this.changed();
  }
}

export function durableBoardImageMetadata(content: CanonicalContentObject | null | undefined): WhiteboardAssetMetadata | null {
  if(content?.type!=='image'||content.status!=='ready'||content.persistence==='local-session')return null;
  const {assetId,mimeType,magicMimeType,byteSize,contentDigest,intrinsicWidth,intrinsicHeight}=content;
  const result=WhiteboardAssetMetadata.safeParse({assetId,mimeType,magicMimeType,byteSize,contentDigest,intrinsicWidth,intrinsicHeight,persistence:'durable'});
  return result.success?result.data:null;
}
