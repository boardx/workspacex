import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserRasterDecoder,
  inspectRemoteImageUrl,
  readBoundedBytes,
  verifyBoardImageBytes,
} from "@/components/whiteboard/board-content-adapter";

const url = "https://example.com/image.png";
const png = new Uint8Array(24);
png.set([137, 80, 78, 71]);
const header = new DataView(png.buffer);
header.setUint32(16, 2);
header.setUint32(20, 3);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Board image input lifecycle", () => {
  it("does not start reading an already cancelled file", async () => {
    const blob = new Blob([png]);
    const read = vi.spyOn(blob, "arrayBuffer");
    const controller = new AbortController();
    controller.abort();
    await expect(readBoundedBytes(blob, 100, controller.signal)).rejects.toThrow("IMAGE_READ_ABORTED");
    expect(read).not.toHaveBeenCalled();
  });

  it("cancels a pending stream read when the user aborts", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const controller = new AbortController();
    const read = readBoundedBytes(new Response(body), 100, controller.signal);
    controller.abort();
    await Promise.resolve();
    await Promise.resolve();
    expect(cancel).toHaveBeenCalledOnce();
    await expect(read).rejects.toThrow("IMAGE_READ_ABORTED");
  });

  it("releases the stream lock after a successful read", async () => {
    const response = new Response(png);
    expect(await readBoundedBytes(response, 100)).toEqual(png);
    expect(response.body?.locked).toBe(false);
  });

  it("rejects oversized reads even when upstream cleanup stalls", async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream<Uint8Array>({ start(stream) { stream.enqueue(png); }, cancel });
    const read = readBoundedBytes(new Response(body), 10);
    const state = await Promise.race([
      read.then(() => "resolved", (error: Error) => error.message),
      new Promise((resolve) => setTimeout(resolve, 100, "stalled")),
    ]);
    expect(cancel).toHaveBeenCalledOnce();
    expect(state).toBe("IMAGE_TOO_LARGE");
  });

  it("times out bitmap decoding and releases a late bitmap", async () => {
    vi.useFakeTimers();
    let complete!: (bitmap: unknown) => void;
    vi.stubGlobal("createImageBitmap", () => new Promise(resolve => { complete = resolve; }));
    const state = browserRasterDecoder(new Blob([png])).catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await Promise.race([state, Promise.resolve().then(() => "stalled")])).toBe("IMAGE_DECODE_TIMEOUT");
    const close = vi.fn();
    complete({ width: 2, height: 3, close });
    await Promise.resolve();
    expect(close).toHaveBeenCalledOnce();
  });

  it("retains the decoder timeout reason for the upload UI", async () => {
    await expect(verifyBoardImageBytes(new Blob([png]), "image/png", async () => {
      throw new Error("IMAGE_DECODE_TIMEOUT");
    })).rejects.toThrow("IMAGE_DECODE_TIMEOUT");
  });

  it("times out a remote fetch awaiting response headers", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    }));
    const state = inspectRemoteImageUrl(url, fetcher).catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await Promise.race([state, Promise.resolve().then(() => "stalled")])).toBe("IMAGE_FETCH_TIMEOUT");
  });

  it("cancels rejected HTTP response bodies", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status: 503 }));
    await expect(inspectRemoteImageUrl(url, fetcher)).rejects.toThrow("IMAGE_FETCH_FAILED");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("cancels remote response bodies rejected by the advertised size", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, {
      headers: { "content-type": "image/png", "content-length": "90000000" },
    }));
    await expect(inspectRemoteImageUrl(url, fetcher)).rejects.toThrow("IMAGE_TOO_LARGE");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("accepts a browser-decompressed body whose wire length differs from its image length", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 2, height: 3, close() {} }));
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(png, {
      headers: { "content-type": "image/png", "content-length": "10", "content-encoding": "gzip" },
    }));
    await expect(inspectRemoteImageUrl(url, fetcher)).resolves.toMatchObject({ byteSize: 24 });
  });
});
