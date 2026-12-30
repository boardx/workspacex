"use client";

import { resolveDefaultIceServers } from "./webrtc-voice-mesh";
import { mediaCaptureError } from "./meeting-device-error";
import { captureMeetingTrack, takeCaptureTrack } from "./meeting-capture";
import { MeetingCamera } from "./meeting-camera";
import { hasRecentSpeech, processMeetingSpeech } from "./meeting-speech";
import type { VideoBackground } from "./video-background";
import type { WorkspaceYjsClient } from "./yjs-client";

export interface MeetingMediaState {
  local: MediaStream;
  remote: ReadonlyMap<string, MediaStream>;
  mic: boolean;
  cam: boolean;
  sharing: boolean;
  error: string | null;
  background?: VideoBackground["kind"];
  cameraPending?: boolean;
  deviceErrors?: Partial<Record<"mic" | "cam", string>>;
}

interface MeetingMediaOptions {
  camera?: MeetingCamera;
  client: Pick<WorkspaceYjsClient, "onEvent" | "onState" | "sendHuddleSignal" | "connectionState">;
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
  retry?: number;
  pending: Promise<void>;
  ice: RTCIceCandidateInit[];
  audio: boolean;
  video: boolean;
}

type Device = "mic" | "screen";
const connectionError = "部分参会者的音视频连接中断，正在重连";

function sameTracks(stream: MediaStream | undefined, tracks: MediaStreamTrack[]) {
  return stream && stream.getTracks().length === tracks.length && tracks.every((t) => stream.getTracks().includes(t));
}

/** A meeting owns its capture tracks and a single audio/video peer connection per other participant. */
export class MeetingMedia {
  private readonly peers = new Map<string, Peer>();
  private readonly remote = new Map<string, MediaStream>();
  private readonly unsubscribe: (() => void)[] = [];
  private disconnectSignaling?: () => void;
  private readonly devices: Partial<Record<Device, MediaStreamTrack>> = {};
  private unwatchDisplay?: () => void;
  private voice?: MediaStreamTrack;
  private closeVoice?: () => void;
  private readonly nativeVoicePeers = new Set<string>();
  private retryVoiceOnUnmute = false;
  private readonly audioChanges = new WeakMap<RTCRtpSender, number>();
  private readonly deviceErrors: { mic?: string } = {};
  private readonly requests = { mic: 0, screen: 0 };
  readonly camera: MeetingCamera;
  private local = new MediaStream();
  private error: string | null = null;
  private disposed = false;

  constructor(private readonly options: MeetingMediaOptions) {
    this.camera = options.camera ?? new MeetingCamera();
  }

  async start(stream: MediaStream, peerIds: readonly string[]): Promise<void> {
    if (this.disposed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    let initialCamera: MediaStreamTrack | undefined;
    for (const track of stream.getTracks()) {
      if (!track.enabled || track.readyState !== "live") track.stop();
      else if (track.kind === "audio" && !this.devices.mic) this.adopt("mic", track);
      else if (track.kind === "video" && !initialCamera) initialCamera = track;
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
    this.bindSignaling(this.options.client, this.options.roomId);
    this.syncPeers(peerIds);
  }

  // A session/organization change replaces signaling only. Keep both local
  // capture tracks and existing RTCPeerConnections (including their SDP keys).
  bindSignaling(client: MeetingMediaOptions["client"], roomId: string) {
    if (this.disposed) return;
    this.disconnectSignaling?.();
    this.options.client = client;
    this.options.roomId = roomId;
    const { meetingId } = this.options;
    const offEvent = client.onEvent((event) => {
      if (event.type !== "huddle-signal" || event.signalType !== "media" || event.payload.action === "caption" ||
          event.roomId !== roomId || event.payload.meetingId !== meetingId) return;
      const peer = this.peers.get(event.fromUserId);
      if (!peer) return;
      // Serialize SDP/ICE handling: applying a remote description is asynchronous.
      peer.pending = peer.pending.then(() => this.receive(peer, event.payload))
        .catch(() => this.retry(peer, 2000));
    });
    const ready = () => { for (const peer of this.peers.values()) this.send(peer, "ready"); };
    const offState = client.onState((state) => { if (state === "connected") ready(); });
    this.disconnectSignaling = () => { offEvent(); offState(); };
    if (client.connectionState === "connected") ready();
  }

  syncPeers(ids: readonly string[]): void {
    if (this.disposed || !this.unsubscribe.length || typeof RTCPeerConnection === "undefined") return;
    const participants = new Set(ids);
    participants.delete(this.options.selfId);
    for (const peer of this.peers.values()) {
      if (participants.has(peer.id)) continue;
      this.close(peer);
      this.peers.delete(peer.id);
      this.nativeVoicePeers.delete(peer.id);
    }
    for (const id of participants) {
      if (!this.peers.has(id)) this.connect(id);
    }
    this.emit();
  }

  setMic(enabled: boolean, deviceId?: string): Promise<void> {
    return this.capture("mic", enabled, deviceId);
  }

  setCamera(enabled: boolean, deviceId?: string): Promise<void> {
    if (this.disposed) return Promise.resolve();
    return this.camera.setCamera(enabled, deviceId);
  }

  setShare(enabled: boolean): Promise<void> {
    return this.capture("screen", enabled);
  }

  deviceId(kind: "mic" | "cam") {
    const track = kind === "cam" ? this.camera.snapshot().source : this.devices.mic;
    return track?.getSettings().deviceId;
  }

  // Presence and media signaling can arrive in either order. Request the
  // current device state first, without interrupting a working audio track.
  requestVideoState(id: string): void {
    const peer = this.peers.get(id);
    if (peer && !this.remote.get(id)?.getVideoTracks().length) this.send(peer, "ready");
  }

  // Only the tile still displaying this receiver can restart it. A late timeout
  // from a previous attempt must never tear down a newly connected peer.
  reconnectVideo(id: string, track?: MediaStreamTrack): void {
    const peer = this.peers.get(id);
    if (!peer || this.disposed || this.remote.get(id)?.getVideoTracks()[0] !== track) return;
    this.close(peer);
    this.connect(id);
    this.emit();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unwatchDisplay?.();
    this.devices.screen?.stop();
    delete this.devices.screen;
    this.disconnectSignaling?.();
    this.unsubscribe.forEach((unsubscribe) => unsubscribe());
    for (const peer of this.peers.values()) this.close(peer);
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

  private remoteTalking() {
    const now = performance.now();
    for (const peer of this.peers.values()) {
      if (!peer.audio || peer.pc?.connectionState !== "connected") continue;
      const receiver = peer.pc.getReceivers().find((r) => r.track.kind === "audio");
      if (receiver?.getSynchronizationSources?.().some((s) => hasRecentSpeech(s, now))) return true;
    }
    return false;
  }

  private emit() {
    if (this.disposed) return;
    if (this.error === connectionError && [...this.peers.values()].every((peer) => peer.pc?.connectionState === "connected")) {
      this.error = null;
    }
    const { track, background, error, pending } = this.camera.snapshot();
    this.options.onChange({
      local: this.local, remote: new Map(this.remote), mic: !!this.devices.mic,
      cam: !!track, background: background.kind, cameraPending: !!pending,
      sharing: !!this.devices.screen, error: this.error,
      deviceErrors: { ...this.deviceErrors, cam: error },
    });
  }

  private adopt(kind: Device, track: MediaStreamTrack, display?: MediaStream) {
    this.devices[kind] = track;
    if (kind === "mic") {
      if ("contentHint" in track) track.contentHint = "speech";
      this.stopVoice();
      this.closeVoice = processMeetingSpeech(track, () => this.remoteTalking(), (voice) => {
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
    if (enabled) {
      if (previous && !deviceId) return;
      let track: MediaStreamTrack | undefined;
      try {
        let display: MediaStream | undefined;
        if (kind === "screen") {
          display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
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
        this.adopt(kind, track, display);
      } catch (error) {
        track?.stop();
        if (!this.disposed && request === this.requests[kind]) {
          const reason = error instanceof DOMException ? error.name : "";
          if (kind === "screen") {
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
    await Promise.all([...this.peers.values()].map(async (peer) => {
      const pc = peer.pc;
      if (!pc) return;
      try {
        await this.replaceTracks(peer, pc);
        if (peer.pc === pc) this.send(peer, "state");
      } catch {
        if (peer.pc === pc) this.retry(peer, 1000);
      }
    }));
  }

  private updateLocal() {
    const { mic, screen } = this.devices;
    const { source, track: cam } = this.camera.snapshot();
    if (source) source.enabled = !screen;
    if (cam) cam.enabled = !screen;
    const tracks = [mic, screen ?? cam].filter((t): t is MediaStreamTrack => !!t);
    if (!sameTracks(this.local, tracks)) this.local = new MediaStream(tracks);
    this.emit();
  }

  private async replaceAudio(peer: Peer, pc: RTCPeerConnection, sender: RTCRtpSender) {
    const change = (this.audioChanges.get(sender) ?? 0) + 1;
    this.audioChanges.set(sender, change);
    const mic = this.devices.mic;
    const track = this.nativeVoicePeers.has(peer.id) ? mic : this.voice ?? mic;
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
    }
  }

  private replaceTracks(peer: Peer, pc: RTCPeerConnection) {
    return Promise.all(pc.getTransceivers().map(({ sender, receiver }) => {
      if (receiver.track.kind === "audio") return this.replaceAudio(peer, pc, sender);
      return sender.replaceTrack(this.devices.screen ?? this.camera.snapshot().track ?? null);
    }));
  }

  private connect(id: string) {
    const peer: Peer = {
      id, key: crypto.randomUUID(), pending: Promise.resolve(), ice: [], audio: false, video: false,
    };
    this.peers.set(id, peer);
    this.retry(peer, 12000);
    this.send(peer, "ready");
  }

  private close(peer: Peer) {
    window.clearTimeout(peer.retry);
    peer.pc?.close();
    peer.pc = undefined;
    peer.ice = [];
    this.remote.delete(peer.id);
  }

  private retry(peer: Peer, delay: number) {
    if (this.peers.get(peer.id) !== peer) return;
    window.clearTimeout(peer.retry);
    peer.retry = window.setTimeout(() => {
      this.close(peer);
      this.connect(peer.id);
      this.error ??= connectionError;
      this.emit();
    }, delay);
  }

  private send(peer: Peer, action: string, fields: Record<string, unknown> = {}) {
    const { roomId, meetingId, client } = this.options;
    if (this.peers.get(peer.id) !== peer || client.connectionState !== "connected") return;
    client.sendHuddleSignal(roomId, "media", {
      meetingId, action, key: peer.key, toKey: peer.remoteKey,
      audio: !!this.devices.mic, video: !!(this.camera.snapshot().track || this.devices.screen), ...fields,
    }, peer.id);
  }

  private updateRemote(peer: Peer) {
    if (peer.pc?.connectionState !== "connected") return;
    const tracks = peer.pc.getReceivers().map((r) => r.track)
      .filter((track) => track.kind === "audio" ? peer.audio : peer.video);
    if (sameTracks(this.remote.get(peer.id), tracks)) return;
    this.remote.set(peer.id, new MediaStream(tracks));
    this.emit();
  }

  private createConnection(peer: Peer) {
    const pc = new RTCPeerConnection({ iceServers: resolveDefaultIceServers() });
    peer.pc = pc;
    pc.ontrack = ({ track }) => {
      const refresh = () => {
        if (peer.pc === pc) this.updateRemote(peer);
      };
      track.onunmute = refresh;
      refresh();
    };
    pc.onicecandidate = ({ candidate }) => {
      if (peer.pc === pc && candidate) this.send(peer, "ice", { candidate: candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (peer.pc !== pc) return;
      if (pc.connectionState === "connected") {
        window.clearTimeout(peer.retry);
        this.updateRemote(peer);
      } else if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.retry(peer, 4000);
      }
    };
    return pc;
  }

  private async receive(peer: Peer, payload: Record<string, unknown>) {
    const { action, key, toKey, candidate, sdp } = payload;
    if (this.peers.get(peer.id) !== peer || typeof key !== "string") return;
    // A peer may rejoin with the same user ID. Bind SDP and ICE to this pair of attempts.
    if (action !== "ready" && toKey !== peer.key) return;
    const handshake = action === "ready" || action === "ack";
    if (handshake && peer.remoteKey !== key) {
      this.close(peer);
      peer.remoteKey = key;
      this.retry(peer, 12000);
      this.emit();
    }
    if (peer.remoteKey !== key) return;
    peer.audio = payload.audio === true;
    peer.video = payload.video === true;
    this.updateRemote(peer);
    const offerer = this.options.selfId < peer.id;
    if (handshake) {
      if (action === "ready") this.send(peer, "ack");
      if (peer.pc || !offerer) return;
      const pc = this.createConnection(peer);
      // Reserve both m-lines even for listen-only joins. Device changes need no new SDP.
      pc.addTransceiver("audio", { direction: "sendrecv" });
      pc.addTransceiver("video", { direction: "sendrecv" });
      await this.replaceTracks(peer, pc);
      await pc.setLocalDescription(await pc.createOffer());
      if (pc.signalingState !== "closed") this.send(peer, "offer", { sdp: pc.localDescription?.sdp });
      return;
    }
    if (action === "ice" && candidate && typeof candidate === "object") {
      if (peer.pc?.remoteDescription) await peer.pc.addIceCandidate(candidate);
      else if (peer.ice.length < 64) peer.ice.push(candidate);
      return;
    }
    if (typeof sdp !== "string") return;
    if (action === "offer" && !offerer && !peer.pc) {
      const pc = this.createConnection(peer);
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
      for (const ice of peer.ice.splice(0)) await pc.addIceCandidate(ice);
    }
  }
}
