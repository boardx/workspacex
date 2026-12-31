import { cameraQuality, captureMeetingTrack, type CameraQuality } from "./meeting-capture";
import { mediaCaptureError } from "./meeting-device-error";
import { createVideoBackground, validateBackgroundImage, type VideoBackground, type BackgroundVideo } from "./video-background";

interface CameraState {
  source?: MediaStreamTrack;
  /** The only camera track eligible for preview, local tiles and WebRTC senders. */
  track?: MediaStreamTrack;
  background: VideoBackground;
  pending?: "camera" | "background";
  error?: string;
  warning?: string;
}

const unavailable = "背景处理失败，已关闭摄像头。请重试或选择原画。";

/** One capture owner from the private preview through the end of the call. */
export class MeetingCamera {
  private state: CameraState = { background: { kind: "none" } };
  private listeners = new Set<() => void>();
  private request?: AbortController;
  private processor?: BackgroundVideo;
  private taken = false;
  private quality: CameraQuality = "hd";

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private patch(update: Partial<CameraState>) {
    this.state = { ...this.state, ...update };
    this.listeners.forEach((listener) => listener());
  }

  // The preview owns both the source and processor until a call has actually
  // attached. A failed join can therefore be retried without reacquiring video.
  takeOver(initial?: MediaStreamTrack) {
    this.taken = true;
    if (initial) {
      if (this.state.source || this.state.background.kind !== "none") initial.stop();
      else this.commit({ kind: "none" }, initial);
    }
    if (this.state.source) this.quality = cameraQuality(this.state.source);
  }

  failTracking(track: MediaStreamTrack) {
    if (track === this.state.source) {
      this.commit(this.state.background, undefined, undefined, "表情捕捉不可用，已关闭摄像头，发言时使用语音驱动。");
    }
  }

  releasePreview() {
    if (!this.taken) this.close();
  }

  cancel() {
    this.request?.abort();
    this.request = undefined;
    this.patch({ pending: undefined });
  }

  close() {
    this.cancel();
    this.commit({ kind: "none" });
  }

  private commit(background: VideoBackground, source?: MediaStreamTrack, processor?: BackgroundVideo, error?: string) {
    const previous = this.state.source;
    const output = this.state.track;
    output?.removeEventListener("ended", this.ended);
    this.processor?.stop();
    if (source !== previous) previous?.stop();
    this.processor = processor;
    const track = processor?.track ?? source;
    track?.addEventListener("ended", this.ended, { once: true });
    this.patch({ source, track, background, error, warning: undefined, pending: undefined });
  }

  private ended = () => {
    const error = this.processor && this.state.source?.readyState === "live"
      ? unavailable
      : "摄像头已断开，请重新连接或选择其他设备。";
    // An unplugged source must not prevent an in-flight replacement.
    const pending = this.state.pending;
    this.commit(this.state.background, undefined, undefined, error);
    if (pending) this.patch({ pending });
  };

  private begin(pending: CameraState["pending"]) {
    this.request = new AbortController();
    this.patch({ pending, warning: undefined, error: undefined });
    return this.request.signal;
  }

  async setCamera(enabled: boolean, deviceId?: string, quality = this.quality) {
    if (!enabled) {
      this.request?.abort();
      this.commit(this.state.background);
      return;
    }
    if (this.state.pending || (this.state.source && !deviceId)) return;
    const { background } = this.state;
    const signal = this.begin("camera");
    let source: MediaStreamTrack | undefined;
    try {
      source = await captureMeetingTrack("video", deviceId, quality);
      signal.throwIfAborted();
      let processor: BackgroundVideo | undefined;
      if (background.kind !== "none") {
        this.patch({ pending: "background" });
        processor = await createVideoBackground(source, background, signal);
        if (signal.aborted) processor.stop();
        signal.throwIfAborted();
      }
      this.commit(background, source, processor);
    } catch (error) {
      source?.stop();
      if (signal.aborted) return;
      const message = !source ? mediaCaptureError("video", error)
        : this.state.source ? "无法应用背景，已保留原摄像头。" : unavailable;
      this.patch({ pending: undefined, error: message });
      if (deviceId) throw error;
    }
  }

  async setBackground(background: VideoBackground) {
    if (this.state.pending) return;
    const signal = this.begin("background");
    let input: MediaStreamTrack | undefined;
    try {
      if (background.kind === "image") {
        await validateBackgroundImage(background.file);
        signal.throwIfAborted();
      }
      const { source } = this.state;
      if (!source || background.kind === "none") {
        this.commit(background, source);
        return;
      }
      input = source;
      if (!this.processor && this.taken) {
        // Stop raw transmission immediately, including on peers that are still
        // negotiating. Only the compositor sees the replacement camera input.
        input = source.clone();
        source.removeEventListener("ended", this.ended);
        source.stop();
        this.patch({ source: input, track: undefined, background });
      }
      const processor = await createVideoBackground(input, background, signal);
      if (signal.aborted || input !== this.state.source) {
        processor.stop();
        if (!signal.aborted) this.patch({ pending: undefined });
        return;
      }
      this.commit(background, input, processor);
    } catch (error) {
      if (signal.aborted) return;
      if (input && !this.processor) {
        // Never fall back to sending the original / unprotected video.
        this.commit(background, undefined, undefined, unavailable);
      } else {
        const warning = input ? "无法应用新背景，仍使用原背景。"
          : error instanceof Error ? error.message : "无法读取图片，请选择其他图片。";
        this.patch({ pending: undefined, warning });
      }
    }
  }
}
