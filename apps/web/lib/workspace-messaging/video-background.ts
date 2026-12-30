"use client";

export type VideoBackground = { kind: "none" } | { kind: "blur" } | { kind: "image"; file: File };
export type BackgroundVideo = { track: MediaStreamTrack; stop(): void };

const unavailable = "无法启用视频背景，请检查浏览器支持或稍后重试。";
const aborted = () => new DOMException("已取消设置视频背景", "AbortError");

async function decodeImage(file: File): Promise<ImageBitmap> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 8 * 1024 * 1024)
    throw new Error("请选择 8 MB 以内的 JPG、PNG 或 WebP 图片。");
  if (typeof createImageBitmap !== "function") throw new Error(unavailable);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("无法读取背景图片，请换一张图片。");
  });
  if (bitmap.width * bitmap.height > 24_000_000 || Math.max(bitmap.width, bitmap.height) > 8192) {
    bitmap.close();
    throw new Error("背景图片分辨率过高，请缩小图片后再试。");
  }
  return bitmap;
}

export async function validateBackgroundImage(file: File) {
  (await decodeImage(file)).close();
}

interface WorkerReply {
  ready?: boolean;
  result?: ImageBitmap;
}

/**
 * Caller owns the camera and decides when to replace it. Never expose the
 * capture canvas until the first composited frame is ready. A later processor
 * failure ends this output track rather than falling back to the raw camera.
 */
export async function createVideoBackground(
  source: MediaStreamTrack,
  effect: Exclude<VideoBackground, { kind: "none" }>,
  signal?: AbortSignal,
): Promise<BackgroundVideo> {
  if (signal?.aborted) throw aborted();
  if (source.kind !== "video" || source.readyState !== "live") throw new Error("摄像头已关闭。");
  const output = document.createElement("canvas");
  const context = output.getContext("2d", { alpha: false });
  if (!context || !output.captureStream || typeof Worker !== "function" ||
      typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function") throw new Error(unavailable);

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const worker = new Worker("/meeting-background/segmenter.js");
  return new Promise((resolve, reject) => {
    let stopped = false;
    let track: MediaStreamTrack | undefined;
    let nextFrame: number;
    let timeout: number;
    let sampled = 0;

    function stop() {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timeout);
      window.clearTimeout(nextFrame);
      source.removeEventListener("ended", fail);
      signal?.removeEventListener("abort", cancel);
      worker.terminate();
      video.pause();
      video.srcObject = null;
      track?.stop();
    }

    function cancel() {
      stop();
      reject(aborted());
    }

    function fail() {
      if (stopped) return;
      stop();
      // MediaStreamTrack.stop() deliberately doesn't fire the ended event.
      if (track) track.dispatchEvent(new Event("ended"));
      else reject(new Error(unavailable));
    }

    async function sample() {
      if (stopped) return;
      if (source.readyState === "ended") return fail();
      if (track?.readyState === "ended") return stop();
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        nextFrame = window.setTimeout(sample, 80);
        return;
      }
      try {
        sampled = performance.now();
        const frame = await createImageBitmap(video);
        if (stopped) frame.close();
        else worker.postMessage({ frame }, [frame]);
      } catch {
        fail();
      }
    }

    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      const { result } = data;
      if (stopped) return result?.close();
      if (data.ready) return void sample();
      if (!result) return fail();
      try {
        if (output.width !== result.width) output.width = result.width;
        if (output.height !== result.height) output.height = result.height;
        context.drawImage(result, 0, 0);
        if (!track) {
          track = output.captureStream().getVideoTracks()[0];
          if (!track) return fail();
          signal?.removeEventListener("abort", cancel);
          window.clearTimeout(timeout);
          resolve({ track, stop });
        }
        // One frame in flight. Skip queued camera frames on slower devices.
        nextFrame = window.setTimeout(sample, Math.max(0, 1000 / 24 - (performance.now() - sampled)));
      } catch {
        fail();
      } finally {
        result.close();
      }
    };

    source.addEventListener("ended", fail);
    signal?.addEventListener("abort", cancel);
    timeout = window.setTimeout(fail, 30_000);
    async function initialize() {
      const background = effect.kind === "image" ? await decodeImage(effect.file) : null;
      if (stopped) return background?.close();
      worker.postMessage({ background }, background ? [background] : []);
      video.srcObject = new MediaStream([source]);
      await video.play();
    }
    void initialize().catch((error: unknown) => {
      if (stopped) return;
      stop();
      reject(error instanceof Error && !(error instanceof DOMException) ? error : new Error(unavailable));
    });
  });
}
