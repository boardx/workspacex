import { getSpeechLocale, t } from './i18n';
import { resolveApiUrl } from './runtimeConfig';

let qwenTtsMissingNotified = false;

const localSpeakers: Array<[string, string, string]> = [
  ['Uncle_Fu', '本地 · Uncle Fu 醇厚男声', 'Local · Uncle Fu (ZH)'],
  ['Eric', '本地 · Eric 四川话男声', 'Local · Eric Sichuan'],
  ['Dylan', '本地 · Dylan 北京话男声', 'Local · Dylan Beijing'],
  ['Vivian', '本地 · Vivian 年轻女声', 'Local · Vivian (ZH)'],
  ['Serena', '本地 · Serena 温柔女声', 'Local · Serena (ZH)'],
  ['Ryan', '本地 · Ryan 英语男声', 'Local · Ryan (EN)'],
  ['Aiden', '本地 · Aiden 美式男声', 'Local · Aiden (EN)'],
  ['Ono_Anna', '本地 · Ono Anna 日语女声', 'Local · Ono Anna (JA)'],
  ['Sohee', '本地 · Sohee 韩语女声', 'Local · Sohee (KO)'],
];

export function isCloudVoiceReady(): boolean {
  return false;
}

export function setCloudVoiceReady(_ready: boolean) {
  try {
    localStorage.removeItem('aidt_cloud_tts_ready');
  } catch {}
}

export function isCloudVoiceId(id: string): boolean {
  return id.startsWith('bl:');
}

function availableSpeakers(): Array<[string, string, string]> {
  return localSpeakers;
}

export function narratorVoice() {
  const saved = (localStorage.getItem('aidt_narrator_v2') || '').toLowerCase();
  if (saved && !saved.startsWith('bl:') && localSpeakers.some(([name]) => name.toLowerCase() === saved)) {
    return saved;
  }
  return 'uncle_fu';
}

function speakerOptionsHtml(prefix = ''): string {
  const selected = narratorVoice();
  return localSpeakers
    .map(([name, zh, en]) => {
      const id = name.toLowerCase();
      return `<option value="${id}" ${id === selected ? 'selected' : ''}>${prefix}${t(zh, en)}</option>`;
    })
    .join('');
}

export function narratorPicker() {
  return `<label>${t('播报音色', 'Narrator')} <select data-narrator>${speakerOptionsHtml()}</select></label>`;
}

export function narratorSelectHtml(): string {
  return `<select data-narrator title="${t('切换语音播报员', 'Switch Narrator Voice')}" style="background:rgba(255,255,255,0.12);color:#fff;border:1px solid rgba(255,255,255,0.22);border-radius:999px;padding:4px 10px;font-size:12px;cursor:pointer;max-width:210px">${speakerOptionsHtml('🎙 ')}</select>`;
}

export function narratorSelectLightHtml(id = 'drawer-narrator'): string {
  return `<select id="${id}" data-narrator style="min-width:240px">${speakerOptionsHtml()}</select>`;
}

export interface VoiceStatus {
  ok: boolean;
  mode: string;
  port: number;
  model: string;
  duplex: boolean;
  sttReady?: boolean;
  qwenReady?: boolean;
  message: string;
}

export interface DuplexCallbacks {
  onLevel: (level: number) => void;
  onState: (state: 'idle' | 'listening' | 'thinking' | 'speaking') => void;
  onInterimTranscript?: (text: string) => void;
  onAudioTurn?: (wavBase64: string) => Promise<void>;
  onTranscriptTurn?: (text: string) => Promise<void>;
  onError: (message: string) => void;
}

function encodeWav16k(samples: Float32Array, sampleRate: number): Uint8Array {
  // Downsample to 16kHz mono PCM16
  const targetRate = 16000;
  const ratio = sampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(samples.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, samples[idx]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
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
  view.setUint32(40, pcm.byteLength, true);
  new Int16Array(buffer, 44).set(pcm);
  return new Uint8Array(buffer);
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

export class FacilitatorVoiceController {
  useDeviceSpeech = false;
  private active = false;
  private currentAudio: HTMLAudioElement | null = null;
  private playbackCtx: AudioContext | null = null;
  private playbackComp: DynamicsCompressorNode | null = null;
  private ttsAbort: AbortController | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;

  /**
   * Keep narrator playback steady without aggressive Web Audio compressor pumping
   * (server-side WAV output is already windowed-RMS leveled to -16 dBFS).
   */
  private attachVoiceLeveler(audio: HTMLAudioElement) {
    audio.volume = 0.95;
  }
  private processor: ScriptProcessorNode | null = null;
  private recognition: any = null;
  private usingNativeSpeech = false;
  private speaking = false;
  private processing = false;
  private callbacks: DuplexCallbacks;

  constructor(callbacks: DuplexCallbacks) {
    this.callbacks = callbacks;
  }

  private postNativeSpeech(payload: Record<string, unknown>) {
    try {
      (window as any).webkit?.messageHandlers?.aidtSpeech?.postMessage(payload);
    } catch {}
  }

  private hasNativeSpeechBridge(): boolean {
    return Boolean(typeof window !== 'undefined' && (window as any).webkit?.messageHandlers?.aidtSpeech);
  }

  private syncNativeMute() {
    if (!this.usingNativeSpeech) return;
    this.postNativeSpeech({ action: 'setMuted', muted: this.speaking || this.processing });
  }

  isActive() {
    return this.active;
  }

  isSpeaking() {
    return this.speaking;
  }

  stopSpeaking() {
    if (this.ttsAbort) {
      this.ttsAbort.abort();
      this.ttsAbort = null;
    }
    if (this.currentAudio) {
      const old = this.currentAudio;
      this.currentAudio = null;
      old.onended = null;
      old.onerror = null;
      old.pause();
      old.src = '';
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.speaking = false;
    this.syncNativeMute();
    if (this.active && !this.processing) {
      this.callbacks.onState('listening');
    } else if (!this.active) {
      this.callbacks.onState('idle');
    }
  }

  async playAudioUrl(url: string, speed = 1) {
    this.stopSpeaking();
    if (!url) return;
    this.speaking = true;
    this.syncNativeMute();
    this.callbacks.onState('speaking');
    return new Promise<void>((resolve) => {
      const audio = new Audio(url);
      audio.crossOrigin = 'anonymous';
      audio.playbackRate = speed;
      this.attachVoiceLeveler(audio);
      this.currentAudio = audio;
      audio.onended = () => {
        if (this.currentAudio !== audio) { resolve(); return; }
        this.speaking = false;
        this.currentAudio = null;
        this.syncNativeMute();
        this.callbacks.onState(this.active ? 'listening' : 'idle');
        resolve();
      };
      audio.onerror = () => {
        if (this.currentAudio !== audio) { resolve(); return; }
        this.speaking = false;
        this.currentAudio = null;
        this.syncNativeMute();
        this.callbacks.onState(this.active ? 'listening' : 'idle');
        resolve();
      };
      audio.play().catch((error) => {
        if (this.currentAudio !== audio) { resolve(); return; }
        if (error.name !== "NotAllowedError") {
          this.callbacks.onError(t("音频播放失败，请重试。", "Audio playback failed. Please try again."));
        }
        this.speaking = false;
        this.currentAudio = null;
        this.syncNativeMute();
        this.callbacks.onState(this.active ? 'listening' : 'idle');
        resolve();
      });
    });
  }

  async playAudioBase64(base64: string, mimeType = 'audio/wav', speed = 1) {
    this.stopSpeaking();
    if (!base64) return;
    this.speaking = true;
    this.syncNativeMute();
    this.callbacks.onState('speaking');
    return new Promise<void>((resolve) => {
      const audio = new Audio(`data:${mimeType};base64,${base64}`);
      audio.playbackRate = speed;
      this.attachVoiceLeveler(audio);
      this.currentAudio = audio;
      audio.onended = () => {
        if (this.currentAudio !== audio) { resolve(); return; }
        this.speaking = false;
        this.currentAudio = null;
        this.syncNativeMute();
        this.callbacks.onState(this.active ? 'listening' : 'idle');
        resolve();
      };
      audio.onerror = () => {
        if (this.currentAudio !== audio) { resolve(); return; }
        this.speaking = false;
        this.currentAudio = null;
        this.syncNativeMute();
        this.callbacks.onState(this.active ? 'listening' : 'idle');
        resolve();
      };
      audio.play().catch((error) => {
        if (this.currentAudio !== audio) { resolve(); return; }
        if (error.name !== "NotAllowedError") {
          this.callbacks.onError(t("音频播放失败，请重试。", "Audio playback failed. Please try again."));
        }
        this.speaking = false;
        this.currentAudio = null;
        this.syncNativeMute();
        this.callbacks.onState(this.active ? 'listening' : 'idle');
        resolve();
      });
    });
  }

  async speakText(text: string, speed = 1) {
    const clean = text.replace(/[#*`>_~✓•📌🎙📷✨⚠⏱]/g, '').trim();
    if (!clean) return;
    this.stopSpeaking();
    this.speaking = true;
    this.syncNativeMute();
    this.callbacks.onState('speaking');

    // Do not send workshop notes to a remote system voice or a desktop-only TTS endpoint.
    if (this.useDeviceSpeech) {
      const synth = window.speechSynthesis;
      const locale = getSpeechLocale();
      const local = synth?.getVoices().find(v => v.localService && v.lang.toLowerCase().startsWith(locale.slice(0, 2)));
      if (!local) {
        this.stopSpeaking();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = locale;
      utterance.voice = local;
      utterance.rate = speed;
      const done = () => {
        if (synth.speaking || this.currentAudio) return;
        this.speaking = false;
        this.syncNativeMute();
        this.callbacks.onState(this.active ? 'listening' : 'idle');
      };
      utterance.onend = done;
      utterance.onerror = done;
      synth.speak(utterance);
      return;
    }
    try {
      const ctrl = new AbortController();
      this.ttsAbort = ctrl;
      const res = await fetch(resolveApiUrl('/api/voice/tts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, voice: narratorVoice() }),
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      if (this.ttsAbort === ctrl) this.ttsAbort = null;
      if (res.ok) {
        const data = await res.json();
        if (data?.audioBase64) {
          await this.playAudioBase64(data.audioBase64, data.mimeType || 'audio/wav', speed);
          return;
        }
      } else {
        const errData = await res.json().catch(() => null);
        if (errData?.code === 'QWEN_TTS_NOT_INSTALLED') {
          if (!qwenTtsMissingNotified) {
            qwenTtsMissingNotified = true;
            this.callbacks.onError(
              t(
                '尚未下载默认语音引擎 Qwen3-TTS Q5_K，请前往「模型管理」下载后即可播报。',
                'Default TTS engine Qwen3-TTS Q5_K is not downloaded yet. Please download it in Model Manager.'
              )
            );
          }
          this.speaking = false;
          this.syncNativeMute();
          this.callbacks.onState(this.active ? 'listening' : 'idle');
          return;
        }
      }
      throw new Error(t('Qwen3-TTS Q5_K 语音播报暂不可用，请检查模型管理状态。', 'Qwen3-TTS Q5_K voice synthesis is unavailable. Check Model Manager.'));
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      this.callbacks.onError(String(error));
    }
    this.speaking = false;
    this.syncNativeMute();
    this.callbacks.onState(this.active ? 'listening' : 'idle');
  }

  private startNativeSpeechBridge() {
    this.active = true;
    this.usingNativeSpeech = true;
    this.callbacks.onState('listening');
    (window as any).__aidtNativeSpeechEvent = (ev: {
      type: string;
      level?: number;
      text?: string;
      message?: string;
    }) => {
      if (!this.active || !this.usingNativeSpeech) return;
      if (ev.type === 'level' && typeof ev.level === 'number') {
        this.callbacks.onLevel(ev.level);
      } else if (ev.type === 'interim' && typeof ev.text === 'string') {
        if (!this.processing && !this.speaking) {
          this.callbacks.onInterimTranscript?.(ev.text);
        }
      } else if (ev.type === 'final' && typeof ev.text === 'string') {
        const transcript = ev.text.trim();
        this.callbacks.onInterimTranscript?.('');
        if (transcript && !this.processing && this.callbacks.onTranscriptTurn) {
          this.stopSpeaking();
          this.processing = true;
          this.syncNativeMute();
          this.callbacks.onState('thinking');
          void this.callbacks
            .onTranscriptTurn(transcript)
            .catch((err) => this.callbacks.onError((err as Error).message))
            .finally(() => {
              this.processing = false;
              this.syncNativeMute();
              if (this.active && !this.speaking) this.callbacks.onState('listening');
            });
        }
      } else if (ev.type === 'error') {
        const msg =
          ev.message ||
          t(
            '原生语音识别启动失败，请检查系统麦克风与语音识别权限。',
            'Native speech recognition failed to start. Please check microphone and speech recognition permissions.'
          );
        this.stop();
        this.callbacks.onError(msg);
      }
    };
    this.postNativeSpeech({ action: 'start', locale: getSpeechLocale() });
    this.syncNativeMute();
  }

  async start(useLocalAudioPipeline: boolean) {
    if (this.active) return;

    // Inside macOS AIDT.app (WKWebView), Web Speech API is unavailable; use native Apple SFSpeechRecognizer bridge
    // when not using the local offline audio pipeline (SenseVoice / MiniCPM-o), or when getUserMedia is unavailable.
    if (!useLocalAudioPipeline && this.hasNativeSpeechBridge()) {
      this.startNativeSpeechBridge();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      if (this.hasNativeSpeechBridge()) {
        this.startNativeSpeechBridge();
        return;
      }
      this.callbacks.onError(
        t('当前浏览器不支持麦克风权限，请继续使用文字输入。', 'This browser does not support microphone access. Please continue using text input.')
      );
      return;
    }

    this.active = true;
    this.usingNativeSpeech = false;
    this.callbacks.onState('listening');

    try {
      const AudioCtxCtor = window.AudioContext || (window as any).webkitAudioContext;
      const preCtx = AudioCtxCtor ? new AudioCtxCtor() : null;
      if (preCtx && preCtx.state === 'suspended') {
        void preCtx.resume().catch(() => {});
      }
      const preferredMic = localStorage.getItem('aidt_preferred_mic_id') || '';
      const audioConstraints: MediaTrackConstraints = {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (preferredMic) audioConstraints.deviceId = { ideal: preferredMic };
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });
      this.ctx = preCtx || new AudioContext();
      if (this.ctx.state === 'suspended') {
        await Promise.race([
          this.ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 250)),
        ]);
      }
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
      const mute = this.ctx.createGain();
      mute.gain.value = 0;

      let preRoll: Float32Array[] = [];
      let chunks: Float32Array[] = [];
      let heardSpeech = false;
      let silenceFrames = 0;
      let bargeInFrames = 0;
      const sampleRate = this.ctx.sampleRate;

      this.processor.onaudioprocess = (ev) => {
        if (!this.active) return;
        const block = ev.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
        const rms = Math.sqrt(sum / block.length);
        this.callbacks.onLevel(Math.min(1, rms * 8));

        // Full-duplex barge-in: if students speak loudly while facilitator is speaking, interrupt immediately!
        if (this.speaking) {
          if (rms > 0.045) {
            bargeInFrames++;
            if (bargeInFrames >= 3) {
              this.stopSpeaking();
              bargeInFrames = 0;
            }
          } else {
            bargeInFrames = 0;
          }
          return;
        }

        if (!useLocalAudioPipeline || this.processing) return;

        if (rms > 0.016) {
          if (!heardSpeech && preRoll.length > 0) {
            chunks.push(...preRoll);
            preRoll = [];
          }
          heardSpeech = true;
          silenceFrames = 0;
          chunks.push(new Float32Array(block));
        } else if (heardSpeech) {
          chunks.push(new Float32Array(block));
          silenceFrames++;
          // ~1.0s of silence ends a natural student turn
          if (silenceFrames >= Math.ceil((1.0 * sampleRate) / 4096)) {
            const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
            const merged = new Float32Array(totalLen);
            let offset = 0;
            for (const c of chunks) {
              merged.set(c, offset);
              offset += c.length;
            }
            chunks = [];
            preRoll = [];
            heardSpeech = false;
            silenceFrames = 0;

            if (totalLen > sampleRate * 0.35 && this.callbacks.onAudioTurn) {
              const wav = encodeWav16k(merged, sampleRate);
              const b64 = bytesToBase64(wav);
              this.processing = true;
              this.callbacks.onState('thinking');
              void this.callbacks
                .onAudioTurn(b64)
                .catch((err) => this.callbacks.onError((err as Error).message))
                .finally(() => {
                  this.processing = false;
                  if (this.active && !this.speaking) this.callbacks.onState('listening');
                });
            }
          }
        } else {
          // Keep a short ~170ms pre-roll buffer so the onset of speech is not clipped
          preRoll.push(new Float32Array(block));
          if (preRoll.length > 2) preRoll.shift();
        }
      };

      source.connect(this.processor);
      this.processor.connect(mute);
      mute.connect(this.ctx.destination);

      // In fallback mode (when neither local SenseVoice nor MiniCPM-o is active), use Web SpeechRecognition
      if (!useLocalAudioPipeline) {
        const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SR) {
          this.stop();
          this.callbacks.onError(
            t(
              '当前浏览器不支持网页语音识别，请使用 AIDT 桌面客户端、Chrome/Edge，或启动本地 MiniCPM-o 4.5 全双工服务。',
              'Web Speech Recognition is not supported in this browser. Please use the AIDT Desktop app, Chrome/Edge, or start the local MiniCPM-o 4.5 full-duplex service.'
            )
          );
          return;
        }
        const rec = new SR();
        rec.lang = getSpeechLocale();
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (event: any) => {
          if (!this.active || this.processing) return;
          let interim = '';
          let finalText = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const text = String(res?.[0]?.transcript || '');
            if (res.isFinal) finalText += text;
            else interim += text;
          }
          if (interim.trim()) {
            this.callbacks.onInterimTranscript?.(interim.trim());
          }
          const transcript = finalText.trim();
          if (transcript && this.callbacks.onTranscriptTurn) {
            this.callbacks.onInterimTranscript?.('');
            this.stopSpeaking();
            this.processing = true;
            this.callbacks.onState('thinking');
            void this.callbacks
              .onTranscriptTurn(transcript)
              .catch((err) => this.callbacks.onError((err as Error).message))
              .finally(() => {
                this.processing = false;
                if (this.active && !this.speaking) this.callbacks.onState('listening');
              });
          }
        };
        rec.onerror = (ev: any) => {
          const code = String(ev?.error || '');
          if (code === 'no-speech' || code === 'aborted') return;
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            this.stop();
            this.callbacks.onError(
              t(
                '浏览器未授予语音识别权限，请检查麦克风权限或使用 AIDT 桌面客户端。',
                'Speech recognition permission was denied. Please check microphone permissions or use the AIDT Desktop app.'
              )
            );
          } else if (code === 'network') {
            this.callbacks.onError(
              t(
                '浏览器在线语音识别网络异常，建议启动本地 MiniCPM-o 4.5 全双工语音服务或检查网络。',
                'Online speech recognition network error. Try starting the local MiniCPM-o 4.5 full-duplex voice service or checking your connection.'
              )
            );
          }
        };
        rec.onend = () => {
          if (this.active) {
            try {
              rec.start();
            } catch {}
          }
        };
        rec.start();
        this.recognition = rec;
      }
    } catch (err) {
      this.stop();
      const errName = (err as { name?: string })?.name || '';
      if (this.hasNativeSpeechBridge() && errName !== 'NotAllowedError' && errName !== 'PermissionDeniedError') {
        this.startNativeSpeechBridge();
        return;
      }
      this.callbacks.onError((err as Error).message || t('无法开启麦克风', 'Unable to access microphone'));
    }
  }

  stop() {
    this.active = false;
    this.processing = false;
    if (this.usingNativeSpeech) {
      this.usingNativeSpeech = false;
      this.postNativeSpeech({ action: 'stop' });
      try {
        delete (window as any).__aidtNativeSpeechEvent;
      } catch {}
    }
    this.callbacks.onInterimTranscript?.('');
    this.stopSpeaking();
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.callbacks.onLevel(0);
    this.callbacks.onState('idle');
  }
}

export interface PushToTalkSession {
  stopAndEncode: () => Promise<{ wavBase64: string; durationMs: number }>;
  cancel: () => void;
}

/**
 * Clean single-utterance Push-to-Talk recorder.
 * Captures mic PCM via AudioContext + ScriptProcessorNode and encodes a 16kHz mono WAV
 * ready for `/api/voice/transcribe` (SenseVoice offline STT).
 */
export async function startPushToTalkRecording(
  onLevel?: (level: number) => void
): Promise<PushToTalkSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(t('当前环境不支持麦克风录音', 'Microphone recording is not supported here'));
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    try { await ctx.resume(); } catch {}
  }
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const sink = ctx.createGain();
  sink.gain.value = 0;

  const chunks: Float32Array[] = [];
  const startedAt = Date.now();
  let closed = false;

  processor.onaudioprocess = (ev) => {
    if (closed) return;
    const input = ev.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    chunks.push(copy);
    if (onLevel) {
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / Math.max(1, input.length));
      onLevel(Math.min(1, rms * 6));
    }
  };

  source.connect(processor);
  processor.connect(sink);
  sink.connect(ctx.destination);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try { processor.onaudioprocess = null; processor.disconnect(); } catch {}
    try { source.disconnect(); } catch {}
    try { sink.disconnect(); } catch {}
    for (const tr of stream.getTracks()) {
      try { tr.stop(); } catch {}
    }
    if (ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
    onLevel?.(0);
  };

  return {
    cancel() {
      cleanup();
    },
    async stopAndEncode() {
      const durationMs = Date.now() - startedAt;
      const sampleRate = ctx.sampleRate || 48000;
      cleanup();
      let totalLen = 0;
      for (const c of chunks) totalLen += c.length;
      const merged = new Float32Array(totalLen);
      let off = 0;
      for (const c of chunks) {
        merged.set(c, off);
        off += c.length;
      }
      const wav = encodeWav16k(merged, sampleRate);
      return { wavBase64: bytesToBase64(wav), durationMs };
    },
  };
}
