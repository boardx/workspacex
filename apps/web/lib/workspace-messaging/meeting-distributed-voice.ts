import type { WorkspaceYjsClient } from "./yjs-client";
import { resolveDefaultIceServers } from "./webrtc-voice-mesh";

// Never pass deployment-specific TURN URLs or credentials to either transport.
export function directIceServers(limit = 3): RTCIceServer[] {
  const urls = resolveDefaultIceServers().flatMap(server => server?.urls)
    .filter(value => {
      if (typeof value !== "string") return false;
      const match = /^stun:([a-z0-9.-]+|\[[a-f0-9:.]+\])(?::([1-9]\d{0,4}))?$/i.exec(value);
      if (!match || Number(match[2]) > 65535) return false;
      if (match[1]!.startsWith("[")) {
        try { new URL("https://" + match[1]); } catch { return false; }
      }
      return true;
    });
  // Hostnames retain native dual-stack resolution. Reserve room for explicit
  // v6/v4 discovery if an installation supplies both after the first entries.
  const unique = [...new Set(urls)];
  const v6 = unique.find(url => url.includes("["));
  const v4 = unique.find(url => /^stun:\d+\./i.test(url));
  const dns = unique.find(url => !url.includes("[") && !/^stun:\d+\./i.test(url));
  return [...new Set([dns, v6, v4, ...unique])].filter((url): url is string => !!url)
    .slice(0, limit).map(url => ({ urls: url }));
}

// Prefer unmetered, capable devices. Never send a model, network name or address.
export function deviceCapacity() {
  if (typeof navigator === "undefined") return 50;
  const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (network?.saveData || ["slow-2g", "2g"].includes(network?.effectiveType ?? "")) return 0;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  return mobile || network?.effectiveType === "3g" ? 30 : (navigator.hardwareConcurrency ?? 4) >= 4 ? 70 : 50;
}

type Client = Pick<WorkspaceYjsClient, "onState" | "onEvent" | "sendHuddleSignal" | "connectionState">;
type Packet = Record<string, unknown>;
interface Engine {
  ready(): void;
  suspend(): void;
  retry?(): void;
  setDirectMic?(track?: MediaStreamTrack): void;
  receive(packet: Packet): void;
  leave(): void;
}
type Frames = (id: string, pc: RTCPeerConnection, tracks: Set<MediaStreamTrack>) => void;
type Bundle = (id: string, pc: RTCPeerConnection) => () => void;
interface Transport {
  prepareDesk(context: AudioContext): Promise<WebAssembly.Module>;
  join(options: {
    context: AudioContext;
    microphone: MediaStreamTrack;
    monitor: AudioNode;
    module?: WebAssembly.Module;
    consent: true;
    signaling: (packet: Packet) => void;
    stun?: string;
    discovery: string[];
    capacity: number;
    bundle?: Bundle;
    directMic?: MediaStreamTrack;
    nativePlayback?: boolean;
    onFrames?: Frames;
    expectsAudio?: (id: string) => boolean;
    onVoicePressure: (id: string, rtt: number, loss?: number) => void;
    notify: (state: { mode?: string; reason?: string; receiving?: boolean }) => void;
    ended: (reason?: string) => void;
  }): Engine;
}

// These native ES modules are also served by the Rust test harness. Only fetch
// them for an explicitly enabled meeting, never for standard calls.
const entry = "/meeting-voice/voice.mjs";
const load = (): Promise<Transport> => import(/* webpackIgnore: true */ /* @vite-ignore */ entry);

export type VoiceSeat = { joinedAt: string; volunteer: boolean; visuals?: boolean };
export interface VoiceStatus { receiving?: boolean; role?: string; error?: string; suspended?: boolean }

export class DistributedVoice {
  private ctx?: AudioContext;
  private output?: MediaStreamAudioDestinationNode;
  private source?: MediaStreamAudioSourceNode;
  private silence?: ConstantSourceNode;
  private monitor?: AnalyserNode;
  private readonly samples = new Float32Array(512);
  private current?: MediaStreamTrack;
  private directMic?: MediaStreamTrack;
  private engine?: Engine;
  private off?: () => void;
  private release?: () => void;
  private client?: Client;
  private roomId = "";
  private closed = false;
  private status: VoiceStatus = {};
  private readonly pressure = new Map<string, { until: number; severe: boolean }>();

  // Treat missing RTCP feedback as unknown. Expire hints after a topology change.
  voicePressure(id: string) {
    const hint = this.pressure.get(id);
    return hint && hint.until > performance.now() ? (hint.severe ? 2 : 1) : 0;
  }

  constructor(
    private readonly seat: VoiceSeat,
    private readonly meetingId: string,
    private readonly self: string,
    private readonly changed: (state: VoiceStatus) => void,
    private readonly loader = load,
    private readonly bundle?: Bundle,
    private readonly onFrames?: Frames,
    private readonly expectsAudio?: (id: string) => boolean,
  ) {}

  private update(status: VoiceStatus = this.status) {
    if (this.closed) return;
    this.status = status;
    this.changed({ ...status, suspended: this.ctx?.state !== "running" && !!this.ctx });
  }

  private send = (packet: Packet) => {
    if (this.client?.connectionState !== "connected") return;
    this.client.sendHuddleSignal(this.roomId, "media", {
      action: "voice-v1", meetingId: this.meetingId, joinedAt: this.seat.joinedAt, packet,
    });
  };

  bind(client: Client, roomId: string) {
    if (this.closed) return;
    this.off?.();
    this.release?.();
    this.engine?.suspend();
    this.client = client;
    this.roomId = roomId;
    const events = client.onEvent(event => {
      if (event.type !== "huddle-signal" || event.signalType !== "media" ||
          event.fromUserId !== this.self || event.roomId !== roomId) return;
      const p = event.payload;
      if (p.action !== "voice-v1" || p.meetingId !== this.meetingId || p.joinedAt !== this.seat.joinedAt ||
          !p.packet || typeof p.packet !== "object" || Array.isArray(p.packet)) return;
      this.engine?.receive(p.packet as Packet);
    });
    const states = client.onState(state => {
      if (state === "connected") this.engine?.ready();
      else this.engine?.suspend();
    });
    this.off = () => { events(); states(); };
    if (!this.ctx) void this.start();
    else if (client.connectionState === "connected") this.engine?.ready();
  }

  private async start() {
    try {
      const ctx = this.ctx = new AudioContext({ latencyHint: "interactive" });
      ctx.onstatechange = () => this.update();
      void ctx.resume().catch(() => this.update());
      const monitor = this.monitor = ctx.createAnalyser();
      monitor.fftSize = this.samples.length;
      monitor.connect(ctx.destination);
      const sink = this.output = ctx.createMediaStreamDestination();
      sink.channelCount = 1;
      // An unconnected destination can be live yet never emit RTP. Drive
      // it with digital silence so a muted listener can prime a new path
      // without opening the microphone or leaking any captured samples.
      if (ctx.createConstantSource) {
        this.silence = ctx.createConstantSource();
        this.silence.offset.value = 0;
        this.silence.connect(sink);
        this.silence.start();
      }
      this.connectMic();
      const transport = await this.loader();
      if (this.closed) return;
      // A device that cannot run a Worklet can still listen and speak.
      const mixerModule = this.seat.volunteer && deviceCapacity() > 0 ? await transport.prepareDesk(ctx).catch(() => undefined) : undefined;
      if (this.closed) return;
      const discovery = directIceServers(6).flatMap(s => s.urls);
      this.engine = transport.join({
        context: ctx, microphone: sink.stream.getAudioTracks()[0]!, monitor,
        consent: true, signaling: this.send, stun: discovery[0], discovery, module: mixerModule,
        capacity: deviceCapacity(), bundle: this.seat.visuals ? this.bundle : undefined,
        directMic: this.directMic, onFrames: this.onFrames, expectsAudio: this.expectsAudio,
        nativePlayback: /iPhone|iPad|iPod/.test(navigator.userAgent) ||
          (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
        onVoicePressure: (id, rtt, loss = 0) => {
          if (rtt >= 0.32 || loss >= 0.04) {
            this.pressure.set(id, { until: performance.now() + 4500, severe: rtt >= 0.65 || loss >= 0.12 });
          }
        },
        notify: ({ mode, reason, receiving }) => this.update({ role: mode, error: reason, receiving }),
        ended: reason => {
          if (reason) {
            this.release?.();
            this.update({ error: reason });
          }
        },
      });
      this.release = () => this.send({ type: "leave" });
      if (this.client?.connectionState === "connected") this.engine.ready();
      this.update();
    } catch (error) {
      console.warn("[meeting.rtc]", {reason:"voice_start_failed", error:error instanceof DOMException ? error.name : "unknown"});
      this.update({ error: "本机语音组件加载失败，请退出并重新加入。" });
    }
  }

  // A stable silent track lets a muted listener negotiate immediately.
  // Disconnecting the local mic never silences a forwarded group bus.
  setMic(track?: MediaStreamTrack, native?: MediaStreamTrack) {
    if (this.closed) return;
    if (native !== this.directMic) {
      this.directMic = native;
      if (native && this.ctx?.state !== "running") void this.ctx?.resume().catch(() => this.update());
      this.engine?.setDirectMic?.(native);
    }
    if (track === this.current) return;
    this.current = track;
    this.connectMic();
  }
  private connectMic() {
    this.source?.disconnect();
    this.source = undefined;
    if (!this.output || !this.ctx || !this.current) return;
    this.source = this.ctx.createMediaStreamSource(new MediaStream([this.current]));
    this.source.connect(this.output);
  }
  // Feed the existing local echo suppressor with the actual monitor level.
  // No remote audio is routed back to a sender through this measurement.
  playbackLevel() {
    if (this.closed || !this.monitor || this.ctx?.state !== "running") return 0;
    this.monitor.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += sample * sample;
    const rms = Math.sqrt(sum / this.samples.length);
    return rms > 0.02 ? rms : 0;
  }
  resume() {
    void this.ctx?.resume().catch(() => this.update());
    this.engine?.retry?.();
  }
  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.off?.();
    this.release?.();
    this.engine?.leave();
    this.source?.disconnect();
    this.silence?.stop();
    this.silence?.disconnect();
    this.monitor?.disconnect();
    this.output?.stream.getTracks().forEach(track => track.stop());
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close().catch(() => {});
    }
  }
}
