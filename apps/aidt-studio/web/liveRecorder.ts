import { hasWorkspaceHost, preferredMicrophoneId, startWorkspaceDictation } from './workspaceDictation';
import { isEn, t } from './i18n';
import { showToast } from './ui';
import { resolveApiUrl } from './runtimeConfig';

// A long pause can flush a third phrase before either of the first two requests
// completes. Chain the work onto two slots so stop() also waits for queued audio.
function createTranscriptionQueue() {
  const slots = [Promise.resolve(), Promise.resolve()];
  return {
    enqueue(task: () => Promise<void>) {
      const ready = slots.shift()!;
      slots.push(ready.then(task, task));
    },
    drain: () => Promise.allSettled(slots),
  };
}

export function encodeMono16kWavBytes(samples: Float32Array, srcRate: number, discussion = false): Uint8Array {
  const targetRate = 16000;
  let mono: Float32Array;
  if (srcRate === targetRate) {
    mono = samples;
  } else {
    const ratio = srcRate / targetRate;
    const outLen = Math.max(1, Math.floor(samples.length / ratio));
    mono = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += samples[j];
      mono[i] = sum / (end - start);
    }
  }
  const pcmBytes = mono.length * 2;
  const buf = new ArrayBuffer(44 + pcmBytes);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmBytes, true);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    sumSq += a * a;
    if (a > peak) peak = a;
  }
  let gain = peak > 0.002 && peak < 0.7 ? Math.min(4.0, 0.7 / peak) : 1.0;
  if (discussion) {
    // Gentle gain for quiet room speech with a peak limiter for nearby voices.
    const rms = Math.sqrt(sumSq / mono.length);
    const safe = peak > 0.001 ? Math.min(5, 0.88 / peak) : 1;
    gain = Math.min(rms > 0.004 ? Math.max(1, 0.13 / rms) : 1, 5, safe * 1.15);
  }
  let offset = 44;
  for (let i = 0; i < mono.length; i++) {
    const v = discussion ? Math.tanh(mono[i] * gain) : Math.max(-1, Math.min(1, mono[i] * gain));
    view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buf);
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export interface LiveRecorderHandle {
  stop: () => Promise<void>;
  cancel?: () => void;
  setPaused?: (paused: boolean) => void;
}

/**
 * One live capture path for discussions, interviews, feedback and iteration fields.
 * Creates & resumes AudioContext synchronously inside click handler so Safari/WKWebView never hangs.
 */
export function startSenseVoiceLiveRecorder(callbacks: {
  owner?: HTMLElement;
  muted?: () => boolean;
  onLevel?: (level: number) => void;
  discussion?: {
    serverTranscription?: boolean;
    timestamp: () => string;
    onMissingSegment: (at: string, message: string) => void;
  };
  onPartial?: (text: string) => void;
  onText: (chunk: string) => void;
  onStatus?: (msg: string, listening: boolean) => void;
  onError?: (msg: string) => void;
  onDrainError?: (msg: string) => void;
}): LiveRecorderHandle {
  if (hasWorkspaceHost()) return startWorkspaceDictation(callbacks);
  const { discussion } = callbacks;
  let paused = false;
  let stopped = false;
  let cancelled = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let processor: ScriptProcessorNode | null = null;
  const transcription = createTranscriptionQueue();
  let flushFn: (() => void) | null = null;

  const AudioCtxCtor = window.AudioContext || (window as any).webkitAudioContext;
  const releaseMic = async () => {
    try { processor?.disconnect(); } catch {}
    try { stream?.getTracks().forEach((tr) => tr.stop()); } catch {}
    try { await ctx?.close(); } catch {}
  };
  let failed = false;
  const failRecording = (message: string) => {
    if (failed) return;
    failed = true;
    if (stopped) {
      // The last chunk can finish after switching participants. Do not stop the new recorder.
      if (callbacks.onDrainError) callbacks.onDrainError(message);
      else showToast(message, 'error');
      return;
    }
    stopped = true;
    void releaseMic();
    callbacks.onError?.(message);
  };

  if (navigator.mediaDevices?.getUserMedia) {
    void (async () => {
      try {
        if (!AudioCtxCtor) throw new Error(t('当前环境不支持麦克风录音', 'Microphone recording unavailable'));
        const context: AudioContext = new AudioCtxCtor();
        ctx = context;
        if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
        const preferredMic = preferredMicrophoneId();
        const audioConstraints: MediaTrackConstraints = {
          channelCount: 1,
          echoCancellation: !discussion,
          noiseSuppression: true,
          autoGainControl: !discussion,
        };
        if (preferredMic) audioConstraints.deviceId = { ideal: preferredMic };
        const s = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
        if (stopped) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        stream = s;
        for (const track of s.getTracks()) {
          track.addEventListener?.('ended', () => {
            if (!stopped) failRecording(t('麦克风已断开，请重新选择麦克风并重试', 'Microphone disconnected. Select a device and retry.'));
          });
        }
        if (ctx.state === 'suspended') {
          await Promise.race([
            ctx.resume().catch(() => {}),
            new Promise<void>((resolve) => setTimeout(resolve, 250)),
          ]);
        }
        if (stopped) return;
        if (ctx.state === 'suspended') throw new Error(t('请点击「开始录音」启用麦克风', 'Click Record to enable the microphone.'));
        const source = ctx.createMediaStreamSource(s);
        processor = ctx.createScriptProcessor(4096, 1, 1);
        const mute = ctx.createGain();
        mute.gain.value = 0;

        const sampleRate = ctx.sampleRate;
        const preRollMax = Math.max(2, Math.ceil(((discussion ? 0.3 : 0.25) * sampleRate) / 4096));
        const silenceLimit = Math.max(2, Math.ceil(((discussion ? 0.55 : 0.28) * sampleRate) / 4096));
        const maxSeconds = discussion ? (discussion.serverTranscription ? 12 : 3.2) : 1.4;
        const maxSpeechFrames = Math.max(5, Math.ceil((maxSeconds * sampleRate) / 4096));
        const overlapFrames = Math.max(1, Math.ceil(((discussion ? 0.25 : 0.18) * sampleRate) / 4096));

        let preRoll: Float32Array[] = [];
        let chunks: Float32Array[] = [];
        let heardSpeech = false;
        let silenceFrames = 0;
        let speechFrames = 0;
        let noiseFloor = 0.004;
        let nextSeq = 0;
        let commitSeq = 0;
        const pendingResults = new Map<number, string>();

        const flushOrdered = () => {
          while (pendingResults.has(commitSeq)) {
            const txt = pendingResults.get(commitSeq) || '';
            pendingResults.delete(commitSeq);
            commitSeq += 1;
            if (!cancelled && txt) callbacks.onText(txt);
          }
        };

        const enqueue = (merged: Float32Array) => {
          if (merged.length < sampleRate * 0.2) return;
          let sumSq = 0;
          for (let i = 0; i < merged.length; i++) sumSq += merged[i] * merged[i];
          const chunkRms = Math.sqrt(sumSq / merged.length);
          if (chunkRms < Math.max(0.006, noiseFloor * 1.75)) return;

          const seq = nextSeq++;
          const at = discussion?.timestamp() ?? '';
          const reportFailure = (message: string) => {
            if (cancelled) return;
            if (discussion) discussion.onMissingSegment(at, message);
            else failRecording(message);
          };
          const audioBase64 = uint8ToBase64(encodeMono16kWavBytes(merged, sampleRate, !!discussion));
          const lang = isEn() ? 'en' : 'zh';
          callbacks.onStatus?.(t('转写中…', 'Transcribing…'), true);
          transcription.enqueue(async () => {
            if (cancelled) return;
            try {
              const res = await fetch(resolveApiUrl('/api/voice/stt'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ audioBase64, lang }),
              });
              const data = await res.json().catch(() => null);
              if (!res.ok || data?.ok === false || typeof data?.text !== 'string') {
                pendingResults.set(seq, '');
                if (res.status === 422 && data?.code === 'STT_NO_SPEECH') return;
                reportFailure(typeof data?.error === 'string' && data.error
                  ? data.error.slice(0, 120) : t('录音转写失败，请重试或上传录音文件', 'Transcription failed. Retry or upload a recording.'));
                return;
              }
              const txt = String(data?.text || '').trim();
              const cleaned = /^[a-zA-Z]?[.,!?。，！？\s]*$/.test(txt) ? '' : txt;
              pendingResults.set(seq, cleaned);
            } catch {
              pendingResults.set(seq, '');
              reportFailure(t('录音转写中断，请检查网络后重试', 'Transcription interrupted. Check your connection and retry.'));
            } finally {
              flushOrdered();
              if (!stopped) callbacks.onStatus?.(t('录音中', 'Recording'), true);
            }
          });
        };

        const flushChunks = (keepOverlap: boolean) => {
          if (!chunks.length) return;
          const totalLen = chunks.reduce((a, b) => a + b.length, 0);
          const merged = new Float32Array(totalLen);
          let off = 0;
          for (const c of chunks) {
            merged.set(c, off);
            off += c.length;
          }
          const tail = keepOverlap ? chunks.slice(-overlapFrames) : [];
          chunks = keepOverlap ? [...tail] : [];
          preRoll = [];
          heardSpeech = keepOverlap && tail.length > 0;
          silenceFrames = 0;
          speechFrames = keepOverlap ? tail.length : 0;
          enqueue(merged);
        };
        flushFn = () => {
          if (chunks.length && heardSpeech) flushChunks(false);
        };

        processor.onaudioprocess = (ev) => {
          if (stopped || paused) return;
          if (callbacks.muted?.()) {
            callbacks.onLevel?.(0);
            return;
          }
          const block = ev.inputBuffer.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
          const rms = Math.sqrt(sum / block.length);
          callbacks.onLevel?.(Math.pow(Math.min(1, rms * 14), 0.7));
          const vadThreshold = Math.max(0.0065, noiseFloor * 2.1);
          if (rms > vadThreshold) {
            if (!heardSpeech && preRoll.length) {
              chunks.push(...preRoll);
              preRoll = [];
            }
            heardSpeech = true;
            silenceFrames = 0;
            speechFrames += 1;
            chunks.push(new Float32Array(block));
            if (speechFrames >= maxSpeechFrames) flushChunks(true);
          } else if (heardSpeech) {
            chunks.push(new Float32Array(block));
            silenceFrames += 1;
            if (silenceFrames >= silenceLimit) flushChunks(false);
          } else {
            noiseFloor = noiseFloor * 0.96 + Math.min(rms, 0.02) * 0.04;
            preRoll.push(new Float32Array(block));
            if (preRoll.length > preRollMax) preRoll.shift();
          }
        };

        source.connect(processor);
        processor.connect(mute);
        mute.connect(ctx.destination);
        callbacks.onStatus?.(t('录音中', 'Recording'), true);
      } catch (err) {
        if (!stopped) {
          const message = (err as Error)?.name === 'NotAllowedError'
            ? t('未获麦克风权限，可上传录音或手动输入讨论记录', 'Microphone access denied. Upload audio or type notes.')
            : (err as Error)?.message || t('无法打开麦克风，请检查设备后重试', 'Cannot open microphone. Check the device and retry.');
          // A synchronous constructor failure must not race the caller assigning the handle.
          if (ctx) failRecording(message);
          else queueMicrotask(() => { if (!stopped) failRecording(message); });
        }
      }
    })();
  } else {
    queueMicrotask(() => {
      if (!stopped) failRecording(t('当前环境不支持麦克风录音，可上传录音或手动输入', 'Microphone unavailable. Upload audio or type notes.'));
    });
  }

  return {
    cancel() {
      cancelled = true;
      if (!stopped) {
        stopped = true;
        void releaseMic();
      }
    },
    setPaused(value) {
      paused = value;
      stream?.getTracks().forEach(track => { track.enabled = !value; });
    },
    stop: async () => {
      if (!stopped) {
        stopped = true;
        flushFn?.();
        await releaseMic();
      }
      // A failed segment stops the mic immediately, but other segments may still succeed.
      await transcription.drain();
    },
  };
}
