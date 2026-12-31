import { afterEach, expect, it, vi } from "vitest";
import html2canvas from "html2canvas";
import { captureFeedback } from "@/components/feedback/capture-feedback";

vi.mock("html2canvas", () => ({ default: vi.fn() }));

const area = { x: 12, y: 24, width: 320, height: 180 };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(html2canvas).mockReset();
});

function mockCanvas(blob: Blob | null = new Blob(["png"], { type: "image/png" })) {
  const canvas = document.createElement("canvas");
  vi.mocked(html2canvas).mockResolvedValue(canvas);
  return vi.spyOn(canvas, "toBlob").mockImplementation(done => done(blob));
}

it("renders the selected page rectangle once, accounting for scroll without asking to share the screen", async () => {
  const getDisplayMedia = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
  vi.stubGlobal("scrollX", 100);
  vi.stubGlobal("scrollY", 250);
  vi.stubGlobal("devicePixelRatio", 3);
  const encode = mockCanvas();

  const file = await captureFeedback(area, new AbortController().signal);

  expect(getDisplayMedia).not.toHaveBeenCalled();
  expect(html2canvas).toHaveBeenCalledTimes(1);
  expect(html2canvas).toHaveBeenCalledWith(document.documentElement, expect.objectContaining({
    x: 112, y: 274, width: 320, height: 180, scale: 2,
  }));
  expect(encode).toHaveBeenCalledTimes(1);
  expect(encode).toHaveBeenCalledWith(expect.any(Function), "image/png");
  expect(file).toBeInstanceOf(File);
  expect(file.type).toBe("image/png");
  expect(file.size).toBeGreaterThan(0);
});

it("clears password fields in the rendering clone", async () => {
  mockCanvas();
  await captureFeedback(area, new AbortController().signal);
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
    await expect(captureFeedback(area, new AbortController().signal)).rejects.toThrow("Render failed");
    expect(frame.isConnected).toBe(false);
    expect(other.isConnected).toBe(true);
  } finally {
    frame.remove();
    other.remove();
  }
});

it("never renders empty or cancelled selections", async () => {
  const controller = new AbortController();
  await expect(captureFeedback({ ...area, width: 0 }, controller.signal)).rejects.toThrow();
  await expect(captureFeedback({ ...area, height: -1 }, controller.signal)).rejects.toThrow();
  controller.abort();
  await expect(captureFeedback(area, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(html2canvas).not.toHaveBeenCalled();
});

it("discards a screenshot cancelled while the PNG is being encoded", async () => {
  const controller = new AbortController();
  mockCanvas().mockImplementation(done => {
    controller.abort();
    done(new Blob(["png"], { type: "image/png" }));
  });
  await expect(captureFeedback(area, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
});

it.each([null, new Blob([])])("rejects unusable PNG output (%s) instead of attaching an empty file", async blob => {
  mockCanvas(blob);
  await expect(captureFeedback(area, new AbortController().signal)).rejects.toThrow();
});
