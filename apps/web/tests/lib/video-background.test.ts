import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createVideoBackground, validateBackgroundImage } from "@/lib/workspace-messaging/video-background";

function track() {
  return Object.assign(new EventTarget(), {
    kind: "video", readyState: "live", stop: vi.fn(),
  }) as unknown as MediaStreamTrack;
}

function bitmap(width = 640, height = 360) {
  return { width, height, close: vi.fn() };
}

function setup() {
  const camera = track();
  const output = track();
  const drawImage = vi.fn();
  const canvas = {
    width: 0, height: 0, getContext: () => ({ drawImage }),
    captureStream: vi.fn(() => ({ getVideoTracks: () => [output] })),
  };
  const video = {
    videoWidth: 640, videoHeight: 360, readyState: 4, play: vi.fn(async () => {}), pause: vi.fn(), srcObject: null,
  };
  const worker = {
    onmessage: vi.fn(), postMessage: vi.fn(), terminate: vi.fn(),
    reply(data: unknown) { this.onmessage({ data }); },
  };
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", { createElement: (name: string) => name === "video" ? video : canvas });
  vi.stubGlobal("Worker", class { constructor() { return worker; } });
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("MediaStream", class {});
  const decode = vi.fn(async (_source: unknown) => bitmap());
  vi.stubGlobal("createImageBitmap", decode);
  return { camera, output, video, canvas, worker, decode, drawImage };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("只输出处理后的帧，较慢的模型不会积压帧，分辨率随输入变化", async () => {
  const { camera, output, video, canvas, worker, decode, drawImage } = setup();
  const call = createVideoBackground(camera, { kind: "blur" });
  worker.reply({ ready: true });
  await vi.advanceTimersByTimeAsync(1000);
  expect(decode).toHaveBeenCalledOnce();
  expect(canvas.captureStream).not.toHaveBeenCalled();
  const result = bitmap();
  worker.reply({ result });
  const processor = await call;
  expect(processor.track).toBe(output);
  expect(drawImage).toHaveBeenCalledWith(result, 0, 0);
  expect(result.close).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(200);
  expect(decode).toHaveBeenCalledTimes(2);
  worker.reply({ result: bitmap(1280, 720) });
  expect([canvas.width, canvas.height]).toEqual([1280, 720]);
  processor.stop();
  processor.stop();
  expect(output.stop).toHaveBeenCalledOnce();
  expect(camera.stop).not.toHaveBeenCalled();
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(video.srcObject).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["source", "worker"])("激活后 %s 出错时通知输出结束，禁止自动切回原摄像头", async (cause) => {
  const { camera, output, worker } = setup();
  const call = createVideoBackground(camera, { kind: "blur" });
  worker.reply({ result: bitmap() });
  const ended = vi.fn();
  (await call).track.addEventListener("ended", ended);
  if (cause === "source") camera.dispatchEvent(new Event("ended"));
  else worker.reply({ failed: true });
  expect(ended).toHaveBeenCalledOnce();
  expect(output.stop).toHaveBeenCalledOnce();
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it("取消图片加载时释放晚到的位图，不上传也不输出", async () => {
  const { worker, camera, decode, canvas } = setup();
  const abort = new AbortController();
  const image = bitmap();
  decode.mockResolvedValueOnce(image);
  const file = new File(["image"], "local.png", { type: "image/png" });
  const call = createVideoBackground(camera, { kind: "image", file }, abort.signal);
  abort.abort();
  await expect(call).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(0);
  expect(image.close).toHaveBeenCalledOnce();
  expect(canvas.captureStream).not.toHaveBeenCalled();
  expect(worker.postMessage).not.toHaveBeenCalled();
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it("模型初始化超时会释放预览和处理器", async () => {
  const { camera, worker, video, canvas } = setup();
  const call = createVideoBackground(camera, { kind: "blur" });
  const error = expect(call).rejects.toThrow("无法启用视频背景");
  await vi.advanceTimersByTimeAsync(30_000);
  await error;
  expect(canvas.captureStream).not.toHaveBeenCalled();
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(video.srcObject).toBeNull();
});

it("拒绝不支持的图片格式、超限和损坏图片，释放预读图像", async () => {
  const { decode } = setup();
  const valid = new File(["image"], "custom.webp", { type: "image/webp" });
  await expect(validateBackgroundImage(new File(["<svg>"], "test.svg", { type: "image/svg+xml" }))).rejects.toThrow("8 MB");
  await expect(validateBackgroundImage({ type: "image/png", size: 8 * 1024 * 1024 + 1 } as File)).rejects.toThrow("8 MB");
  expect(decode).not.toHaveBeenCalled();
  decode.mockRejectedValueOnce(new DOMException());
  await expect(validateBackgroundImage(valid)).rejects.toThrow("无法读取");
  const large = bitmap(6000, 5000);
  const image = bitmap();
  decode.mockResolvedValueOnce(large).mockResolvedValueOnce(image);
  await expect(validateBackgroundImage(valid)).rejects.toThrow("分辨率");
  await validateBackgroundImage(valid);
  expect(large.close).toHaveBeenCalledOnce();
  expect(image.close).toHaveBeenCalledOnce();
});
