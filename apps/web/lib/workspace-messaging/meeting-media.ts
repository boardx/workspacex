"use client";

import type { HuddleParticipant } from "@repo/contracts/workspace-messaging";
import { deviceCapacity, directIceServers, DistributedVoice, type VoiceSeat, type VoiceStatus } from "./meeting-distributed-voice";
import { resolveDefaultIceServers } from "./webrtc-voice-mesh";
import { mediaCaptureError } from "./meeting-device-error";
import { captureMeetingTrack, ensureMeetingEchoCancellation, meetingScreenCapture, takeCaptureTrack } from "./meeting-capture";
import { AvatarMotion } from "./avatarx/motion";
import { MeetingCamera } from "./meeting-camera";
import { readNotice, routeShares, shareTicket, type ShareNotice, type SharePlan } from "./meeting-share-routing";
import { MeetingQuality } from "./meeting-quality";
import { meetingPlaybackLevel, processMeetingSpeech } from "./meeting-speech";
import type { VideoBackground } from "./video-background";
import type { WorkspaceYjsClient } from "./yjs-client";

export interface MeetingMediaState {
  /** Voice and camera stay together. Screen streams are video-only. */
  local: MediaStream;
  voiceStatus?: VoiceStatus;
  /** A paused link has no video packets to recover. */
  pausedVisuals?: ReadonlyMap<string, { camera: boolean; screen: boolean }>;
  remote: ReadonlyMap<string, MediaStream>;
  localScreen?: MediaStream;
  remoteScreens?: ReadonlyMap<string, MediaStream>;
  legacyScreenIds?: ReadonlySet<string>;
  mic: boolean;
  cam: boolean;
  sharing: boolean;
  error: string | null;
  /** Per-peer telemetry for load tests. Never present it as a local error. */
  reconnectNeeded?: boolean;
  /** Only expose a meeting-wide recovery action when every link needs it. */
  allPeersInterrupted?: boolean;
  background?: VideoBackground["kind"];
  cameraPending?: boolean;
  screenPending?: boolean;
  deviceErrors?: Partial<Record<"mic" | "cam", string>>;
}

interface MeetingMediaOptions {
  voiceSeat?: VoiceSeat;
  camera?: MeetingCamera;
  avatarV2?: true;
  avatarPreset?: string;
  iceServers?: (relayOnly?: boolean) => Promise<RTCIceServer[] | undefined>;
  client: Pick<WorkspaceYjsClient, "onEvent" | "onState" | "sendHuddleSignal" | "connectionState"> &
    Partial<Pick<WorkspaceYjsClient, "reconnectNow">>;
  roomId: string;
  meetingId: string;
  selfId: string;
  onChange: (state: MeetingMediaState) => void;
}

interface Peer {
  id: string;
  key: string;
  remoteKey?: string;
  pc?: RTCPeerConnection;
  bundled?: boolean;
  snapshot?: DeviceSnapshot;
  recoveredCamera?: MediaStreamTrack;
  recoveredScreen?: MediaStreamTrack;
  waitingForVoice?: number;
  quality?: MeetingQuality;
  relayOnly: boolean;
  hasRelay?: boolean;
  skipCamera?: boolean;
  pauseCamera?: boolean;
  pauseScreen?: boolean;
  remoteCameraPaused?: boolean;
  remoteScreenPaused?: boolean;
  notice?: ShareNotice;
  route?: SharePlan;
  assistedStream?: MediaStream;
  cameraWatchdog?: number;
  cameraDelayed?: boolean;
  visualProbe?: number;
  visualRetryAt?: number;
  directFrames?: Set<MediaStreamTrack>;
  cameraNotice?: ShareNotice;
  cameraRoute?: SharePlan;
  assistedCamera?: MediaStream;
  avoidTicket?: string;
  waking?: boolean;
  retriedReception?: boolean;
  stalled?: boolean;
  confirmAfter?: number;
  retry?: number;
  retries: number;
  pending: Promise<void>;
  ice: RTCIceCandidateInit[];
  audio: boolean;
  video: boolean;
  /** Older clients replace the camera with a screen and omit this field. */
  screen?: boolean;
}

type Device = "mic" | "screen";
type DeviceSnapshot = Pick<HuddleParticipant, "userId" | "muted" | "cameraOn" | "screenSharing">;
const retryLimit = 2;

// Some WebViews only expose ICE state. Prefer the aggregate state when
// present, as ICE alone cannot confirm that DTLS has finished negotiating.
function connectionState(pc?: RTCPeerConnection) {
  if (!pc) return "new";
  const ice = pc.iceConnectionState;
  if (ice === "disconnected" || ice === "failed") return ice;
  return pc.connectionState ?? (ice === "completed" ? "connected" : ice);
}

function interrupted(peer: Peer) {
  const status = connectionState(peer.pc);
  return status === "failed" || status === "disconnected" || peer.retries > retryLimit;
}

function needsRecovery(peer: Peer) {
  return !!peer.stalled || interrupted(peer) || (peer.retries > 0 && connectionState(peer.pc) !== "connected");
}

function openConnection(relay: RTCIceServer[] = [], relayOnly = false) {
  const defaults = resolveDefaultIceServers();
  if (relay.length) {
    try {
      return connectWithServers([...relay, ...defaults], relayOnly);
    } catch {
      // An unsupported relay must not disable a working direct route.
    }
  }
  return connectWithServers(defaults);
}

function connectWithServers(iceServers: RTCIceServer[], relayOnly = false) {
  const open = (servers: RTCIceServer[]) => {
    // Re-check after stripping incompatible URLs. A relay-only connection
    // with nothing but STUN servers would never generate a candidate.
    const force = relayOnly && servers.some((s) => [s.urls].flat().some((url) => /^turns?:/i.test(url)));
    return new RTCPeerConnection({ iceServers: servers, ...(force && { iceTransportPolicy: "relay" }) });
  };
  try {
    return open(iceServers);
  } catch (error) {
    // Some WebKit builds reject the entire configuration when even one
    // TURN URL has a transport query. Only omit an implicit transport:
    // turn: defaults to UDP, turns: to TLS over TCP. Never downgrade TLS.
    if (!(error instanceof Error) || error.name !== "SyntaxError") throw error;
    const compatible = iceServers.flatMap((server) => {
      const urls = [server.urls].flat().flatMap((url) => {
        if (/^turn:.*\?transport=tcp$/i.test(url)) return [];
        return url.replace(/\?transport=(udp|tcp)$/i, "");
      });
      return urls.length ? [{ ...server, urls }] : [];
    });
    return open(compatible);
  }
}

async function addCandidate(pc: RTCPeerConnection, candidate: RTCIceCandidateInit) {
  try {
    await pc.addIceCandidate(candidate);
  } catch {
    // A browser can reject an individual candidate, e.g. an unsupported mDNS
    // address. Keep processing other routes and let ICE decide connectivity.
  }
}

function sameTracks(stream: MediaStream | undefined, tracks: MediaStreamTrack[]) {
  return stream && stream.getTracks().length === tracks.length && tracks.every((t) => stream.getTracks().includes(t));
}

// Both sides reserve the video transceivers in SDP order, even if the user
// joined with no devices. getReceivers() itself does not guarantee that order.
function videoSlots(pc: RTCPeerConnection) {
  return pc.getTransceivers().filter((t) => t.receiver.track.kind === "video");
}

/** Standard calls share one connection per peer. Device calls negotiate visuals on demand. */
export class MeetingMedia {
  private readonly peers = new Map<string, Peer>();
  private readonly hiddenCameras = new Set<string>();

  setCameraVisible(id: string, visible: boolean) {
    if (this.disposed || !this.options.voiceSeat?.visuals || visible !== this.hiddenCameras.has(id)) return;
    if (visible) this.hiddenCameras.delete(id);
    else this.hiddenCameras.add(id);
    const peer = this.peers.get(id);
    if (peer?.remoteKey) this.send(peer, "state");
  }
  private readonly remote = new Map<string, MediaStream>();
  private readonly remoteScreens = new Map<string, MediaStream>();
  private sharingIds = new Set<string>();
  private readonly unsubscribe: (() => void)[] = [];
  private disconnectSignaling?: () => void;
  private readonly devices: Partial<Record<Device, MediaStreamTrack>> = {};
  private unwatchDisplay?: () => void;
  private voice?: MediaStreamTrack;
  private closeVoice?: () => void;
  private readonly nativeVoicePeers = new Set<string>();
  private retryVoiceOnUnmute = false;
  private readonly audioChanges = new WeakMap<RTCRtpSender, symbol>();
  private readonly pendingVideo = new WeakMap<RTCRtpSender, Promise<void>>();
  private readonly deviceErrors: { mic?: string } = {};
  private readonly requests = { mic: 0, screen: 0 };
  private readonly distributed?: DistributedVoice;
  private voiceStatus?: VoiceStatus;
  private offlineDeadline?: number;
  readonly camera: MeetingCamera;
  readonly avatar?: AvatarMotion;
  private local = new MediaStream();
  private localScreen?: MediaStream;
  private screenPending = false;
  private ticket?: string;
  private cameraTicket?: string;
  private error: string | null = null;
  private disposed = false;

  private get voiceOnly() { return !!this.distributed && !this.options.voiceSeat?.visuals; }

  constructor(private readonly options: MeetingMediaOptions) {
    this.camera = options.camera ?? new MeetingCamera();
    if (options.voiceSeat) {
      const seat = options.voiceSeat.volunteer && !deviceCapacity() ? { ...options.voiceSeat, volunteer: false } : options.voiceSeat;
      this.options = { ...options, voiceSeat: seat };
      this.distributed = new DistributedVoice(seat, options.meetingId, options.selfId, state => {
        this.voiceStatus = state;
        this.emit();
      }, undefined, (id, pc) => this.attachBundle(id, pc),
        (id, pc, tracks) => this.recoverBundle(id, pc, tracks),
        id => this.peers.get(id)?.snapshot?.muted === false);
    }
    if (options.avatarV2) this.avatar = new AvatarMotion(options.selfId, options.avatarPreset ?? "architect");
  }

  // A dropped directVideo update must not strand an already decoding
  // receiver. The roster alone is insufficient. Only display fresh frames
  // from this live pair's own slots, never generate a forwarding grant.
  private recoverBundle(id: string, pc: RTCPeerConnection, frames: Set<MediaStreamTrack>) {
    const peer = this.peers.get(id);
    if (this.disposed || !peer?.bundled || peer.pc !== pc || !peer.snapshot ||
        connectionState(pc) !== "connected" || this.options.client.connectionState !== "connected") return;
    const [camera, screen] = videoSlots(pc);
    const fresh = (slot?: RTCRtpTransceiver) => {
      const t = slot?.receiver.track;
      return t?.readyState === "live" && !t.muted && frames.has(t) ? t : undefined;
    };
    if (peer.snapshot.cameraOn && !peer.video && !peer.recoveredCamera && !peer.remoteCameraPaused) {
      peer.recoveredCamera = fresh(camera);
      if (peer.recoveredCamera) this.visualFailure(peer, "camera_rebound");
    }
    if (peer.snapshot.screenSharing && !peer.screen && !peer.recoveredScreen && !peer.remoteScreenPaused) {
      peer.recoveredScreen = fresh(screen);
      if (peer.recoveredScreen) this.visualFailure(peer, "screen_rebound");
    }
    this.updateRemote(peer);
  }

  // The audio engine owns SDP, ICE and the lifetime of the shared PC.
  // The visual layer controls only the video senders and playback.
  private attachBundle(id: string, pc: RTCPeerConnection) {
    if (!this.peers.has(id)) this.connect(id);
    const peer = this.peers.get(id)!;
    window.clearTimeout(peer.waitingForVoice);
    peer.waitingForVoice = undefined;
    this.close(peer);
    peer.pc = pc;
    peer.bundled = true;
    peer.screen ??= false;
    const refresh = () => {
      if (peer.pc !== pc || this.disposed) return;
      if (connectionState(pc) === "connected") {
        this.connected(peer);
        void this.publishPeer(peer);
      } else this.emit();
    };
    const video = (event: RTCTrackEvent) => {
      if (event.track.kind === "video") {
        event.track.onmute = event.track.onunmute = () => {
          if (peer.pc !== pc) return;
          if (event.track.muted) {
            if (peer.recoveredCamera === event.track) peer.recoveredCamera = undefined;
            if (peer.recoveredScreen === event.track) peer.recoveredScreen = undefined;
          }
          this.updateRemote(peer);
        };
        if (peer.pc === pc) this.updateRemote(peer);
      }
    };
    pc.addEventListener("connectionstatechange", refresh);
    pc.addEventListener("iceconnectionstatechange", refresh);
    pc.addEventListener("track", video);
    this.send(peer, "ready");
    return () => {
      pc.removeEventListener("connectionstatechange", refresh);
      pc.removeEventListener("iceconnectionstatechange", refresh);
      pc.removeEventListener("track", video);
      if (peer.pc !== pc || this.disposed) return;
      this.close(peer);
      this.send(peer, "ready");
      this.emit();
    };
  }

  async start(stream: MediaStream, peerIds: readonly string[], sharingIds: readonly string[] = []): Promise<void> {
    if (this.disposed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    let initialCamera: MediaStreamTrack | undefined;
    for (const track of stream.getTracks()) {
      if (!track.enabled || track.readyState !== "live") track.stop();
      else if (track.kind === "audio" && !this.devices.mic) this.adopt("mic", track);
      else if (!this.voiceOnly && track.kind === "video" && !initialCamera) initialCamera = track;
      else track.stop();
    }
    this.camera.takeOver(initialCamera);
    let current = this.camera.snapshot().track;
    this.unsubscribe.push(this.camera.subscribe(() => {
      const next = this.camera.snapshot().track;
      if (current === next) return this.emit();
      current = next;
      void this.publishDevices();
    }));
    this.updateLocal();
    if (typeof RTCPeerConnection === "undefined") {
      this.error = "当前环境不支持多人音视频，请使用支持 WebRTC 的浏览器";
      this.emit();
      return;
    }
    const online = () => this.retryConnections(false);
    const foreground = () => { if (!document.hidden) online(); };
    if (typeof window !== "undefined") {
      if (this.distributed && typeof navigator !== "undefined") {
        const network = (navigator as Navigator & { connection?: EventTarget & { type?: string } }).connection;
        let last = network?.type;
        const changed = () => {
          if (last === network?.type) return;
          last = network?.type;
          online();
        };
        network?.addEventListener?.("change", changed);
        this.unsubscribe.push(() => network?.removeEventListener?.("change", changed));
      }
      window.addEventListener?.("online", online);
      this.unsubscribe.push(() => window.removeEventListener?.("online", online));
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", foreground);
      this.unsubscribe.push(() => document.removeEventListener("visibilitychange", foreground));
    }
    this.bindSignaling(this.options.client, this.options.roomId);
    this.syncPeers(peerIds, sharingIds);
  }

  // A session/organization change replaces signaling only. Keep both local
  // capture tracks and existing RTCPeerConnections (including their SDP keys).
  bindSignaling(client: MeetingMediaOptions["client"], roomId: string) {
    if (this.disposed) return;
    this.disconnectSignaling?.();
    this.options.client = client;
    this.options.roomId = roomId;
    this.distributed?.bind(client, roomId);
    if (this.voiceOnly) return;
    const { meetingId } = this.options;
    const offEvent = client.onEvent((event) => {
      if (event.type !== "huddle-signal" || event.signalType !== "media" || event.payload.action === "caption" ||
          event.roomId !== roomId || event.payload.meetingId !== meetingId) return;
      if (!!this.distributed !== (event.payload.directVideo === true)) return;
      const peer = this.peers.get(event.fromUserId);
      if (!peer) return;
      // Serialize SDP/ICE handling: applying a remote description is asynchronous.
      peer.pending = peer.pending.then(() => this.receive(peer, event.payload))
        .catch(() => { this.visualFailure(peer,"negotiation"); this.retry(peer, 2000); });
    });
    let offline = client.connectionState !== "connected";
    const ready = () => {
      clearTimeout(this.offlineDeadline);
      this.offlineDeadline = undefined;
      const resumed = offline;
      offline = false;
      for (const peer of this.peers.values()) {
        // A ready/ack exchange with the same keys cannot retransmit a lost
        // offer, answer or ICE candidates. Renew only unfinished attempts.
        if (peer.bundled) {
          this.send(peer, "ready");
          continue;
        }
        if (resumed && connectionState(peer.pc) !== "connected" && (peer.remoteKey || peer.retries)) {
          this.restart(peer, 0, !peer.relayOnly);
        } else if (interrupted(peer)) this.restart(peer);
        else {
          if (resumed && !peer.pc) this.retry(peer, 12000, true);
          this.send(peer, "ready");
        }
      }
    };
    const offState = client.onState((state) => {
      if (state === "connected") ready();
      else {
        offline = true;
        if (this.distributed) {
          // Keep direct media only. Never extend a forwarding grant when
          // the authenticated connection goes away.
          const expire = (all: boolean) => {
            for (const peer of this.peers.values()) {
              const active = peer.bundled || this.outboundCamera || this.ticket || peer.screen || peer.video;
              if (!all && active && this.voiceStatus?.role === "mesh" && !peer.route?.send && !peer.cameraRoute?.send &&
                  !peer.route?.watch && !peer.cameraRoute?.watch && connectionState(peer.pc) === "connected") continue;
              if (peer.bundled) peer.pc?.close();
              this.close(peer);
              peer.key = crypto.randomUUID();
              peer.remoteKey = undefined;
            }
            this.emit();
          };
          expire(false);
          this.offlineDeadline ??= window.setTimeout(() => expire(true), 8000);
        }
      }
    });
    this.disconnectSignaling = () => { offEvent(); offState(); };
    if (client.connectionState === "connected") ready();
  }

  syncPeers(ids: readonly string[], sharingIds: readonly string[] = [], roster?: readonly DeviceSnapshot[]): void {
    if (this.voiceOnly || this.disposed || !this.unsubscribe.length || typeof RTCPeerConnection === "undefined") return;
    const participants = new Set(ids);
    participants.delete(this.options.selfId);
    const resized = participants.size !== this.peers.size;
    this.sharingIds = new Set(sharingIds);
    for (const peer of this.peers.values()) {
      if (participants.has(peer.id)) {
        if (participants.size > 1 && peer.waitingForVoice) {
          window.clearTimeout(peer.waitingForVoice);
          peer.waitingForVoice = undefined;
        }
        if (peer.screen === undefined) this.updateRemote(peer);
        continue;
      }
      window.clearTimeout(peer.waitingForVoice);
      if (peer.bundled) peer.pc?.close();
      this.close(peer);
      this.peers.delete(peer.id);
      this.nativeVoicePeers.delete(peer.id);
    }
    for (const id of participants) {
      if (!this.peers.has(id)) this.connect(id, 0, false, false, participants.size === 1);
    }
    // The server snapshot can catch a missed peer device signal. Ask for
    // confirmation instead of opening a mic or camera based on a snapshot.
    for (const member of roster ?? []) {
      const peer = this.peers.get(member.userId);
      if (!peer) continue;
      peer.snapshot = member;
      if (peer.bundled) {
        if (!member.cameraOn) peer.recoveredCamera = undefined;
        if (!member.screenSharing) peer.recoveredScreen = undefined;
        this.updateRemote(peer);
      }
      if (!peer.remoteKey || connectionState(peer.pc) !== "connected") continue;
      const camera = !this.avatar && member.cameraOn;
      const matches = (this.distributed || peer.audio === !member.muted) && (peer.screen === undefined
        ? peer.video === (camera || member.screenSharing)
        : peer.video === camera && peer.screen === member.screenSharing);
      if (matches) peer.confirmAfter = undefined;
      else {
        const now = performance.now();
        peer.confirmAfter ??= now + 2500;
        if (now >= peer.confirmAfter) {
          this.send(peer, "ready");
          peer.confirmAfter = now + 15_000;
        }
      }
    }
    if (resized) for (const peer of this.peers.values()) this.updateQuality(peer);
    this.emit();
  }

  setMic(enabled: boolean, deviceId?: string): Promise<void> {
    return this.capture("mic", enabled, deviceId);
  }

  setCamera(enabled: boolean, deviceId?: string): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.voiceOnly) return Promise.resolve();
    return this.camera.setCamera(enabled, deviceId, this.avatar ? "economy" : undefined);
  }

  setShare(enabled: boolean): Promise<void> {
    if (this.voiceOnly) return Promise.resolve();
    if ((this.avatar || this.distributed) && enabled && this.screenPending) return Promise.resolve();
    return this.capture("screen", enabled);
  }

  deviceId(kind: "mic" | "cam") {
    const track = kind === "cam" ? this.camera.snapshot().source : this.devices.mic;
    return track?.getSettings().deviceId;
  }

  private retryDirectShare(peer: Peer, track?: MediaStreamTrack) {
    if (!track || !peer.route?.watch || peer.route.watch !== track) return false;
    // A frozen helper track can still report "live". Return to the original
    // presenter for the remainder of this presentation without resetting voice.
    peer.avoidTicket = peer.notice?.ticket;
    this.emit();
    return true;
  }

  // Presence and media signaling can arrive in either order. Request the
  // current device state first, without interrupting a working audio track.
  requestVideoState(id: string, share = false, track?: MediaStreamTrack): void {
    const peer = this.peers.get(id);
    const streams = share ? this.remoteScreens : this.remote;
    if (peer && share && this.retryDirectShare(peer, track)) return;
    if (peer && streams.get(id)?.getVideoTracks()[0] === track) this.send(peer, "ready");
  }

  // Only the tile still displaying this receiver can restart it. A late timeout
  // from a previous attempt must never tear down a newly connected peer.
  reconnectVideo(id: string, track?: MediaStreamTrack, share = false): void {
    const peer = this.peers.get(id);
    const streams = share ? this.remoteScreens : this.remote;
    if (peer && share && this.retryDirectShare(peer, track)) return;
    if (!peer || this.disposed || streams.get(id)?.getVideoTracks()[0] !== track) return;
    // The original route already failed to deliver frames. Try a relay
    // immediately, or reopen all routes if this was a relay-only attempt.
    this.restart(peer, 0, !peer.relayOnly);
  }

  retryConnections(manual = true): void {
    if (this.disposed) return;
    this.distributed?.resume();
    if (this.voiceOnly) return;
    const stalled = [...this.peers.values()].filter(needsRecovery);
    // After a network change the socket can remain OPEN without delivering
    // signals. Refresh it on explicit retry only when all peers are stalled.
    if (!this.distributed && manual && stalled.length && stalled.length === this.peers.size) {
      this.options.client.reconnectNow?.();
    }
    for (const peer of stalled) this.restart(peer, 0, !peer.relayOnly);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.distributed?.dispose();
    this.unwatchDisplay?.();
    this.devices.screen?.stop();
    delete this.devices.screen;
    this.localScreen = undefined;
    this.disconnectSignaling?.();
    clearTimeout(this.offlineDeadline);
    this.unsubscribe.forEach((unsubscribe) => unsubscribe());
    for (const peer of this.peers.values()) {
      window.clearTimeout(peer.waitingForVoice);
      this.close(peer);
    }
    this.peers.clear();
    this.camera.close();
    this.stopVoice();
    this.devices.mic?.stop();
  }

  private stopVoice() {
    this.nativeVoicePeers.clear();
    this.retryVoiceOnUnmute = false;
    this.closeVoice?.();
    this.closeVoice = undefined;
    this.voice = undefined;
  }

  private remoteSpeechLevel() {
    if (this.distributed) return this.distributed.playbackLevel();
    const now = performance.now();
    let level = 0;
    for (const peer of this.peers.values()) {
      if (!peer.audio || !peer.pc || connectionState(peer.pc) !== "connected") continue;
      const receiver = peer.pc.getReceivers().find((r) => r.track.kind === "audio");
      if (receiver) level = Math.max(level, meetingPlaybackLevel(receiver, now));
    }
    return level;
  }

  private routeVisuals(peers: Peer[]) {
    const remote = new Map(this.remote);
    const remoteScreens = new Map(this.remoteScreens);
    const seat = this.options.voiceSeat;
    if (!seat?.visuals) return {remote, remoteScreens};
    const capacity = deviceCapacity();
    const links = peers.map(peer => {
      const [camera, screen, forwarded, assisted] = peer.pc ? videoSlots(peer.pc) : [];
      const connected = connectionState(peer.pc) === "connected";
      const interrupted = needsRecovery(peer);
      const constrained = !!(peer.pauseCamera || peer.pauseScreen || this.distributed?.voicePressure(peer.id));
      const direct = peer.video ? camera?.receiver.track : undefined;
      return {
        screen: {
          id: peer.id, connected, interrupted,
          restored: !!screen && !!peer.directFrames?.has(screen.receiver.track), constrained: constrained || !!peer.remoteScreenPaused,
          remote: peer.avoidTicket && peer.avoidTicket === peer.notice?.ticket ? { ...peer.notice, helper: undefined } : peer.notice,
          direct: peer.screen ? screen?.receiver.track : undefined, forwarded: forwarded?.receiver.track,
        },
        camera: {
          id: peer.id, connected, remote: peer.cameraNotice, direct, forwarded: assisted?.receiver.track,
          restored: !!direct && !!peer.directFrames?.has(direct),
          interrupted: interrupted || !!peer.cameraDelayed || (!!peer.cameraRoute?.watch &&
            (!connected || !direct || direct.muted || (!!peer.visualProbe && !peer.directFrames?.has(direct)))),
          constrained: constrained || !!(peer.remoteCameraPaused || peer.skipCamera || this.hiddenCameras.has(peer.id)),
        },
      };
    });
    const assist = seat.volunteer && capacity > 0;
    const plans = routeShares(this.options.selfId, this.ticket, assist, links.map(l => l.screen), "screen", capacity);
    const cameras = routeShares(this.options.selfId, this.cameraTicket, assist && !this.ticket,
      links.map(l => l.camera), "camera", capacity);
    for (const peer of peers) {
      const plan = plans.get(peer.id)!;
      const previous = peer.route;
      const camera = cameras.get(peer.id)!;
      const priorCamera = peer.cameraRoute;
      if (camera.watch) {
        const stream = priorCamera?.watch === camera.watch && peer.assistedCamera;
        remote.set(peer.id, peer.assistedCamera = stream || new MediaStream([camera.watch]));
      } else peer.assistedCamera = undefined;
      peer.cameraRoute = camera;
      if (plan.watch) {
        const stream = previous?.watch === plan.watch && peer.assistedStream;
        remoteScreens.set(peer.id, peer.assistedStream = stream || new MediaStream([plan.watch]));
      } else peer.assistedStream = undefined;
      peer.route = plan;
      if (!peer.remoteKey) continue;
      // Idle seats exchange only readiness signals. Open a video connection
      // for a publisher or the two ends of an assigned forwarding hop.
      if (!peer.pc && !peer.waitingForVoice && !peer.waking && peer.retries <= retryLimit && (this.outboundCamera || this.ticket ||
        peer.screen || peer.video || peers.some(source => [source.notice, source.cameraNotice].some(n => n?.ticket &&
          (n.helper === peer.id || (assist && n.targets?.includes(peer.id))))))) {
        peer.waking = true;
        this.retry(peer, 12000, true);
        this.send(peer, "ready");
      }
      if (plan.send !== previous?.send || plan.skip !== previous?.skip || camera.send !== priorCamera?.send) {
        if (peer.pc) void this.publishPeer(peer);
        else this.send(peer, "state");
      } else if (JSON.stringify(plan.notice) !== JSON.stringify(previous?.notice) ||
          JSON.stringify(camera.notice) !== JSON.stringify(priorCamera?.notice)) this.send(peer, "state");
    }
    return {remote, remoteScreens};
  }

  private emit() {
    if (this.disposed) return;
    const { track, background, error, pending } = this.camera.snapshot();
    const legacyScreenIds = new Set<string>();
    for (const id of this.sharingIds) {
      const peer = this.peers.get(id);
      if (peer?.remoteKey && peer.screen === undefined) legacyScreenIds.add(id);
    }
    const peers = [...this.peers.values()];
    this.options.onChange({
      local: this.local, ...this.routeVisuals(peers), mic: !!this.devices.mic,
      localScreen: this.localScreen, legacyScreenIds,
      cam: !!track, background: background.kind, cameraPending: !!pending,
      sharing: !!this.devices.screen, screenPending: this.screenPending, error: this.voiceStatus?.error ?? this.error,
      ...(this.voiceStatus && { voiceStatus: this.voiceStatus }),
      ...(this.options.voiceSeat?.visuals && {
        pausedVisuals: new Map(peers.filter(p => p.remoteCameraPaused || p.remoteScreenPaused)
          .map(p => [p.id, { camera: !!p.remoteCameraPaused, screen: !!p.remoteScreenPaused }])),
      }),
      reconnectNeeded: peers.some((peer) => peer.retries > 0 || peer.stalled),
      allPeersInterrupted: peers.length > 0 && peers.every(needsRecovery),
      deviceErrors: { ...this.deviceErrors, cam: error },
    });
  }

  private adopt(kind: Device, track: MediaStreamTrack, display?: MediaStream) {
    this.devices[kind] = track;
    if (kind === "mic") {
      if ("contentHint" in track) track.contentHint = "speech";
      void ensureMeetingEchoCancellation(track);
      this.stopVoice();
      this.closeVoice = processMeetingSpeech(track, () => this.remoteSpeechLevel(), (voice) => {
        if (this.disposed || this.devices.mic !== track) return;
        this.voice = voice;
        void this.publishDevices();
      });
      const updateMute = () => {
        if (this.disposed || this.devices.mic !== track) return;
        if (track.muted) this.deviceErrors.mic = "麦克风输入暂停，请检查设备静音键或切换麦克风。";
        else delete this.deviceErrors.mic;
      };
      updateMute();
      const refresh = () => {
        if (this.disposed || this.devices.mic !== track) return;
        updateMute();
        this.emit();
        if (this.retryVoiceOnUnmute && !track.muted && track.enabled && track.readyState === "live") {
          this.retryVoiceOnUnmute = false;
          void this.publishDevices();
        }
      };
      track.addEventListener("mute", refresh);
      track.addEventListener("unmute", refresh);
    }
    const ended = () => {
      if (this.disposed || this.devices[kind] !== track) return;
      if (kind === "screen") {
        void this.capture(kind, false);
        return;
      }
      // A USB device may disappear while another one is opening. Don't
      // invalidate the user's pending replacement request in that case.
      delete this.devices[kind];
      this.stopVoice();
      this.deviceErrors.mic = "麦克风已断开，请重新连接或选择其他设备。";
      void this.publishDevices();
    };
    track.addEventListener("ended", ended, { once: true });
    if (display) {
      // Some browsers signal the picker/toolbar stop on the stream first.
      display.addEventListener?.("inactive", ended, { once: true });
      this.unwatchDisplay = () => {
        track.removeEventListener("ended", ended);
        display.removeEventListener?.("inactive", ended);
        this.unwatchDisplay = undefined;
      };
    }
  }

  private async capture(kind: Device, enabled: boolean, deviceId?: string) {
    if (this.disposed) return;
    const request = ++this.requests[kind];
    const previous = this.devices[kind];
    if (kind === "screen" && !enabled) this.screenPending = false;
    if (enabled) {
      if (previous && !deviceId) return;
      let track: MediaStreamTrack | undefined;
      try {
        let display: MediaStream | undefined;
        if (kind === "screen") {
          if (this.avatar || this.distributed) {
            this.screenPending = true;
            this.emit();
          }
          display = await navigator.mediaDevices.getDisplayMedia(this.distributed ? {
            ...meetingScreenCapture,
            video: { ...meetingScreenCapture.video, width: { max: 1920 }, height: { max: 1080 } },
          } : meetingScreenCapture);
          track = takeCaptureTrack(display, "video");
        } else {
          track = await captureMeetingTrack("audio", deviceId);
        }
        if (this.disposed || request !== this.requests[kind]) {
          track.stop();
          return;
        }
        if (kind === "screen" && "contentHint" in track) track.contentHint = "detail";
        if (kind !== "screen") delete this.deviceErrors[kind];
        if (kind === "screen") this.screenPending = false;
        this.adopt(kind, track, display);
      } catch (error) {
        track?.stop();
        if (!this.disposed && request === this.requests[kind]) {
          const reason = error instanceof DOMException ? error.name : "";
          if (kind === "screen") {
            this.screenPending = false;
            // The picker can use NotAllowedError for both rejection and dismissal.
            this.error = reason === "AbortError" ? null : reason === "NotAllowedError"
              ? "未开始共享。如需演示，请重新选择要共享的窗口或检查屏幕录制权限。"
              : "无法共享屏幕，请检查系统录屏权限或选择其他窗口。";
          } else {
            // An explicit switch is handled by the device chooser. Keep the
            // original track and the dialog open so the user can try again.
            if (deviceId) throw error;
            this.deviceErrors[kind] = mediaCaptureError("audio", error);
          }
          this.emit();
        }
        return;
      }
    } else {
      if (kind === "screen") this.unwatchDisplay?.();
      delete this.devices[kind];
      if (kind === "mic") {
        this.stopVoice();
        delete this.deviceErrors[kind];
      }
    }
    previous?.stop();
    this.error = null;
    await this.publishDevices();
  }

  private async publishDevices() {
    this.updateLocal();
    await Promise.all([...this.peers.values()].map(peer => this.publishPeer(peer)));
  }

  private async publishPeer(peer: Peer) {
    const pc = peer.pc;
    if (!pc) return;
    try {
      await this.replaceTracks(peer, pc);
      if (peer.pc === pc) {
        this.updateQuality(peer);
        this.send(peer, "state");
      }
    } catch {
      if (peer.pc === pc) this.retry(peer, 1000);
    }
  }

  // V2 camera input is local-only, even during track replacement or ICE recovery.
  private get outboundCamera() {
    return this.avatar ? undefined : this.camera.snapshot().track;
  }

  private updateLocal() {
    const { mic, screen } = this.devices;
    this.distributed?.setMic(this.voice ?? mic, mic);
    if (!this.outboundCamera) this.cameraTicket = undefined;
    else if (this.options.voiceSeat?.visuals && this.outboundCamera !== this.local.getVideoTracks()[0]) {
      this.cameraTicket = shareTicket(this.options.selfId);
    }
    const tracks = [mic, this.outboundCamera].filter((t): t is MediaStreamTrack => !!t);
    if (!sameTracks(this.local, tracks)) this.local = new MediaStream(tracks);
    if (!screen) {
      this.localScreen = undefined;
      this.ticket = undefined;
    } else if (!sameTracks(this.localScreen, [screen])) {
      this.localScreen = new MediaStream([screen]);
      if (this.options.voiceSeat?.visuals) this.ticket = shareTicket(this.options.selfId);
    }
    this.emit();
  }

  private async replaceAudio(peer: Peer, pc: RTCPeerConnection, sender: RTCRtpSender) {
    const mic = this.devices.mic;
    const track = this.nativeVoicePeers.has(peer.id) ? mic : this.voice ?? mic;
    // Camera and screen changes also publish devices. Keep a settled audio
    // sender untouched, but always queue a mute over an in-flight replacement.
    if (!this.audioChanges.has(sender) && sender.track === (track ?? null)) return;
    const change = Symbol();
    this.audioChanges.set(sender, change);
    const current = () => !this.disposed && peer.pc === pc && this.devices.mic === mic &&
      this.audioChanges.get(sender) === change;
    try {
      await sender.replaceTrack(track ?? null);
    } catch (error) {
      // A late failure must not reopen a muted/replaced microphone or
      // reconnect a sender whose newer update has already succeeded.
      if (!current()) return;
      if (track === mic) throw error;
      if (!mic || !mic.enabled || mic.readyState !== "live") return;
      if (mic.muted) {
        // The input is temporarily unavailable. Re-evaluate current peers
        // on hardware recovery, never revive a disconnected sender.
        this.retryVoiceOnUnmute = true;
        return;
      }
      // Only this peer rejected the processed format. Preserve the working
      // path for all other peers and remember the fallback across reconnects.
      this.nativeVoicePeers.add(peer.id);
      try {
        await sender.replaceTrack(mic);
      } catch (nativeError) {
        if (current()) throw nativeError;
      }
    } finally {
      if (this.audioChanges.get(sender) === change) this.audioChanges.delete(sender);
    }
  }

  private async replaceVideo(sender: RTCRtpSender, track: MediaStreamTrack | null) {
    // sender.track may lag a queued replaceTrack. A quick stop still needs
    // to enqueue null even if the previous start hasn't committed yet.
    if (sender.track === track && !this.pendingVideo.has(sender)) return;
    const change = sender.replaceTrack(track);
    this.pendingVideo.set(sender, change);
    try {
      await change;
    } catch (error) {
      if (this.pendingVideo.get(sender) === change) throw error;
    } finally {
      if (this.pendingVideo.get(sender) === change) this.pendingVideo.delete(sender);
    }
  }

  private replaceTracks(peer: Peer, pc: RTCPeerConnection) {
    const voice = pc.getTransceivers().find((t) => t.receiver.track.kind === "audio");
    const [camera, screen, forwarding, backup] = videoSlots(pc);
    const first = !this.avatar && peer.screen === undefined && this.devices.screen ? this.devices.screen : this.outboundCamera;
    return Promise.all([
      !this.distributed && voice && this.replaceAudio(peer, pc, voice.sender),
      camera && this.replaceVideo(camera.sender, peer.pauseCamera || peer.skipCamera ? null : first ?? null),
      screen && this.replaceVideo(screen.sender, peer.pauseScreen || (peer.route?.skip && !peer.visualProbe) ? null : this.devices.screen ?? null),
      forwarding && this.distributed && this.replaceVideo(forwarding.sender, peer.route?.send ?? null),
      backup && this.distributed && this.replaceVideo(backup.sender, peer.cameraRoute?.send ?? null),
    ]);
  }

  private connect(id: string, retries = 0, relayOnly = false, retriedReception = false, pair = false) {
    const peer: Peer = {
      id, key: crypto.randomUUID(), pending: Promise.resolve(), ice: [], audio: false, video: false, retries,
      relayOnly: !this.distributed && relayOnly, retriedReception,
    };
    this.peers.set(id, peer);
    if (this.distributed && pair) {
      // A camera can already be on at join. Give the authenticated pair
      // offer a chance before starting the backwards-compatible video PC.
      peer.waitingForVoice = window.setTimeout(() => {
        peer.waitingForVoice = undefined;
        if (this.peers.get(id) === peer && !peer.pc) this.emit();
      }, 2500);
    }
    this.retry(peer, 12000, true);
    this.send(peer, "ready");
  }

  private restart(peer: Peer, retries = 0, relayOnly = retries === 1 && !peer.relayOnly) {
    if (peer.bundled) {
      this.send(peer, "ready");
      this.distributed?.resume();
      return;
    }
    this.close(peer);
    this.connect(peer.id, retries, relayOnly, peer.retriedReception);
    this.emit();
  }

  private close(peer: Peer) {
    window.clearTimeout(peer.retry);
    peer.quality?.dispose();
    peer.quality = undefined;
    peer.stalled = false;
    peer.confirmAfter = undefined;
    peer.route = peer.notice = peer.assistedStream = undefined;
    window.clearTimeout(peer.cameraWatchdog);
    peer.cameraDelayed = false;
    peer.visualProbe = peer.visualRetryAt = peer.directFrames = undefined;
    peer.cameraRoute = peer.cameraNotice = peer.assistedCamera = undefined;
    peer.waking = false;
    peer.pauseCamera = peer.pauseScreen = peer.remoteCameraPaused = peer.remoteScreenPaused = false;
    this.avatar?.disconnect(peer.id);
    if (!peer.bundled) peer.pc?.close();
    peer.bundled = false;
    peer.recoveredCamera = peer.recoveredScreen = undefined;
    peer.pc = undefined;
    peer.ice = [];
    this.remote.delete(peer.id);
    this.remoteScreens.delete(peer.id);
  }

  // A new handshake revokes the forwarding ticket. Restart ICE in place
  // on the same visual PC so the helper can keep playing meanwhile.
  private probeVisual(peer: Peer) {
    const pc = peer.pc;
    if (!pc || peer.bundled || this.options.selfId >= peer.id || !this.distributed ||
        this.options.client.connectionState !== "connected" ||
        performance.now() < (peer.visualRetryAt ?? 0)) return;
    peer.visualRetryAt = performance.now() + 15000;
    peer.pending = peer.pending.then(async () => {
      if (peer.pc !== pc || connectionState(pc) === "connected") return;
      peer.visualProbe = (peer.visualProbe ?? 0) + 1;
      peer.directFrames = new Set();
      await pc.setLocalDescription(await pc.createOffer({iceRestart:true}));
      if (peer.pc === pc) this.send(peer, "offer", {sdp:pc.localDescription?.sdp, visualProbe:peer.visualProbe});
    }).catch(() => this.visualFailure(peer, "restart"));
  }

  private visualFailure(peer: Peer, stage: string) {
    if (!this.distributed || this.peers.get(peer.id) !== peer) return;
    console.warn("[meeting.rtc]", {reason:"visual_" + stage, state:connectionState(peer.pc),
      ice:peer.pc?.iceConnectionState, gathering:peer.pc?.iceGatheringState,
      camera:peer.video, screen:peer.screen, assisted:!!(peer.route?.watch || peer.cameraRoute?.watch)});
  }

  private async verifyVisual(peer: Peer, pc: RTCPeerConnection, track: MediaStreamTrack) {
    const verified = peer.directFrames;
    if (!verified || verified.has(track) || track.muted || connectionState(pc) !== "connected") return;
    try {
      const receiver = pc.getReceivers().find(r => r.track === track);
      if (!receiver) return;
      const decoded = async () => {
        const stats = await receiver.getStats();
        let count = 0;
        stats.forEach(s => { if (s.type === "inbound-rtp") count += s.framesDecoded ?? 0; });
        return count;
      };
      const before = await decoded();
      for (let n = 0; n < 6; n++) {
        await new Promise(resolve => window.setTimeout(resolve, 450));
        if (peer.pc !== pc || verified !== peer.directFrames || track.muted || verified.has(track)) return;
        if (await decoded() > before && peer.pc === pc && peer.directFrames === verified) {
          verified.add(track);
          this.emit();
          return;
        }
      }
      this.visualFailure(peer,"decode_stalled");
    } catch { this.visualFailure(peer,"stats_unavailable"); }
  }

  private retry(peer: Peer, delay: number, watchConnection = false) {
    if (this.peers.get(peer.id) !== peer || peer.retries > retryLimit) return;
    window.clearTimeout(peer.retry);
    peer.retry = window.setTimeout(() => {
      if (this.peers.get(peer.id) !== peer) return;
      if (watchConnection && connectionState(peer.pc) === "connected") {
        this.connected(peer);
        return;
      }
      // A new handshake invalidates the authenticated routing tickets. Keep
      // confirmed one-hop media alive while the direct ICE path is down.
      if (this.distributed && (peer.route?.watch || peer.route?.skip || peer.cameraRoute?.watch ||
          (this.cameraTicket && peer.cameraNotice?.watching === this.cameraTicket &&
           peer.cameraNotice.via && peer.cameraNotice.via === peer.cameraRoute?.notice.helper))) {
        this.probeVisual(peer);
        this.retry(peer, 4000, true);
        return;
      }
      // No handshake can be sent until signaling reconnects. Its resume
      // handler re-arms even the peers that have not sent an ack yet.
      if (this.options.client.connectionState !== "connected") return;
      // Only a successful connection or a local retry can reset the budget.
      // A fresh remote handshake must not cause endless mutual restarts.
      if (peer.retries === retryLimit) {
        peer.retries++;
        this.emit();
        return;
      }
      this.restart(peer, peer.retries + 1);
    }, delay * (1 + peer.retries / 2));
  }

  private connected(peer: Peer) {
    window.clearTimeout(peer.retry);
    window.clearTimeout(peer.cameraWatchdog);
    if (peer.visualProbe && peer.pc) {
      void this.publishPeer(peer);
      for (const {track} of peer.pc.getReceivers()) void this.verifyVisual(peer, peer.pc, track);
    }
    peer.cameraDelayed = false;
    const recovering = peer.retries > 0;
    peer.retries = 0;
    if (peer.pc && !peer.quality) {
      peer.quality = new MeetingQuality(peer.pc, {
        expected: () => {
          if ((typeof document !== "undefined" && document.hidden) || connectionState(peer.pc) !== "connected") return false;
          // A silent participant with a still slide may send no video for a
          // long time. Only probe an open mic or a set of muted receivers.
          if (peer.audio) return true;
          const tracks = [...(this.remote.get(peer.id)?.getTracks() ?? []), ...(this.remoteScreens.get(peer.id)?.getTracks() ?? [])];
          return tracks.length > 0 && tracks.every((track) => track.muted);
        },
        sync: () => this.send(peer, "ready"),
        stalled: (value, neverReceived) => {
          // A selected ICE pair alone is not evidence of incoming media.
          // Retry a silent initial path once. Never reset a working audio
          // path because a presentation is static or a camera is paused.
          if (value && neverReceived && !peer.relayOnly && peer.hasRelay && !peer.retriedReception) {
            peer.retriedReception = true;
            this.restart(peer, 0, true);
            return;
          }
          peer.stalled = value;
          this.emit();
        },
      }, this.distributed ? {
        voicePressure: () => this.distributed!.voicePressure(peer.id),
        pause: (camera, screen) => {
          peer.pauseCamera = camera;
          peer.pauseScreen = screen;
          this.emit();
          void this.publishPeer(peer);
        },
      } : undefined);
      this.updateQuality(peer);
    }
    this.updateRemote(peer, recovering);
    if (this.distributed) this.emit();
  }

  private updateQuality(peer: Peer) {
    if (!peer.quality) return;
    try {
      peer.quality.update(this.peers.size, peer.screen === undefined && !!this.devices.screen);
    } catch {
      // Optional sender tuning must not trigger a reconnect or block playback.
    }
  }

  private send(peer: Peer, action: string, fields: Record<string, unknown> = {}) {
    const { roomId, meetingId, client } = this.options;
    if (this.peers.get(peer.id) !== peer || client.connectionState !== "connected") return;
    const camera = !!this.outboundCamera;
    const screen = !!this.devices.screen;
    client.sendHuddleSignal(roomId, "media", {
      meetingId, action, key: peer.key, toKey: peer.remoteKey,
      ...(action === "ready" && { relayOnly: peer.relayOnly }),
      audio: !this.distributed && !!this.devices.mic, camera, screen, video: camera || screen, ...fields,
      ...(this.options.voiceSeat?.visuals && {
        directVideo: true, joinedAt: this.options.voiceSeat.joinedAt, wakeVideo: !!peer.waking,
        cameraPaused: camera && !!(peer.pauseCamera || peer.skipCamera),
        screenPaused: screen && !!peer.pauseScreen,
        skipCamera: this.hiddenCameras.has(peer.id),
        shareRoute: peer.route?.notice, cameraRoute: peer.cameraRoute?.notice ?? {},
      }),
    }, peer.id);
  }

  private updateRemote(peer: Peer, recovering = false) {
    if (!peer.pc || connectionState(peer.pc) !== "connected") return;
    const [camera, screen] = videoSlots(peer.pc);
    const legacyShare = peer.screen === undefined && this.sharingIds.has(peer.id);
    const tracks = peer.audio ? peer.pc.getReceivers().map((r) => r.track).filter((t) => t.kind === "audio") : [];
    if (!this.avatar && camera && !legacyShare &&
        (peer.video || peer.recoveredCamera === camera.receiver.track)) tracks.push(camera.receiver.track);
    const share = legacyShare && peer.video ? camera?.receiver.track : peer.screen ? screen?.receiver.track : peer.recoveredScreen;
    const previous = this.remoteScreens.get(peer.id);
    const unchanged = sameTracks(this.remote.get(peer.id), tracks);
    if (unchanged && previous?.getVideoTracks()[0] === share) {
      if (recovering) this.emit();
      return;
    }
    if (!unchanged) this.remote.set(peer.id, new MediaStream(tracks));
    if (!share) this.remoteScreens.delete(peer.id);
    else if (previous?.getVideoTracks()[0] !== share) this.remoteScreens.set(peer.id, new MediaStream([share]));
    this.emit();
  }

  private async createConnection(peer: Peer) {
    const relay = !this.distributed && this.options.iceServers ? await this.options.iceServers(peer.relayOnly).catch(() => undefined) : undefined;
    if (this.disposed || this.peers.get(peer.id) !== peer) return;
    peer.hasRelay = !!relay?.length;
    const pc = this.distributed ? connectWithServers(directIceServers()) : openConnection(relay, peer.relayOnly);
    peer.pc = pc;
    if (this.distributed) {
      // Without any candidate pair a browser may stay "new" indefinitely.
      // A working screen helper can suppress restarts, but the independent
      // camera slot still needs to request assistance.
      peer.cameraWatchdog = window.setTimeout(() => {
        if (peer.pc !== pc || connectionState(pc) === "connected") return;
        this.visualFailure(peer, "no_connection");
        peer.cameraDelayed = true;
        this.emit();
      }, 3000);
    }
    this.avatar?.connect(peer.id, pc);
    pc.ontrack = ({ track }) => {
      const refresh = () => {
        if (peer.pc !== pc) return;
        this.updateRemote(peer);
        if (peer.visualProbe) void this.verifyVisual(peer, pc, track);
        if (this.distributed) this.emit();
      };
      track.onunmute = refresh;
      if (this.distributed) track.onmute = refresh;
      refresh();
    };
    pc.onicecandidate = ({ candidate }) => {
      if (peer.pc !== pc || !candidate) return;
      // Read the fields directly for WebViews without RTCIceCandidate.toJSON.
      const { candidate: value, sdpMid, sdpMLineIndex, usernameFragment } = candidate;
      this.send(peer, "ice", { candidate: { candidate: value, sdpMid, sdpMLineIndex, usernameFragment } });
    };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = () => {
      if (peer.pc !== pc) return;
      const status = connectionState(pc);
      if (status === "connected") this.connected(peer);
      else if (status === "failed" || status === "disconnected") {
        peer.directFrames?.clear();
        this.visualFailure(peer, "disconnected");
        this.retry(peer, 4000, true);
        if (this.distributed) this.emit();
      }
    };
    return pc;
  }

  private async receive(peer: Peer, payload: Record<string, unknown>) {
    const { action, key, toKey, candidate, sdp } = payload;
    if (this.peers.get(peer.id) !== peer || typeof key !== "string") return;
    if (this.distributed) {
      if (!payload.directVideo || payload.audio !== false || typeof payload.screen !== "boolean" || payload.relayOnly) return;
      if (typeof sdp === "string" && (/^m=(?!video )/im.test(sdp) || /\btyp\s+relay\b/i.test(sdp))) return;
      if (candidate && /\btyp\s+relay\b/i.test(String((candidate as RTCIceCandidateInit).candidate))) return;
    }
    // A peer may rejoin with the same user ID. Bind SDP and ICE to this pair of attempts.
    if (action !== "ready" && toKey !== peer.key) return;
    const handshake = action === "ready" || action === "ack";
    const newAttempt = handshake && peer.remoteKey !== key;
    if (newAttempt) {
      if (!peer.bundled) this.close(peer);
      peer.remoteKey = key;
      // The peer initiating a fresh handshake chooses the route for both
      // ends. Retry once via TURN, then allow all paths again. Addresses
      // and credentials always come from our own seat, never the remote.
      if (action === "ready") peer.relayOnly = !this.distributed && payload.relayOnly === true;
      if (!peer.bundled) this.retry(peer, 12000, true);
    }
    if (peer.remoteKey !== key) return;
    peer.recoveredCamera = peer.recoveredScreen = undefined;
    peer.audio = !this.distributed && payload.audio === true;
    peer.screen = typeof payload.screen === "boolean" ? payload.screen : undefined;
    peer.video = peer.screen === undefined ? payload.video === true : payload.camera === true;
    if (this.distributed) {
      const skip = payload.skipCamera === true;
      if (peer.skipCamera !== skip) {
        peer.skipCamera = skip;
        if (peer.pc) void this.publishPeer(peer);
      }
      const notice = readNotice(payload.shareRoute);
      // Forwarding requires a live announcement from the actual publisher.
      const cameraNotice = readNotice(payload.cameraRoute);
      if (!payload.camera) cameraNotice.ticket = undefined;
      if (!payload.screen) notice.ticket = undefined;
      const changed = peer.remoteCameraPaused !== !!payload.cameraPaused || peer.remoteScreenPaused !== !!payload.screenPaused ||
        JSON.stringify(peer.notice) !== JSON.stringify(notice) ||
        JSON.stringify(peer.cameraNotice) !== JSON.stringify(cameraNotice);
      peer.cameraNotice = cameraNotice;
      peer.notice = notice;
      peer.remoteCameraPaused = !!payload.cameraPaused;
      peer.remoteScreenPaused = !!payload.screenPaused;
      if (changed) this.emit();
    }
    if (newAttempt) this.emit();
    if (peer.bundled) {
      if (action === "ready") this.send(peer, "ack");
      this.updateRemote(peer);
      if (handshake) void this.publishPeer(peer);
      return;
    }
    if (!newAttempt) this.updateRemote(peer);
    const offerer = this.options.selfId < peer.id;
    if (handshake) {
      if (this.distributed && payload.wakeVideo === true && !peer.waitingForVoice) peer.waking = true;
      if (action === "ready") this.send(peer, "ack");
      if (this.distributed && !peer.waking && !peer.pc) {
        window.clearTimeout(peer.retry);
        return;
      }
      if (peer.pc || !offerer) return;
      const pc = await this.createConnection(peer);
      if (!pc || this.peers.get(peer.id) !== peer) return;
      // An old peer only understands the combined video flag and uses a
      // single video slot. Otherwise reserve a second slot from the start.
      if (!this.distributed) pc.addTransceiver("audio", { direction: "sendrecv" });
      pc.addTransceiver("video", { direction: "sendrecv" });
      if (peer.screen !== undefined) pc.addTransceiver("video", { direction: "sendrecv" });
      if (this.distributed) {
        pc.addTransceiver("video", { direction: "sendrecv" });
        if (payload.cameraRoute) pc.addTransceiver("video", { direction: "sendrecv" });
      }
      await this.replaceTracks(peer, pc);
      await pc.setLocalDescription(await pc.createOffer());
      if (pc.signalingState !== "closed") this.send(peer, "offer", { sdp: pc.localDescription?.sdp });
      return;
    }
    if (action === "ice" && candidate && typeof candidate === "object") {
      if (peer.pc?.remoteDescription) await addCandidate(peer.pc, candidate);
      else if (peer.ice.length < 64) peer.ice.push(candidate);
      return;
    }
    if (typeof sdp !== "string") return;
    if (this.distributed && action === "answer" && peer.visualProbe && payload.visualProbe !== peer.visualProbe) return;
    if (action === "offer" && !offerer && peer.pc && this.distributed && typeof payload.visualProbe === "number" &&
        Number.isSafeInteger(payload.visualProbe) && payload.visualProbe > (peer.visualProbe ?? 0)) {
      const pc = peer.pc;
      peer.visualProbe = payload.visualProbe;
      peer.directFrames = new Set();
      await pc.setRemoteDescription({type:"offer",sdp});
      await this.replaceTracks(peer,pc);
      await pc.setLocalDescription(await pc.createAnswer());
      if (peer.pc === pc) this.send(peer,"answer",{sdp:pc.localDescription?.sdp,visualProbe:peer.visualProbe});
    } else if (action === "offer" && !offerer && !peer.pc) {
      const pc = await this.createConnection(peer);
      if (!pc || this.peers.get(peer.id) !== peer) return;
      await pc.setRemoteDescription({ type: "offer", sdp });
      for (const transceiver of pc.getTransceivers()) transceiver.direction = "sendrecv";
      await this.replaceTracks(peer, pc);
      await pc.setLocalDescription(await pc.createAnswer());
      if (pc.signalingState !== "closed") this.send(peer, "answer", { sdp: pc.localDescription?.sdp });
    } else if (action === "answer" && offerer && peer.pc?.signalingState === "have-local-offer") {
      await peer.pc.setRemoteDescription({ type: "answer", sdp });
    }
    const pc = peer.pc;
    if (pc?.remoteDescription) {
      for (const ice of peer.ice.splice(0)) await addCandidate(pc, ice);
    }
  }
}
