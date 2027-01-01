import type { WorkspaceYjsClient } from "./yjs-client";
import { resolveDefaultIceServers } from "./webrtc-voice-mesh";

// Never pass deployment-specific TURN URLs or credentials to either transport.
export function directIceServers(): RTCIceServer[] {
  const url = resolveDefaultIceServers().flatMap(server => server?.urls)
    .find(value => typeof value === "string" && /^stun:[a-z0-9.-]+(?::[1-9]\d{0,4})?$/i.test(value) &&
      Number(value.split(":")[2] ?? 3478) <= 65535);
  return url ? [{ urls: url }] : [];
}

type Client = Pick<WorkspaceYjsClient, "onState" | "onEvent" | "sendHuddleSignal" | "connectionState">;
type Packet = Record<string, unknown>;
interface Engine {
  ready(): void;
  suspend(): void;
  receive(packet: Packet): void;
  leave(): void;
}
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
    onVoicePressure: (id: string, rtt: number, loss?: number) => void;
    notify: (state: { mode?: string; reason?: string }) => void;
    ended: (reason?: string) => void;
  }): Engine;
}

// These native ES modules are also served by the Rust test harness. Only fetch
// them for an explicitly enabled meeting, never for standard calls.
const entry = "/meeting-voice/voice.mjs";
const load = (): Promise<Transport> => import(/* webpackIgnore: true */ /* @vite-ignore */ entry);

export type VoiceSeat = { joinedAt: string; volunteer: boolean; visuals?: boolean };
export interface VoiceStatus { role?: string; error?: string; suspended?: boolean }

export class DistributedVoice {
  private ctx?: AudioContext;
  private output?: MediaStreamAudioDestinationNode;
  private source?: MediaStreamAudioSourceNode;
  private monitor?: AnalyserNode;
  private readonly samples = new Float32Array(512);
  private current?: MediaStreamTrack;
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
      this.connectMic();
      const transport = await this.loader();
      if (this.closed) return;
      // A device that cannot run a Worklet can still listen and speak.
      const mixerModule = this.seat.volunteer ? await transport.prepareDesk(ctx).catch(() => undefined) : undefined;
      if (this.closed) return;
      const stun = directIceServers()[0]?.urls;
      this.engine = transport.join({
        context: ctx, microphone: sink.stream.getAudioTracks()[0]!, monitor,
        consent: true, signaling: this.send, stun: typeof stun === "string" ? stun : undefined, module: mixerModule,
        onVoicePressure: (id, rtt, loss = 0) => {
          if (rtt >= 0.32 || loss >= 0.04) {
            this.pressure.set(id, { until: performance.now() + 4500, severe: rtt >= 0.65 || loss >= 0.12 });
          }
        },
        notify: ({ mode, reason }) => this.update({ role: mode, error: reason }),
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
    } catch {
      this.update({ error: "本机语音组件加载失败，请退出并重新加入。" });
    }
  }

  // A stable silent track lets a muted listener negotiate immediately.
  // Disconnecting the local mic never silences a forwarded group bus.
  setMic(track?: MediaStreamTrack) {
    if (track === this.current || this.closed) return;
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
  resume() { void this.ctx?.resume().catch(() => this.update()); }
  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.off?.();
    this.release?.();
    this.engine?.leave();
    this.source?.disconnect();
    this.monitor?.disconnect();
    this.output?.stream.getTracks().forEach(track => track.stop());
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close().catch(() => {});
    }
  }
}
