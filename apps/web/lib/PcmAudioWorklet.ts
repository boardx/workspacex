import { LiveRecordingError, TARGET_SAMPLE_RATE, classifyMediaError, openAudioInput } from "./live-recording";

export const PCM_WORKLET_PROCESSOR_NAME = "boardx-pcm16-processor";
export const PCM_TARGET_SAMPLE_RATE = TARGET_SAMPLE_RATE;
export const PCM_FRAME_DURATION_MS = 80;
export const PCM_FRAME_BYTES = PCM_TARGET_SAMPLE_RATE * 2 * PCM_FRAME_DURATION_MS / 1_000;

/**
 * Combines tiny AudioWorklet render quanta into transport-sized PCM frames.
 * A 48 kHz source produces about 84 bytes per 2.7 ms render quantum;
 * forwarding those chunks one-for-one would create hundreds of WebSocket
 * messages per second.
 */
export class PcmFrameBatcher {
  private pendingBuffer: ArrayBuffer;
  private pending: Uint8Array;
  private pendingLength = 0;

  constructor(private readonly frameBytes = PCM_FRAME_BYTES) {
    if (!Number.isInteger(frameBytes) || frameBytes <= 0) {
      throw new Error("PCM frame size must be a positive integer");
    }
    this.pendingBuffer = new ArrayBuffer(frameBytes);
    this.pending = new Uint8Array(this.pendingBuffer);
  }

  push(frame: ArrayBuffer): ArrayBuffer[] {
    const input = new Uint8Array(frame);
    const output: ArrayBuffer[] = [];
    let inputOffset = 0;

    while (inputOffset < input.byteLength) {
      const copyLength = Math.min(
        this.frameBytes - this.pendingLength,
        input.byteLength - inputOffset,
      );
      this.pending.set(input.subarray(inputOffset, inputOffset + copyLength), this.pendingLength);
      this.pendingLength += copyLength;
      inputOffset += copyLength;

      if (this.pendingLength === this.frameBytes) {
        output.push(this.pendingBuffer);
        this.pendingBuffer = new ArrayBuffer(this.frameBytes);
        this.pending = new Uint8Array(this.pendingBuffer);
        this.pendingLength = 0;
      }
    }

    return output;
  }

  flush(): ArrayBuffer | null {
    if (this.pendingLength === 0) return null;
    const tail = this.pendingBuffer.slice(0, this.pendingLength);
    this.pendingBuffer = new ArrayBuffer(this.frameBytes);
    this.pending = new Uint8Array(this.pendingBuffer);
    this.pendingLength = 0;
    return tail;
  }
}

/** One-shot reference conversion for comparison with the streaming worklet. */
export function downsampleToPcm16Le(
  channels: readonly Float32Array[],
  sourceRate: number,
  targetRate = PCM_TARGET_SAMPLE_RATE,
): ArrayBuffer {
  if (channels.length === 0 || channels[0]?.length === 0 ||
      !Number.isFinite(sourceRate) || !Number.isFinite(targetRate) || sourceRate <= 0 || targetRate <= 0) {
    return new ArrayBuffer(0);
  }
  const inputLength = Math.min(...channels.map((channel) => channel.length));
  const outputLength = Math.ceil(inputLength * targetRate / sourceRate);
  const bytes = new ArrayBuffer(outputLength * 2);
  const view = new DataView(bytes);
  for (let index = 0; index < outputLength; index += 1) {
    const sourceIndex = Math.min(inputLength - 1, Math.floor(index * sourceRate / targetRate));
    let mono = 0;
    for (const channel of channels) {
      const sample = channel[sourceIndex]!;
      if (Number.isFinite(sample)) mono += sample;
    }
    mono = Math.max(-1, Math.min(1, mono / channels.length));
    const pcm = mono < 0 ? Math.round(mono * 0x8000) : Math.round(mono * 0x7fff);
    view.setInt16(index * 2, pcm, true);
  }
  return bytes;
}

/** Self-contained module loaded through audioWorklet.addModule(). */
export const PCM_AUDIO_WORKLET_SOURCE = `
class BoardxPcm16Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0;
    this.pending = new DataView(new ArrayBuffer(${PCM_FRAME_BYTES}));
    this.pendingLength = 0;
    this.accepting = true;
    this.port.onmessage = (event) => {
      if (event.data?.type !== "stop" || !this.accepting) return;
      this.accepting = false;
      if (this.pendingLength) {
        const tail = this.pending.buffer.slice(0, this.pendingLength);
        this.port.postMessage(tail, [tail]);
      }
      this.port.postMessage({ type: "flushed" });
    };
  }
  process(inputs) {
    if (!this.accepting) return false;
    const channels = inputs[0];
    if (!channels || !channels.length) return true;
    let inputLength = channels[0].length;
    for (let i = 1; i < channels.length; i++) inputLength = Math.min(inputLength, channels[i].length);

    // Integer ticks preserve the same sampling positions across arbitrary render
    // quantum boundaries, even at 44.1 kHz. Repeat samples for low-rate inputs.
    const limit = inputLength * ${PCM_TARGET_SAMPLE_RATE};
    while (this.phase < limit) {
      const sourceIndex = Math.floor(this.phase / ${PCM_TARGET_SAMPLE_RATE});
      let mono = 0;
      for (let i = 0; i < channels.length; i++) {
        const sample = channels[i][sourceIndex];
        if (Number.isFinite(sample)) mono += sample;
      }
      mono = Math.max(-1, Math.min(1, mono / channels.length));
      const pcm = Math.round(mono * (mono < 0 ? 0x8000 : 0x7fff));
      this.pending.setInt16(this.pendingLength, pcm, true);
      this.pendingLength += 2;
      if (this.pendingLength === ${PCM_FRAME_BYTES}) {
        const frame = this.pending.buffer;
        this.pending = new DataView(new ArrayBuffer(${PCM_FRAME_BYTES}));
        this.pendingLength = 0;
        this.port.postMessage(frame, [frame]);
      }
      this.phase += sampleRate;
    }
    this.phase -= limit;
    return true;
  }
}
registerProcessor("${PCM_WORKLET_PROCESSOR_NAME}", BoardxPcm16Processor);
`;

export interface PcmAudioWorkletHandle {
  readonly sourceSampleRate: number;
  onFrame(listener: (frame: ArrayBuffer) => void): void;
  onError?(listener: (error: LiveRecordingError) => void): void;
  stop(): Promise<void>;
}

const GRAPH_SETUP_TIMEOUT_MS = 10_000;
const FLUSH_TIMEOUT_MS = 250;

function release(action: () => void) {
  try { action(); } catch { /* One already-disconnected resource must not prevent track shutdown. */ }
}

function missingInput() {
  return new LiveRecordingError({ kind: "no-microphone", message: "没有找到可用的麦克风设备。" });
}

function captureFailure(cause: string) {
  return new LiveRecordingError({
    kind: "capture-failed", message: "麦克风采音失败，请检查设备后重试。", cause,
  });
}

export async function startPcmAudioWorklet(
  options: {
    readonly deviceId?: string;
    readonly signal?: AbortSignal;
    /** The meeting owns this track. Never prompt, clone, change or stop it. */
    readonly borrowedTrack?: MediaStreamTrack;
  } = {},
): Promise<PcmAudioWorkletHandle> {
  const { signal, borrowedTrack } = options;
  signal?.throwIfAborted();
  if (!borrowedTrack && !globalThis.navigator?.mediaDevices?.getUserMedia) {
    throw new LiveRecordingError({ kind: "capture-failed", message: "当前浏览器不支持麦克风采音。" });
  }
  const AudioContextConstructor = globalThis.AudioContext
    ?? (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor || typeof AudioWorkletNode === "undefined") {
    throw new LiveRecordingError({ kind: "capture-failed", message: "当前浏览器不支持 AudioWorklet 采音。" });
  }

  const frames = new Set<(frame: ArrayBuffer) => void>();
  const cleanup: Array<() => void> = [];
  let disposed = false;
  let live = false;
  let terminalError: LiveRecordingError | undefined;
  let notifyError: ((error: LiveRecordingError) => void) | undefined;
  let stopPromise: Promise<void> | undefined;
  let setupTimer: ReturnType<typeof setTimeout> | undefined;
  let interrupt!: (reason: unknown) => void;
  const interrupted = new Promise<never>((_, reject) => { interrupt = reject; });
  const cancel = () => interrupt(signal?.reason);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    frames.clear();
    for (const action of cleanup.reverse()) release(action);
    cleanup.length = 0;
  };
  const fail = (error: LiveRecordingError) => {
    if (disposed || stopPromise || terminalError) return;
    terminalError = error;
    if (!live) { interrupt(error); return; }
    dispose();
    notifyError?.(error);
  };

  signal?.addEventListener("abort", cancel, { once: true });
  try {
    // getUserMedia has no AbortSignal. Always retain ownership of a late grant.
    const requestInput = () => openAudioInput(
      (constraints) => navigator.mediaDevices.getUserMedia(constraints),
      options.deviceId,
      { signal },
    ).then((stream) => {
      const stopTracks = () => stream.getTracks().forEach((track) => release(() => track.stop()));
      if (disposed) stopTracks();
      else cleanup.push(stopTracks);
      return stream;
    });
    const stream = borrowedTrack
      ? new MediaStream([borrowedTrack])
      : await Promise.race([requestInput(), interrupted]);
    signal?.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    if (!track || track.readyState === "ended") throw missingInput();
    const ended = () => fail(missingInput());
    track.addEventListener?.("ended", ended);
    cleanup.push(() => track.removeEventListener?.("ended", ended));

    // Only bound graph construction, never the user's microphone permission prompt.
    setupTimer = setTimeout(() => interrupt(captureFailure("audio-setup-timeout")), GRAPH_SETUP_TIMEOUT_MS);
    const context = new AudioContextConstructor();
    cleanup.push(() => {
      if (context.state !== "closed") void context.close().catch(() => undefined);
    });
    if (context.state !== "running") await Promise.race([context.resume(), interrupted]);
    if (context.state !== "running") throw captureFailure("audio-context-not-running");

    const moduleUrl = URL.createObjectURL(new Blob([PCM_AUDIO_WORKLET_SOURCE], { type: "text/javascript" }));
    try {
      await Promise.race([context.audioWorklet.addModule(moduleUrl), interrupted]);
    } finally {
      URL.revokeObjectURL(moduleUrl);
    }
    signal?.throwIfAborted();
    if (terminalError) throw terminalError;

    const source = context.createMediaStreamSource(stream);
    let detached = false;
    const detach = () => {
      if (!detached) source.disconnect();
      detached = true;
    };
    cleanup.push(detach);
    const node = new AudioWorkletNode(context, PCM_WORKLET_PROCESSOR_NAME, {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    });
    cleanup.push(() => node.disconnect());
    cleanup.push(() => { node.port.onmessage = null; node.port.close?.(); });
    const processorFailed = () => fail(captureFailure("processorerror"));
    node.addEventListener?.("processorerror", processorFailed);
    cleanup.push(() => node.removeEventListener?.("processorerror", processorFailed));

    let flushed: (() => void) | undefined;
    node.port.onmessage = (event: MessageEvent<ArrayBuffer | { type?: unknown }>) => {
      const data = event.data;
      if (data instanceof ArrayBuffer) {
        if (data.byteLength) for (const listener of frames) listener(data);
      } else if (data?.type === "flushed") flushed?.();
    };
    const silentGain = context.createGain();
    cleanup.push(() => silentGain.disconnect());
    silentGain.gain.value = 0;
    source.connect(node);
    node.connect(silentGain);
    silentGain.connect(context.destination);
    live = true;

    const stop = async () => {
      if (disposed) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        release(detach);
        await new Promise<void>((resolve) => {
          flushed = resolve;
          timer = setTimeout(resolve, FLUSH_TIMEOUT_MS);
          node.port.postMessage({ type: "stop" });
        });
      } finally {
        clearTimeout(timer);
        flushed = undefined;
        dispose();
      }
    };
    return {
      sourceSampleRate: context.sampleRate,
      onFrame: (listener) => { if (!disposed) frames.add(listener); },
      onError: (listener) => {
        if (terminalError) listener(terminalError);
        else if (!disposed) notifyError = listener;
      },
      stop: () => stopPromise ??= stop(),
    };
  } catch (error) {
    dispose();
    signal?.throwIfAborted();
    if (error instanceof LiveRecordingError) throw error;
    throw new LiveRecordingError(classifyMediaError(error));
  } finally {
    clearTimeout(setupTimer);
    signal?.removeEventListener("abort", cancel);
  }
}
