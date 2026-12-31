import { afterEach, expect, it, vi } from "vitest";
import html2canvas from "html2canvas";
import { captureFeedback, drawSelection, freezeFeedback } from "@/components/feedback/capture-feedback";
import type { Mark } from "@/components/feedback/snip-marks";

vi.mock("html2canvas", () => ({ default: vi.fn() }));

const area = { x: 12, y: 24, width: 320, height: 180 };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(html2canvas).mockReset();
});

function mockCanvas(blob: Blob | null = new Blob(["png"], { type: "image/png" })) {
  const source = document.createElement("canvas");
  vi.mocked(html2canvas).mockResolvedValue(source);
  const ctx = {
    getImageData: vi.fn(),
    setTransform: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(),
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), stroke: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(done => done(blob));
  return { source, ctx, encode };
}

it("freezes one scrolled viewport and paints the same annotated crop in preview and PNG", async () => {
  const getDisplayMedia = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
  vi.stubGlobal("scrollX", 100);
  vi.stubGlobal("scrollY", 250);
  vi.stubGlobal("devicePixelRatio", 3);
  const { source, ctx, encode } = mockCanvas();
  const { signal } = new AbortController();
  const frame = await freezeFeedback(signal);
  expect(frame.source).toBe(source);
  expect(frame.scale).toBe(2);
  expect(html2canvas).toHaveBeenCalledWith(document.documentElement, expect.objectContaining({
    x: 100, y: 250, width: window.innerWidth, height: window.innerHeight, scale: 2, useCORS: true,
  }));

  // A scroll or zoom after freezing must not shift the crop or the annotation.
  vi.stubGlobal("scrollY", 0);
  vi.stubGlobal("devicePixelRatio", 1);
  const marks: Mark[] = [{
    tool: "rect", size: 2, color: "red", points: [{ x: 32, y: 40 }, { x: 82, y: 60 }],
  }];
  const preview = document.createElement("canvas");
  drawSelection(preview, area, frame, marks);
  expect(preview).toMatchObject({ width: 640, height: 360 });
  expect(encode).not.toHaveBeenCalled();
  const file = await captureFeedback(area, signal, frame, marks);

  expect(getDisplayMedia).not.toHaveBeenCalled();
  expect(html2canvas).toHaveBeenCalledTimes(1);
  for (const n of [1, 2]) {
    expect(ctx.clearRect).toHaveBeenNthCalledWith(n, 0, 0, 640, 360);
    expect(ctx.drawImage).toHaveBeenNthCalledWith(n, source, 24, 48, 640, 360, 0, 0, 640, 360);
    expect(ctx.setTransform).toHaveBeenNthCalledWith(n * 2, 2, 0, 0, 2, -24, -48);
    expect(ctx.rect).toHaveBeenNthCalledWith(n, 32, 40, 50, 20);
    expect(ctx.drawImage.mock.invocationCallOrder[n - 1]).toBeLessThan(ctx.stroke.mock.invocationCallOrder[n - 1]!);
  }
  expect(ctx.stroke.mock.invocationCallOrder[1]).toBeLessThan(encode.mock.invocationCallOrder[0]!);
  expect(encode).toHaveBeenCalledTimes(1);
  expect(encode).toHaveBeenCalledWith(expect.any(Function), "image/png");
  expect(encode.mock.contexts[0]).toMatchObject({ width: 640, height: 360 });
  expect(encode.mock.contexts[0]).not.toBe(source);
  expect(file).toBeInstanceOf(File);
  expect(file.type).toBe("image/png");
  expect(file.size).toBeGreaterThan(0);
});

it("rounds crop edges consistently at fractional device scale, including one-pixel selections", async () => {
  vi.stubGlobal("devicePixelRatio", 1.25);
  const { source, ctx } = mockCanvas();
  const frame = await freezeFeedback(new AbortController().signal);
  const preview = document.createElement("canvas");
  drawSelection(preview, { x: 3, y: 7, width: 1, height: 1 }, frame, []);
  expect(ctx.drawImage).toHaveBeenCalledWith(source, 3, 8, 2, 2, 0, 0, 2, 2);
  expect(ctx.setTransform).toHaveBeenLastCalledWith(1.25, 0, 0, 1.25, -3, -8);
});

it("rejects a redirected cross-origin image before the magnifier can read the frame", async () => {
  const { ctx } = mockCanvas();
  ctx.getImageData.mockImplementation(() => { throw new DOMException("Tainted", "SecurityError"); });
  await expect(freezeFeedback(new AbortController().signal)).rejects.toMatchObject({ name: "SecurityError" });
});

it("clears password fields in the rendering clone", async () => {
  mockCanvas();
  await freezeFeedback(new AbortController().signal);
  const options = vi.mocked(html2canvas).mock.calls[0]?.[1];
  const clone = document.implementation.createHTMLDocument();
  const input = clone.body.appendChild(clone.createElement("input"));
  input.type = "password";
  input.value = "private";
  options?.onclone?.(clone, clone.documentElement);
  expect(input.value).toBe("");
});

it("removes only its own temporary frame when rendering fails", async () => {
  const other = document.body.appendChild(document.createElement("iframe"));
  const frame = document.body.appendChild(document.createElement("iframe"));
  try {
    vi.mocked(html2canvas).mockImplementationOnce(async (_, options) => {
      const clone = frame.contentDocument!;
      await options?.onclone?.(clone, clone.documentElement);
      throw new Error("Render failed");
    });
    await expect(freezeFeedback(new AbortController().signal)).rejects.toThrow("Render failed");
    expect(frame.isConnected).toBe(false);
    expect(other.isConnected).toBe(true);
  } finally {
    frame.remove();
    other.remove();
  }
});

it("cancels before freeze and ignores a late frame after cancellation", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(freezeFeedback(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(html2canvas).not.toHaveBeenCalled();

  const pending = new AbortController();
  vi.mocked(html2canvas).mockImplementationOnce(async () => {
    pending.abort();
    return document.createElement("canvas");
  });
  await expect(freezeFeedback(pending.signal)).rejects.toMatchObject({ name: "AbortError" });
});

it("never draws or encodes empty or cancelled selections", async () => {
  const { ctx, encode } = mockCanvas();
  const controller = new AbortController();
  const frame = await freezeFeedback(controller.signal);
  await expect(captureFeedback({ ...area, width: 0 }, controller.signal, frame, [])).rejects.toThrow("Empty selection");
  await expect(captureFeedback({ ...area, height: -1 }, controller.signal, frame, [])).rejects.toThrow("Empty selection");
  controller.abort();
  await expect(captureFeedback(area, controller.signal, frame, [])).rejects.toMatchObject({ name: "AbortError" });
  expect(ctx.drawImage).not.toHaveBeenCalled();
  expect(encode).not.toHaveBeenCalled();
});

it("discards a screenshot cancelled while the PNG is being encoded", async () => {
  const controller = new AbortController();
  const { encode } = mockCanvas();
  const frame = await freezeFeedback(controller.signal);
  encode.mockImplementation(done => {
    controller.abort();
    done(new Blob(["png"], { type: "image/png" }));
  });
  await expect(captureFeedback(area, controller.signal, frame, [])).rejects.toMatchObject({ name: "AbortError" });
});

it.each([null, new Blob([])])("rejects unusable PNG output (%s) instead of attaching an empty file", async blob => {
  mockCanvas(blob);
  const { signal } = new AbortController();
  const frame = await freezeFeedback(signal);
  await expect(captureFeedback(area, signal, frame, [])).rejects.toThrow("Could not encode screenshot");
});
