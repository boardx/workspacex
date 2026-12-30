import { ASR_DRAFT_ERROR_TEXT } from "../asr-draft-error-text";
import { ASR_DRAFT_STOP_TIMEOUT_MS, openAsrDraftStream, type AsrDraftStreamHandle } from "../live-asr-draft";
import { LiveRecordingError, type CaptureHandle } from "../live-recording";
import { desktopDictationRoute, localDictation, prepareLocalDictation, requiresLocalDictation } from "../local-dictation";
import { PCM_TARGET_SAMPLE_RATE, startPcmAudioWorklet } from "../PcmAudioWorklet";

interface MeetingAsrOptions {
  sessionToken: string;
  meetingId: string;
  title: string;
  onInterim(text: string): void;
  onFinal(segment: { id: string; text: string; at: number }): void;
  onError(message: string): void;
}

interface Session {
  track: MediaStreamTrack;
  startup: AbortController;
  ready: Promise<void>;
  handle?: AsrDraftStreamHandle;
  failure?: string;
  firstPartialAt?: number;
  partial?: string;
  closed?: boolean;
}

const canListen = (track: MediaStreamTrack) =>
  track.kind === "audio" && track.readyState === "live" && track.enabled && !track.muted;

const localError = (missing: boolean) => missing
  ? "请先在模型管理中安装本地语音识别模型，再开启会议转录。"
  : "本地语音识别失败，请检查模型后重试。";

/**
 * One consenting participant, one microphone. The caller owns the meeting and
 * publishes confirmed segments. Neither the title nor room ID belongs in ASR.
 */
export class MeetingAsr {
  private active?: Session;
  private draining?: Session;
  private stopped = Promise.resolve();
  private destroyed = false;

  constructor(private readonly options: MeetingAsrOptions) {}

  changeToken(sessionToken: string) {
    this.options.sessionToken = sessionToken;
  }

  start(track: MediaStreamTrack): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    if (this.active?.track === track && canListen(track)) return this.active.ready;
    const previous = this.stop();
    const session: Session = { track, startup: new AbortController(), ready: previous };
    this.active = session;
    // A rapid mute/unmute must not interleave the old tail with a new speaker turn.
    session.ready = previous.then(async () => {
      if (session.startup.signal.aborted) return;
      try {
        if (!canListen(track)) throw new LiveRecordingError({
          kind: "no-microphone", message: "麦克风不可用，请先打开会议麦克风。",
        });
        session.handle = await this.open(session);
        if (session.failure) {
          session.handle.cancel?.();
          throw new Error(session.failure);
        }
      } catch (error) {
        session.closed = true;
        if (session.startup.signal.aborted && !session.failure) return;
        this.fail(session, error instanceof LiveRecordingError
          ? error.message : ASR_DRAFT_ERROR_TEXT.ASR_PROVIDER_UNAVAILABLE);
        if (this.active === session) this.active = undefined;
        throw new Error(session.failure);
      }
    });
    return session.ready;
  }

  stop(): Promise<void> {
    const session = this.active;
    if (!session) return this.stopped;
    this.active = undefined;
    // Abort only startup. A running stream still needs the worklet tail and provider ACK.
    session.startup.abort();
    this.stopped = session.ready.then(async () => {
      if (!session.handle) return;
      if (this.destroyed) return session.handle.cancel?.();
      this.draining = session;
      try { await session.handle.stop(); }
      catch { this.fail(session, "会议转录收尾失败，最后一句可能不完整。"); }
      finally {
        session.closed = true;
        this.draining = undefined;
      }
    }, () => { /* Startup already reported the error. */ });
    if (!this.destroyed) this.options.onInterim("");
    return this.stopped;
  }

  destroy(): void {
    this.destroyed = true;
    this.active?.handle?.cancel?.();
    this.draining?.handle?.cancel?.();
    void this.stop();
  }

  private fail(session: Session, message: string) {
    if (this.destroyed || session.failure || (!session.handle && session.startup.signal.aborted)) return;
    session.failure = message;
    if (session.handle && this.active === session) void this.stop();
    this.options.onError(message);
  }

  private transcript(session: Session, text: string, final: boolean) {
    // Accept confirmed tail audio during stop(), never after its terminal receipt.
    if (this.destroyed || session.closed || (!final && session.failure)) return;
    const words = text.trim();
    if (!final) {
      if (this.active !== session || words === session.partial) return;
      session.partial = words;
      if (words) session.firstPartialAt ??= Date.now();
      else session.firstPartialAt = undefined;
      this.options.onInterim(words);
      return;
    }
    // Draft ASR supplies text only. Use the first observation, never a fabricated VAD offset.
    const at = session.firstPartialAt ?? Date.now();
    session.firstPartialAt = undefined;
    session.partial = undefined;
    if (this.active === session) this.options.onInterim("");
    if (words) this.options.onFinal({ id: crypto.randomUUID(), text: words, at });
  }

  private async capture(session: Session): Promise<CaptureHandle> {
    const { track, startup } = session;
    const pcm = await startPcmAudioWorklet({ borrowedTrack: track, signal: startup.signal });
    if (startup.signal.aborted || !canListen(track)) {
      await pcm.stop();
      throw new LiveRecordingError({ kind: "no-microphone", message: "会议麦克风已关闭。" });
    }
    pcm.onError?.((error) => this.fail(session, error.message));
    const interrupted = () => this.fail(session, "麦克风采音中断，恢复后请重试转录。");
    track.addEventListener("mute", interrupted, { once: true, signal: startup.signal });
    return {
      sourceSampleRate: pcm.sourceSampleRate,
      onFrame: (send) => pcm.onFrame((frame) => {
        // enabled changes have no DOM event. A stopped meeting track cannot
        // produce new audio, but the detached worklet can still flush its tail.
        if (this.destroyed || session.failure) return;
        const endedTail = this.draining === session && track.readyState === "ended";
        if (!canListen(track) && !endedTail) {
          if (this.active === session) {
            if (track.muted) interrupted();
            else void this.stop();
          }
          return;
        }
        send(new Int16Array(frame));
      }),
      stop: pcm.stop,
    };
  }

  private async open(session: Session): Promise<AsrDraftStreamHandle> {
    const { sessionToken } = this.options;
    const { signal } = session.startup;
    if (requiresLocalDictation(sessionToken)) {
      const route = await desktopDictationRoute(sessionToken, signal);
      signal.throwIfAborted();
      if (route === "unavailable") throw new LiveRecordingError({
        kind: "capture-failed", message: "当前语音路由不可用，请检查模型设置。",
      });
      if (route === "local") return this.openLocal(session);
    }
    return openAsrDraftStream({
      onPartial: (text) => this.transcript(session, text, false),
      onFinal: (text) => this.transcript(session, text, true),
      onBackpressure: () => this.fail(session, "网络拥堵，会议转录已暂停，请重新开启。"),
      onError: (reason) => {
        if (reason === "ASR_PROVIDER_UNAVAILABLE" && session.partial) {
          this.fail(session, "语音识别连接中断，最后一句尚未确认。请重试转录。");
          return;
        }
        this.fail(session, reason === "CREDIT_REQUIRED"
          ? "我的转录因额度不足已暂停。请按账户提示处理，恢复额度后重试。"
          : ASR_DRAFT_ERROR_TEXT[reason]);
      },
      onFinished: () => {},
    }, { sessionToken, signal, capture: () => this.capture(session) });
  }

  private async openLocal(session: Session): Promise<AsrDraftStreamHandle> {
    const { signal } = session.startup;
    const result = await prepareLocalDictation("auto", signal);
    signal.throwIfAborted();
    if (result !== "ready") throw new LiveRecordingError({
      kind: "capture-failed", message: localError(result === "missing"),
    });
    const capture = await this.capture(session);
    let dictation: ReturnType<typeof localDictation>;
    try {
      signal.throwIfAborted();
      dictation = localDictation(PCM_TARGET_SAMPLE_RATE, "auto", {
        level: () => {},
        transcript: (text, final) => this.transcript(session, text, final),
        failure: (missing) => this.fail(session, localError(missing)),
      });
    } catch (error) {
      await capture.stop();
      throw error;
    }
    capture.onFrame((samples) => dictation.push(Float32Array.from(samples, (value) => value / 32768)));
    const cancel = () => { dictation.cancel(); void capture.stop().catch(() => {}); };
    return {
      cancel,
      stop: async () => {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            capture.stop().then(() => dictation.finish()),
            new Promise<void>((resolve) => {
              timeout = setTimeout(() => {
                this.fail(session, "本地转录收尾超时，最后一句可能不完整。");
                resolve();
              }, ASR_DRAFT_STOP_TIMEOUT_MS);
            }),
          ]);
        } finally {
          clearTimeout(timeout);
          cancel();
        }
      },
    };
  }
}
