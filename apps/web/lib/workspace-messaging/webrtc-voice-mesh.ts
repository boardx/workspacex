"use client";

import type { WorkspaceYjsClient } from "./yjs-client";

export type VoiceConnectionQuality = "excellent" | "good" | "poor" | "offline";

export interface VoicePeerMetrics {
  userId: string;
  connected: boolean;
  gain: number;
  pan: number;
}

export interface VoiceMeshState {
  joined: boolean;
  muted: boolean;
  speaking: boolean;
  audioLevel: number;
  spatialAudioEnabled: boolean;
  pushToTalkActive: boolean;
  inputDeviceId: string | null;
  availableInputs: { deviceId: string; label: string }[];
  quality: VoiceConnectionQuality;
  rttMs: number;
  peerCount: number;
  errorMessage: string | null;
}

interface PeerChannel {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement | null;
  gainNode: GainNode | null;
  pannerNode: StereoPannerNode | null;
}

export function resolveDefaultIceServers(): RTCIceServer[] {
  const custom = typeof process !== "undefined" ? process.env.NEXT_PUBLIC_WEBRTC_ICE_SERVERS : undefined;
  if (custom) {
    try {
      const parsed = JSON.parse(custom);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as RTCIceServer[];
    } catch {
      // ignore malformed env override
    }
  }
  return [
    // CN-accessible STUN servers first (Google STUN is blocked in mainland China)
    { urls: "stun:stun.miwifi.com:3478" },
    { urls: "stun:stun.qq.com:3478" },
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ];
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = resolveDefaultIceServers();

/**
 * Computes realistic 3D spatial audio gain & stereo pan from two world (x, z) positions
 * and the listener's facing yaw, so teammates on your left sound left and distant peers attenuate.
 */
export function computeWorldSpatialAudio(
  selfPos: { x: number; z: number; yaw: number },
  peerPos: { x: number; z: number },
  socialRadius = 3.5,
): { gain: number; pan: number; inSocialZone: boolean } {
  const dx = peerPos.x - selfPos.x;
  const dz = peerPos.z - selfPos.z;
  const dist = Math.hypot(dx, dz);
  // Rotate world delta into listener's local right-axis
  const cos = Math.cos(selfPos.yaw);
  const sin = Math.sin(selfPos.yaw);
  const localRight = dx * cos - dz * sin;
  const pan = Math.max(-0.9, Math.min(0.9, localRight / Math.max(2.5, socialRadius)));
  const inSocialZone = dist <= socialRadius;
  const gain = inSocialZone
    ? Math.max(0.55, Math.min(1.0, 1 - (dist / (socialRadius * 2.2))))
    : Math.max(0.12, 1 / (1 + dist * 0.32));
  return { gain: Number(gain.toFixed(3)), pan: Number(pan.toFixed(3)), inSocialZone };
}

/**
 * Production WebRTC Mesh Voice Engine bridged over WorkspaceYjsClient `huddle-signal`:
 * - Echo cancellation, noise suppression, auto gain control
 * - Real-time Voice Activity Detection (VAD) via AnalyserNode RMS
 * - Live Web Audio 3D Spatial Panner (StereoPannerNode + GainNode per peer)
 * - Input device enumeration & switching + Push-to-Talk support
 * - Graceful offline/no-mic fallback so local-first sessions never crash
 */
export class WebRtcVoiceMesh {
  private generation = 0;
  private pendingMic: { deviceId?: string; ready: Promise<void> } | null = null;
  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private vadAnalyser: AnalyserNode | null = null;
  private vadRaf = 0;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private offSignal: (() => void) | null = null;
  private readonly peers = new Map<string, PeerChannel>();
  private readonly listeners = new Set<(state: VoiceMeshState) => void>();

  private state: VoiceMeshState = {
    joined: false,
    muted: true,
    speaking: false,
    audioLevel: 0,
    spatialAudioEnabled: true,
    pushToTalkActive: false,
    inputDeviceId: null,
    availableInputs: [],
    quality: "offline",
    rttMs: 0,
    peerCount: 0,
    errorMessage: null,
  };

  constructor(
    private readonly roomId: string,
    private readonly selfUserId: string,
    private readonly yjsClient: WorkspaceYjsClient | null,
    private readonly onSpeakingChange?: (speaking: boolean) => void,
  ) {}

  get snapshot(): VoiceMeshState {
    return this.state;
  }

  subscribe(listener: (state: VoiceMeshState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private emit(patch: Partial<VoiceMeshState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  async refreshDevices(): Promise<void> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices
        .filter((d) => d.kind === "audioinput")
        .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `麦克风 ${idx + 1}` }));
      this.emit({ availableInputs: inputs });
    } catch {
      // ignore permission errors before mic grant
    }
  }

  async join(peerUserIds: readonly string[], options?: { startMuted?: boolean; deviceId?: string }): Promise<void> {
    if (this.state.joined) return;
    const generation = this.generation;
    const startMuted = options?.startMuted ?? false;
    this.emit({ joined: true, muted: startMuted, errorMessage: null, quality: "good" });

    await this.acquireMicrophone(options?.deviceId ?? this.state.inputDeviceId ?? undefined);
    if (generation !== this.generation) return;
    await this.refreshDevices();
    if (generation !== this.generation) return;

    if (this.yjsClient) {
      this.offSignal = this.yjsClient.onEvent((ev) => {
        if (ev.type !== "huddle-signal" || ev.roomId !== this.roomId || ev.fromUserId === this.selfUserId) return;
        if ("gridHuddleId" in ev.payload) return;
        if (ev.signalType === "offer" || ev.signalType === "answer" || ev.signalType === "ice") {
          void this.handleSignal(ev.fromUserId, ev.signalType, ev.payload);
        }
      });
    }

    for (const peerId of peerUserIds) {
      if (peerId !== this.selfUserId && this.selfUserId < peerId) {
        void this.initiateOffer(peerId);
      }
    }

    this.statsTimer = setInterval(() => void this.sampleStats(), 3_000);
  }

  /**
   * Synchronize active peer connections when participants join or leave a room/huddle
   * after initial join, ensuring late joiners establish audio cleanly.
   */
  syncPeers(currentPeerIds: readonly string[]): void {
    if (!this.state.joined) return;
    const active = new Set(currentPeerIds.filter((id) => id && id !== this.selfUserId));
    for (const [peerId, ch] of this.peers.entries()) {
      if (!active.has(peerId)) {
        try { ch.pc.close(); } catch { /* ignore */ }
        if (ch.audioEl) {
          ch.audioEl.srcObject = null;
          ch.audioEl.remove();
        }
        this.peers.delete(peerId);
      }
    }
    for (const peerId of active) {
      if (!this.peers.has(peerId) && this.selfUserId < peerId) {
        void this.initiateOffer(peerId);
      }
    }
    this.emit({ peerCount: this.peers.size });
  }

  async setMuted(muted: boolean): Promise<void> {
    this.emit({ muted, speaking: muted ? false : this.state.speaking });
    if (muted) this.onSpeakingChange?.(false);
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    } else if (!muted) {
      await this.acquireMicrophone(this.state.inputDeviceId ?? undefined);
    }
  }

  setSpatialAudioEnabled(enabled: boolean): void {
    this.emit({ spatialAudioEnabled: enabled });
    if (!enabled) {
      for (const ch of this.peers.values()) {
        if (ch.gainNode) ch.gainNode.gain.value = 1;
        if (ch.pannerNode) ch.pannerNode.pan.value = 0;
      }
    }
  }

  async switchInputDevice(deviceId: string): Promise<void> {
    this.emit({ inputDeviceId: deviceId });
    if (!this.state.joined) return;
    await this.acquireMicrophone(deviceId);
    const newTrack = this.localStream?.getAudioTracks()[0];
    if (newTrack) {
      for (const ch of this.peers.values()) {
        const sender = ch.pc.getSenders().find((s) => s.track?.kind === "audio");
        if (sender) await sender.replaceTrack(newTrack).catch(() => {});
      }
    }
  }

  updateSpatialPositions(
    selfPos: { x: number; z: number; yaw: number },
    peerPositions: ReadonlyMap<string, { x: number; z: number }>,
    socialRadius = 3.5,
  ): void {
    if (!this.state.spatialAudioEnabled) return;
    for (const [peerId, ch] of this.peers.entries()) {
      const pos = peerPositions.get(peerId);
      if (!pos) continue;
      const { gain, pan } = computeWorldSpatialAudio(selfPos, pos, socialRadius);
      if (ch.gainNode && this.audioCtx) {
        ch.gainNode.gain.setTargetAtTime(gain, this.audioCtx.currentTime, 0.08);
      }
      if (ch.pannerNode && this.audioCtx) {
        ch.pannerNode.pan.setTargetAtTime(pan, this.audioCtx.currentTime, 0.08);
      }
    }
  }

  leave(): void {
    this.generation++;
    this.pendingMic = null;
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.vadRaf) {
      cancelAnimationFrame(this.vadRaf);
      this.vadRaf = 0;
    }
    this.offSignal?.();
    this.offSignal = null;

    for (const ch of this.peers.values()) {
      try {
        ch.pc.close();
        ch.audioEl?.pause();
      } catch {
        // ignore
      }
    }
    this.peers.clear();

    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.vadAnalyser = null;

    this.emit({
      joined: false,
      muted: true,
      speaking: false,
      audioLevel: 0,
      peerCount: 0,
      quality: "offline",
      rttMs: 0,
    });
    this.onSpeakingChange?.(false);
  }

  private async acquireMicrophone(deviceId: string | undefined): Promise<void> {
    // An unmute click can arrive while the initial permission prompt is open.
    if (this.pendingMic && this.pendingMic.deviceId === deviceId) return this.pendingMic.ready;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      this.emit({ errorMessage: "当前环境无麦克风设备，已启用本地静音模式。" });
      return;
    }
    const pending = { deviceId, ready: Promise.resolve() };
    this.pendingMic = pending;
    pending.ready = this.openMicrophone(pending);
    await pending.ready;
    if (this.pendingMic === pending) this.pendingMic = null;
  }

  private async openMicrophone(request: { deviceId?: string }): Promise<void> {
    const { deviceId } = request;
    try {
      this.localStream?.getTracks().forEach((t) => t.stop());
      this.localStream = null;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      if (this.pendingMic !== request) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      for (const track of stream.getAudioTracks()) track.enabled = !this.state.muted;
      this.localStream = stream;
      this.setupVad(stream);
      this.emit({ errorMessage: null });
    } catch {
      if (this.pendingMic !== request) return;
      this.emit({ errorMessage: "未授权麦克风，已保持只听模式（可点击麦克风重试）。" });
    }
  }

  private setupVad(stream: MediaStream): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.audioCtx) this.audioCtx = new AudioCtx();
    const source = this.audioCtx.createMediaStreamSource(stream);
    const analyser = this.audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    this.vadAnalyser = analyser;

    const data = new Uint8Array(analyser.frequencyBinCount);
    let lastSpeaking = false;
    const loop = () => {
      if (!this.vadAnalyser || !this.state.joined) return;
      this.vadAnalyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i]! - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const level = this.state.muted ? 0 : Math.min(100, Math.round(rms * 360));
      const speaking = !this.state.muted && level > 12;
      if (speaking !== lastSpeaking) {
        lastSpeaking = speaking;
        this.onSpeakingChange?.(speaking);
      }
      if (Math.abs(level - this.state.audioLevel) > 4 || speaking !== this.state.speaking) {
        this.emit({ audioLevel: level, speaking });
      }
      this.vadRaf = requestAnimationFrame(loop);
    };
    this.vadRaf = requestAnimationFrame(loop);
  }

  private ensurePeer(peerId: string): PeerChannel | null {
    if (typeof RTCPeerConnection === "undefined") return null;
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: DEFAULT_ICE_SERVERS });
    const channel: PeerChannel = { pc, audioEl: null, gainNode: null, pannerNode: null };

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.yjsClient?.sendHuddleSignal(this.roomId, "ice", { candidate: ev.candidate.toJSON() }, peerId);
      }
    };

    pc.ontrack = (ev) => {
      const remoteStream = ev.streams[0];
      if (!remoteStream) return;
      const audioEl = new Audio();
      audioEl.srcObject = remoteStream;
      audioEl.autoplay = true;
      channel.audioEl = audioEl;

      if (this.audioCtx) {
        try {
          const src = this.audioCtx.createMediaStreamSource(remoteStream);
          const gainNode = this.audioCtx.createGain();
          const pannerNode = this.audioCtx.createStereoPanner();
          src.connect(gainNode);
          gainNode.connect(pannerNode);
          pannerNode.connect(this.audioCtx.destination);
          audioEl.muted = true; // Route playback through Web Audio spatial graph
          channel.gainNode = gainNode;
          channel.pannerNode = pannerNode;
        } catch {
          void audioEl.play().catch(() => {});
        }
      } else {
        void audioEl.play().catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      this.emit({ peerCount: [...this.peers.values()].filter((p) => p.pc.connectionState === "connected").length });
    };

    this.peers.set(peerId, channel);
    return channel;
  }

  private async initiateOffer(peerId: string): Promise<void> {
    const ch = this.ensurePeer(peerId);
    if (!ch) return;
    try {
      const offer = await ch.pc.createOffer();
      await ch.pc.setLocalDescription(offer);
      this.yjsClient?.sendHuddleSignal(this.roomId, "offer", { sdp: offer.sdp, type: offer.type }, peerId);
    } catch {
      // ignore transient negotiation error
    }
  }

  private async handleSignal(peerId: string, signalType: "offer" | "answer" | "ice", payload: Record<string, unknown>): Promise<void> {
    const ch = this.ensurePeer(peerId);
    if (!ch) return;
    try {
      if (signalType === "offer" && typeof payload.sdp === "string") {
        await ch.pc.setRemoteDescription({ type: "offer", sdp: payload.sdp });
        const answer = await ch.pc.createAnswer();
        await ch.pc.setLocalDescription(answer);
        this.yjsClient?.sendHuddleSignal(this.roomId, "answer", { sdp: answer.sdp, type: answer.type }, peerId);
      } else if (signalType === "answer" && typeof payload.sdp === "string") {
        await ch.pc.setRemoteDescription({ type: "answer", sdp: payload.sdp });
      } else if (signalType === "ice" && payload.candidate) {
        await ch.pc.addIceCandidate(payload.candidate as RTCIceCandidateInit);
      }
    } catch {
      // ignore stale ICE/SDP frames
    }
  }

  private async sampleStats(): Promise<void> {
    let bestRtt = 0;
    for (const ch of this.peers.values()) {
      try {
        const stats = await ch.pc.getStats();
        stats.forEach((report) => {
          if (report.type === "candidate-pair" && report.state === "succeeded" && typeof report.currentRoundTripTime === "number") {
            bestRtt = Math.round(report.currentRoundTripTime * 1000);
          }
        });
      } catch {
        // ignore
      }
    }
    const quality: VoiceConnectionQuality =
      bestRtt === 0 ? "excellent" : bestRtt < 80 ? "excellent" : bestRtt < 200 ? "good" : "poor";
    this.emit({ rttMs: bestRtt, quality });
  }
}
