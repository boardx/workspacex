import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runLocalVisionTrial } from "../lib/local-vision-trial";

const image = "data:image/png;base64,AQID";
let worker: TestWorker;
const decode = vi.fn(async () => undefined);

class TestWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor(readonly url: string, readonly options: WorkerOptions) { worker = this; }
  reply(data: unknown) { this.onmessage?.({ data }); }
}

beforeEach(() => {
  vi.stubGlobal("window", { location: { hostname: "127.0.0.1" } });
  vi.stubGlobal("Worker", TestWorker);
  vi.stubGlobal("Image", class {
    naturalWidth = 10;
    naturalHeight = 10;
    decode = decode;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("local vision trial", () => {
  it.each(["u2netp", "depth-anything-v2-small"])("runs %s in an isolated worker and decodes the PNG", async modelId => {
    const pending = runLocalVisionTrial(modelId, image, new AbortController().signal);
    expect(worker.url).toBe("/local-vision/infer.js");
    expect(worker.options.type).toBe("module");
    expect(worker.postMessage).toHaveBeenCalledWith({ modelId, imageDataUrl: image });
    worker.reply({ modelId, imageUrl: image });
    await expect(pending).resolves.toEqual({ imageUrl: image });
    expect(decode).toHaveBeenCalledOnce();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("never accepts a wrong model, undecodable result, external URL or empty OCR output", async () => {
    const { signal } = new AbortController();
    const wrong = runLocalVisionTrial("u2netp", image, signal);
    worker.reply({ modelId: "depth-anything-v2-small", imageUrl: image });
    await expect(wrong).rejects.toThrow("VISION_FAILED");

    const external = runLocalVisionTrial("u2netp", image, signal);
    worker.reply({ modelId: "u2netp", imageUrl: "https://example.invalid/a.png" });
    await expect(external).rejects.toThrow("VISION_FAILED");
    expect(decode).not.toHaveBeenCalled();

    const invalid = runLocalVisionTrial("u2netp", image, signal);
    decode.mockRejectedValueOnce(new Error("invalid PNG"));
    worker.reply({ modelId: "u2netp", imageUrl: image });
    await expect(invalid).rejects.toThrow("VISION_FAILED");

    const empty = runLocalVisionTrial("pp-ocrv5-mobile", image, signal);
    worker.reply({ modelId: "pp-ocrv5-mobile", text: " " });
    await expect(empty).rejects.toThrow("VISION_NO_TEXT");
  });

  it("returns OCR output and preserves missing-model errors", async () => {
    const modelId = "pp-ocrv5-mobile";
    const { signal } = new AbortController();
    const success = runLocalVisionTrial(modelId, image, signal);
    worker.reply({ modelId, text: " 试运行 " });
    await expect(success).resolves.toEqual({ text: "试运行" });
    const failure = runLocalVisionTrial(modelId, image, signal);
    worker.reply({ modelId, error: "VISION_NOT_INSTALLED" });
    await expect(failure).rejects.toThrow("VISION_NOT_INSTALLED");
  });

  it("terminates synchronous inference on cancellation and timeout", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const cancelled = runLocalVisionTrial("u2netp", image, controller.signal);
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.terminate).toHaveBeenCalledOnce();
    const timeout = runLocalVisionTrial("u2netp", image, new AbortController().signal);
    vi.runAllTimers();
    await expect(timeout).rejects.toThrow("VISION_TIMEOUT");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("rejects non-local runtimes, arbitrary model names and unsupported inputs", async () => {
    const { signal } = new AbortController();
    await expect(runLocalVisionTrial("../config", image, signal)).rejects.toThrow("VISION_FAILED");
    await expect(runLocalVisionTrial("u2netp", "/etc/files", signal)).rejects.toThrow("VISION_INPUT");
    vi.stubGlobal("window", { location: { hostname: "remote.invalid" } });
    await expect(runLocalVisionTrial("u2netp", image, signal)).rejects.toThrow("VISION_OFFLINE");
  });
});

describe("PP-OCRv5 post-processing", () => {
  const ocr = () => vi.importActual<{
    decodeLine(output: { dims: number[]; data: number[] }, dict: string[]): string;
    textRegions(scores: Float32Array, width: number, height: number): { x: number; y: number; w: number; h: number }[];
  }>("../public/local-vision/ocr.js");

  it("keeps characters repeated across CTC blanks and rejects inconsistent dictionary sizes", async () => {
    const { decodeLine } = await ocr();
    const output = {
      dims: [1, 5, 3],
      data: [0, 1, 0,  0, 1, 0,  1, 0, 0,  0, 1, 0,  0, 0, 1],
    };
    expect(decodeLine(output, ["", "试", "用"])).toBe("试试用");
    expect(() => decodeLine(output, ["", "试"])).toThrow("VISION_FAILED");
  });

  it("rejects weak detections and clips expanded regions to the source", async () => {
    const { textRegions } = await ocr();
    const map = new Float32Array(100).fill(0.31);
    expect(textRegions(map, 10, 10)).toEqual([]);
    map.fill(0);
    for (let y = 0; y < 4; y++) map.fill(0.9, y * 10, y * 10 + 6);
    expect(textRegions(map, 10, 10)).toEqual([{ x: 0, y: 0, w: 8, h: 6 }]);
    expect(() => textRegions(map, 10, 11)).toThrow("VISION_FAILED");
  });
});
