import { MeetingMedia, type MeetingMediaState } from "../../lib/workspace-messaging/meeting-media";
import type { WorkspaceMessagingEvent } from "../../lib/workspace-messaging/yjs-client";

type Input = { id: string; room: string; camera: boolean; servers: RTCIceServer[]; avatar?: boolean };
type Payload = Record<string, unknown>;
type Kind = "audio" | "camera" | "screen";
export type MemberSample = {
  motion?: Record<string, number>;
  cameraPublished?: boolean;
  id: string; connected: number; created: number; relay: number; hidden: boolean; reconnect: boolean;
  tracks: Array<{
    from: string; kind: Kind; key: string; bytes: number; units: number; lost: number; packets: number; freezes: number;
    energy?: number;
  }>;
  outbound: Array<{ to: string; camera: number; screen: number; rttMs: number; bytes: number;
    availableKbps?: number; cpuLimited: boolean }>;
};

// One isolated page per member. Only capture devices and signaling are synthetic.
const bridge = window as unknown as { sendSignal(to: string, payload: Payload): Promise<void> };
const NativePeer = window.RTCPeerConnection;
const capture = navigator.mediaDevices.getDisplayMedia;
const peers = new Map<RTCPeerConnection, number>();
const players = new Map<MediaStream, HTMLVideoElement>();
const meters = new Map<MediaStreamTrack, { analyser: AnalyserNode; energy: number }>();
const samples = new Float32Array(512);
const animations = new Set<number>();
let session: MeetingMedia | undefined;
let state: MeetingMediaState | undefined;
let signal: ((event: WorkspaceMessagingEvent) => void) | undefined;
let audio: AudioContext | undefined;
let silent: GainNode;
let roomId = "", id = "", created = 0, signalFailed = false;

function picture(screen: boolean) {
  const canvas = document.createElement("canvas");
  const width = canvas.width = screen ? 1280 : 640;
  const height = canvas.height = screen ? 720 : 360;
  const fps = screen ? 12 : 15;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const stream = canvas.captureStream(fps);
  const track = stream.getVideoTracks()[0]!;
  let frame = 0;
  const draw = () => {
    ctx.fillStyle = screen ? "#eef4ff" : "#233f51";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = screen ? "#16559c" : "#e0fff2";
    ctx.font = "bold 34px monospace";
    ctx.fillText(`${id} · ${screen ? "screen" : "camera"} · ${frame}`, 40, 68);
    ctx.fillRect((frame++ * 12) % width, 100, width / 5, height - 140);
  };
  draw();
  const timer = window.setInterval(() => {
    if (track.readyState === "live") return draw();
    window.clearInterval(timer);
    animations.delete(timer);
  }, 1000 / fps);
  animations.add(timer);
  return stream;
}

// Muted Chromium elements can report zero RTP totalAudioEnergy even while
// decoding. Sample the decoded waveform directly without audible playback.
function sampleEnergy() {
  if (audio?.state !== "running") return;
  for (const [track, meter] of meters) {
    if (track.muted || track.readyState !== "live") continue;
    meter.analyser.getFloatTimeDomainData(samples);
    const power = samples.reduce((sum, n) => sum + n * n, 0) / samples.length;
    if (power > 1e-8) meter.energy += power;
  }
}

function render(next: MeetingMediaState) {
  state = next;
  const live = new Set([...next.remote.values(), ...(next.remoteScreens?.values() ?? [])]);
  for (const [stream, video] of players) {
    if (live.has(stream)) continue;
    video.srcObject = null;
    video.remove();
    players.delete(stream);
  }
  for (const stream of live) {
    if (!stream.getTracks().length || players.has(stream)) continue;
    for (const track of stream.getAudioTracks()) {
      if (meters.has(track)) continue;
      const analyser = audio!.createAnalyser();
      analyser.fftSize = samples.length;
      audio!.createMediaStreamSource(new MediaStream([track])).connect(analyser).connect(silent);
      meters.set(track, { analyser, energy: 0 });
    }
    const video = document.createElement("video");
    video.muted = video.autoplay = video.playsInline = true;
    video.width = 160;
    video.height = 90;
    video.srcObject = stream;
    document.body.append(video);
    players.set(stream, video);
  }
}

export async function start(input: Input): Promise<void> {
  if (session) throw new Error("Duplicate meeting member");
  id = input.id;
  roomId = input.room;
  created = 0;
  signalFailed = false;
  const relay = input.servers.length > 0;
  window.RTCPeerConnection = class extends NativePeer {
    constructor(config?: RTCConfiguration) {
      super(relay ? { ...config, iceTransportPolicy: "relay" } : config);
      peers.set(this, ++created);
    }
    close() {
      peers.delete(this);
      super.close();
    }
  };
  navigator.mediaDevices.getDisplayMedia = async () => picture(true);
  session = new MeetingMedia({
    roomId, meetingId: roomId, selfId: id, onChange: render,
    ...(input.avatar && { avatarV2: true as const, avatarPreset: "designer" }),
    iceServers: relay ? async () => input.servers : undefined,
    client: {
      connectionState: "connected",
      onState: () => () => {},
      onEvent(listener) { signal = listener; return () => { signal = undefined; }; },
      sendHuddleSignal(room, type, payload, to) {
        if (room !== roomId || type !== "media" || !to) throw new Error("Invalid meeting signal");
        void bridge.sendSignal(to, payload).catch(() => { signalFailed = true; });
      },
    },
  });
  // Each microphone has a distinct continuous tone, above the speech gate.
  audio = new AudioContext({ sampleRate: 48000 });
  await audio.resume();
  silent = audio.createGain();
  silent.gain.value = 0;
  silent.connect(audio.destination);
  animations.add(window.setInterval(sampleEnergy, 240));
  const sink = audio.createMediaStreamDestination();
  sink.channelCount = 1;
  const tone = audio.createOscillator();
  tone.frequency.value = 300 + Array.from(id).reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 800, 0);
  const gain = audio.createGain();
  gain.gain.value = 0.12;
  tone.connect(gain).connect(sink);
  tone.start();
  const stream = sink.stream;
  if (input.camera || input.avatar) stream.addTrack(picture(false).getVideoTracks()[0]!);
  await session.start(stream, [id]);
  const motion = session.avatar;
  if (motion) {
    // Exercise the real data channel with synthetic AXMC inputs, without running six ML models.
    const bytes = new Uint8Array(58);
    bytes.set([0xa2, 0, 0, 128, 128, 128]);
    animations.add(window.setInterval(() => {
      const sequence = motion.nextSequence();
      new DataView(bytes.buffer).setUint16(1, sequence, true);
      bytes[6 + 25] = sequence % 256;
      motion.publish(bytes.buffer);
    }, 67));
  }
}

export function sync(ids: string[]): void {
  session!.syncPeers(ids);
}

export function receive(from: string, payload: Payload): void {
  signal?.({ type: "huddle-signal", roomId, fromUserId: from, signalType: "media", payload });
}

export async function share(enabled: boolean): Promise<void> {
  await session!.setShare(enabled);
  if (state?.sharing !== enabled) throw new Error("Screen capture did not switch");
}

// Attribute incoming streams by the actual receiver track. A camera and
// screen from the same peer have the same kind and may arrive in either order.
function readPeer(result: MemberSample, pc: RTCPeerConnection, stats: RTCStatsReport,
  sources: Map<MediaStreamTrack, { from: string; kind: Kind }>) {
  const rows = Array.from(stats.values());
  const selected = rows.find((row) => row.type === "transport" && row.selectedCandidatePairId);
  const pair = stats.get(selected?.selectedCandidatePairId) ??
    rows.find((row) => row.type === "candidate-pair" && row.nominated && row.state === "succeeded");
  if (stats.get(pair?.localCandidateId)?.candidateType === "relay") result.relay++;
  result.connected++;
  let to = "";
  for (const { receiver, mid } of pc.getTransceivers()) {
    const track = receiver.track;
    const source = sources.get(track);
    if (!source) continue;
    to = source.from;
    // Old SSRCs can linger after track replacement. Count the newest primary only.
    const inbound = rows.filter((row) => row.type === "inbound-rtp" &&
      (row.trackIdentifier ? row.trackIdentifier === track.id : mid && row.mid === mid) &&
      !/\/(rtx|red|ulpfec|flexfec)/i.test(stats.get(row.codecId)?.mimeType ?? ""))
      .sort((a, b) => b.lastPacketReceivedTimestamp - a.lastPacketReceivedTimestamp)[0] as RTCInboundRtpStreamStats | undefined;
    if (!inbound) continue;
    result.tracks.push({
      ...source, key: `${peers.get(pc)}:${track.id}:${inbound.ssrc}`,
      bytes: inbound.bytesReceived ?? 0, packets: inbound.packetsReceived ?? 0,
      lost: inbound.packetsLost ?? 0, freezes: inbound.freezeCount ?? 0,
      energy: meters.get(track)?.energy,
      units: source.kind === "audio"
        ? Math.max(0, (inbound.totalSamplesReceived ?? 0) - (inbound.concealedSamples ?? 0))
        : inbound.framesDecoded ?? 0,
    });
  }
  if (!to) return;
  const senders = pc.getSenders();
  const cap = (track?: MediaStreamTrack) => track
    ? senders.find((s) => s.track === track)?.getParameters().encodings[0]?.maxBitrate ?? 0 : 0;
  result.outbound.push({
    to, camera: cap(state?.local.getVideoTracks()[0]), screen: cap(state?.localScreen?.getVideoTracks()[0]),
    rttMs: pair?.currentRoundTripTime == null ? -1 : pair.currentRoundTripTime * 1000,
    availableKbps: pair?.availableOutgoingBitrate == null ? undefined : Math.round(pair.availableOutgoingBitrate / 1000),
    cpuLimited: rows.some((row) => row.type === "outbound-rtp" && row.qualityLimitationReason === "cpu"),
    bytes: rows.reduce((sum, row) => sum + (row.type === "outbound-rtp" ? row.bytesSent ?? 0 : 0), 0),
  });
}

export async function sample(): Promise<MemberSample> {
  if (!state || signalFailed) throw new Error("Member or signaling bridge unavailable");
  const result: MemberSample = {
    id, connected: 0, created, relay: 0, hidden: document.hidden,
    reconnect: !!state.reconnectNeeded, tracks: [], outbound: [],
  };
  const sources = new Map<MediaStreamTrack, { from: string; kind: Kind }>();
  const avatar = session?.avatar;
  if (avatar) {
    result.motion = {};
    for (const from of state.remote.keys()) {
      const sample = avatar.read(from, performance.now());
      if (sample.preset === "designer" && sample.pose) result.motion[from] = sample.pose.sequence;
    }
    const screen = state.localScreen?.getVideoTracks()[0];
    result.cameraPublished = [...peers.keys()].some(pc =>
      pc.getSenders().some(sender => sender.track?.kind === "video" && sender.track !== screen));
  }
  for (const [from, stream] of state.remote) {
    for (const track of stream.getTracks()) sources.set(track, { from, kind: track.kind === "audio" ? "audio" : "camera" });
  }
  for (const [from, stream] of state.remoteScreens ?? []) {
    for (const track of stream.getVideoTracks()) sources.set(track, { from, kind: "screen" });
  }
  await Promise.all(Array.from(peers.keys(), async (pc) => {
    if (pc.connectionState !== "connected") return;
    const report = await pc.getStats();
    if (peers.has(pc)) readPeer(result, pc, report, sources);
  }));
  return result;
}

export function stop(): void {
  session?.dispose();
  session = undefined;
  state = undefined;
  for (const pc of peers.keys()) pc.close();
  for (const video of players.values()) { video.srcObject = null; video.remove(); }
  players.clear();
  meters.clear();
  for (const timer of animations) window.clearInterval(timer);
  animations.clear();
  if (audio) void audio.close();
  audio = undefined;
  window.RTCPeerConnection = NativePeer;
  navigator.mediaDevices.getDisplayMedia = capture;
}
