import { afterEach, expect, it, vi } from "vitest";
import html2canvas from "html2canvas";
import { captureFeedback, screenshotFile } from "@/components/feedback/capture-feedback";

vi.mock("html2canvas", () => ({ default: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(html2canvas).mockReset();
});

function mockDrawing() {
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  return drawImage;
}

function mockPicker() {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  const getDisplayMedia = vi.fn().mockResolvedValue({ getTracks: () => tracks });
  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(1080);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(720);
  return { getDisplayMedia, tracks, play };
}

it("captures one frame at the shared source resolution and releases every track before preview", async () => {
  const { getDisplayMedia, tracks } = mockPicker();
  const drawImage = mockDrawing();
  const frame = await captureFeedback(new AbortController().signal);
  expect(getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false, video: true }));
  expect([frame.width, frame.height]).toEqual([1080, 720]);
  expect(drawImage).toHaveBeenCalledTimes(1);
  expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLVideoElement), 0, 0);
  for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
});

it("does not substitute a page screenshot when the user cancels sharing", async () => {
  const { getDisplayMedia } = mockPicker();
  const declined = new DOMException("Cancelled", "NotAllowedError");
  getDisplayMedia.mockRejectedValue(declined);
  await expect(captureFeedback(new AbortController().signal)).rejects.toBe(declined);
  expect(html2canvas).not.toHaveBeenCalled();
});

it("stops sharing on playback failure", async () => {
  const { play, tracks } = mockPicker();
  play.mockRejectedValue(new Error("Playback failed"));
  await expect(captureFeedback(new AbortController().signal)).rejects.toThrow("Playback failed");
  for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
});

it("releases the stream even when the dialog closes while waiting for the first frame", async () => {
  const { play, tracks } = mockPicker();
  const controller = new AbortController();
  play.mockImplementation(() => {
    controller.abort();
    return new Promise<void>(() => {});
  });
  await expect(captureFeedback(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
});

it("falls back to the visible viewport without password values on devices lacking a picker", async () => {
  vi.stubGlobal("navigator", {});
  const frame = document.createElement("canvas");
  vi.mocked(html2canvas).mockResolvedValue(frame);
  expect(await captureFeedback(new AbortController().signal)).toBe(frame);
  const options = vi.mocked(html2canvas).mock.calls[0]?.[1];
  expect(options).toMatchObject({ width: window.innerWidth, height: window.innerHeight });
  const clone = document.implementation.createHTMLDocument();
  const input = clone.body.appendChild(clone.createElement("input"));
  input.type = "password";
  input.value = "private";
  options?.onclone?.(clone, clone.documentElement);
  expect(input.value).toBe("");
});

it("encodes only the selected pixel rectangle as a PNG attachment", async () => {
  const frame = document.createElement("canvas");
  frame.width = 1200;
  frame.height = 800;
  const drawImage = mockDrawing();
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) => {
    done(new Blob(["png"], { type }));
  });
  const file = await screenshotFile(frame, { x: 0.25, y: 0.1, width: 0.5, height: 0.4 });
  expect(drawImage).toHaveBeenCalledWith(frame, 300, 80, 600, 320, 0, 0, 600, 320);
  expect(encode.mock.contexts[0]).toMatchObject({ width: 600, height: 320 });
  expect(file).toBeInstanceOf(File);
  expect(file.type).toBe("image/png");
});

it("rejects encoding failures instead of attaching an empty file", async () => {
  const frame = document.createElement("canvas");
  vi.spyOn(frame, "toBlob").mockImplementation(done => done(null));
  await expect(screenshotFile(frame, null)).rejects.toThrow();
});
