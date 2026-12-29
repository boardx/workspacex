import type { WorkspaceYjsClient } from "./yjs-client";
import { resolveDefaultIceServers } from "./webrtc-voice-mesh";

const sources = ["camera", "screen"] as const;
export type GridSource = (typeof sources)[number];
export type GridStreams = Partial<Record<GridSource, MediaStream>>;

interface Options {
  roomId: string;
  huddleId: string;
  selfId: string;
  client: Pick<WorkspaceYjsClient, "connectionState" | "onEvent" | "onState" | "sendHuddleSignal">;
  onChange: (streams: ReadonlyMap<string, GridStreams>) => void;
  onError: (message: string) => void;
}

interface Peer {
  id: string;
  key: string;
  remoteKey?: string;
  pc?: RTCPeerConnection;
  pending: Promise<void>;
  ice: RTCIceCandidateInit[];
  active: Record<GridSource, boolean>;
  timer?: ReturnType<typeof setTimeout>;
}

// Huddle has a separate spatial voice connection. Video needs to work even
// while the microphone permission prompt is pending or voice is disabled.
export class HuddleVideoMesh {
  private peers = new Map<string, Peer>();
  private tracks: Partial<Record<GridSource, MediaStreamTrack>> = {};
  private remote = new Map<string, GridStreams>();
  private unsubscribe: () => void;

  constructor(private readonly options: Options) {
    const { roomId, huddleId, client } = options;
    const offEvent = client.onEvent((event) => {
      if (
        event.type !== "huddle-signal" ||
        event.roomId !== roomId ||
        event.payload.gridHuddleId !== huddleId ||
        !["offer", "answer", "ice"].includes(event.signalType)
      )
        return;
      const peer = this.peers.get(event.fromUserId);
      if (!peer) return;
      peer.pending = peer.pending
        .then(() => this.receive(peer, event.payload))
        .catch(() => this.retry(peer));
    });
    const offState = client.onState((state) => {
      if (state === "connected") for (const peer of this.peers.values()) this.send(peer, "ready");
    });
    this.unsubscribe = () => {
      offEvent();
      offState();
    };
  }

  syncPeers(ids: readonly string[]) {
    const next = new Set(ids);
    next.delete(this.options.selfId);
    for (const [id, peer] of this.peers) {
      if (!next.has(id)) {
        this.peers.delete(id);
        this.reset(peer);
      }
    }
    for (const id of next) if (!this.peers.has(id)) this.connect(id);
  }

  setTrack(source: GridSource, track: MediaStreamTrack | null) {
    if ((this.tracks[source] ?? null) === track) return;
    if (track) this.tracks[source] = track;
    else delete this.tracks[source];
    for (const peer of this.peers.values()) {
      peer.pending = peer.pending
        .then(async () => {
          const pc = peer.pc;
          if (!pc) return;
          await this.publish(pc);
          if (peer.pc === pc) this.send(peer, "state");
        })
        .catch(() => this.retry(peer));
    }
  }

  close() {
    this.unsubscribe();
    this.remote.clear();
    for (const peer of this.peers.values()) this.release(peer);
    this.peers.clear();
    this.tracks = {};
  }

  private connect(id: string) {
    const peer: Peer = {
      id,
      key: crypto.randomUUID(),
      pending: Promise.resolve(),
      ice: [],
      active: { camera: false, screen: false },
    };
    this.peers.set(id, peer);
    this.retry(peer, 15000);
    this.send(peer, "ready");
  }

  // The user may still be present in another tab. Retire only this pair of
  // connection keys so the other end can discover a replacement immediately.
  private release(peer: Peer) {
    if (peer.remoteKey) this.send(peer, "bye");
    this.reset(peer);
  }

  private reset(peer: Peer) {
    clearTimeout(peer.timer);
    const pc = peer.pc;
    peer.pc = undefined;
    pc?.close();
    peer.ice = [];
    if (this.remote.delete(peer.id)) this.options.onChange(new Map(this.remote));
  }

  private retry(peer: Peer, delay = 4000) {
    if (this.peers.get(peer.id) !== peer) return;
    clearTimeout(peer.timer);
    peer.timer = setTimeout(() => {
      if (this.peers.get(peer.id) !== peer) return;
      // A participant may be on a minimized stage or an older voice-only
      // client. Don't interrupt the local preview for an idle invitation.
      if (peer.pc && (peer.active.camera || peer.active.screen)) {
        this.options.onError("参会者视频连接中断，正在重新连接。");
      }
      this.release(peer);
      this.connect(peer.id);
    }, delay);
  }

  private send(peer: Peer, action: string, fields: Record<string, unknown> = {}) {
    const { roomId, huddleId, client } = this.options;
    if (this.peers.get(peer.id) !== peer || client.connectionState !== "connected") return;
    const signal =
      action === "ice" ? "ice" : action === "answer" || action === "ack" ? "answer" : "offer";
    client.sendHuddleSignal(
      roomId,
      signal,
      {
        gridHuddleId: huddleId,
        action,
        key: peer.key,
        toKey: peer.remoteKey,
        camera: !!this.tracks.camera,
        screen: !!this.tracks.screen,
        ...fields,
      },
      peer.id,
    );
  }

  // Reserve two transceivers in fixed SDP order, even for a viewer with no
  // capture devices. Toggling either sender never displaces the other.
  private async publish(pc: RTCPeerConnection) {
    const slots = pc.getTransceivers();
    if (slots.length !== sources.length) throw new Error("Unexpected video negotiation");
    await Promise.all(
      sources.map((source, i) => {
        const sender = slots[i]!.sender;
        const track = this.tracks[source] ?? null;
        if (sender.track !== track) return sender.replaceTrack(track);
      }),
    );
  }

  private display(peer: Peer) {
    if (peer.pc?.connectionState !== "connected") return;
    const streams: GridStreams = {};
    const slots = peer.pc.getTransceivers();
    const prev = this.remote.get(peer.id);
    sources.forEach((source, i) => {
      const track = slots[i]?.receiver.track;
      if (!peer.active[source] || !track || track.readyState !== "live") return;
      const current = prev?.[source];
      streams[source] = current?.getVideoTracks()[0] === track ? current : new MediaStream([track]);
    });
    if (sources.every((source) => streams[source] === prev?.[source])) return;
    if (streams.camera || streams.screen) this.remote.set(peer.id, streams);
    else this.remote.delete(peer.id);
    this.options.onChange(new Map(this.remote));
  }

  private create(peer: Peer) {
    const pc = new RTCPeerConnection({ iceServers: resolveDefaultIceServers() });
    pc.onicecandidate = ({ candidate }) => {
      if (peer.pc === pc && candidate) this.send(peer, "ice", { candidate: candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (peer.pc !== pc) return;
      if (pc.connectionState === "connected") {
        clearTimeout(peer.timer);
        this.display(peer);
      } else if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.retry(peer);
      }
    };
    return pc;
  }

  private async receive(peer: Peer, frame: Record<string, unknown>) {
    const { action, key, toKey, description, candidate } = frame;
    if (this.peers.get(peer.id) !== peer || typeof key !== "string" || !key) return;
    // Signals fan out to every tab for a user. Only the initial ready can be
    // unaddressed. Pin the first handshake even while waiting for an offer.
    if (toKey !== peer.key && !(action === "ready" && toKey === undefined)) return;
    const handshake = action === "ready" || action === "ack";
    if (handshake && !peer.remoteKey) {
      peer.remoteKey = key;
      this.retry(peer, 15000);
    }
    if (peer.remoteKey !== key) return;
    if (action === "bye") {
      this.reset(peer);
      this.connect(peer.id);
      return;
    }
    peer.active = { camera: frame.camera === true, screen: frame.screen === true };
    this.display(peer);
    const offerer = this.options.selfId < peer.id;
    if (handshake) {
      if (action === "ready") this.send(peer, "ack");
      if (peer.pc || !offerer) return;
      const pc = this.create(peer);
      peer.pc = pc;
      sources.forEach(() => pc.addTransceiver("video", { direction: "sendrecv" }));
      await this.publish(pc);
      await pc.setLocalDescription(await pc.createOffer());
      if (peer.pc === pc) this.send(peer, "offer", { description: pc.localDescription?.sdp });
      return;
    }
    if (action === "ice" && candidate && typeof candidate === "object") {
      if (peer.pc?.remoteDescription) await peer.pc.addIceCandidate(candidate);
      else if (peer.ice.length < 64) peer.ice.push(candidate);
      return;
    }
    if (typeof description !== "string") return;
    if (action === "offer" && !offerer && !peer.pc) {
      const pc = this.create(peer);
      peer.pc = pc;
      await pc.setRemoteDescription({ type: "offer", sdp: description });
      for (const slot of pc.getTransceivers()) slot.direction = "sendrecv";
      await this.publish(pc);
      await pc.setLocalDescription(await pc.createAnswer());
      if (peer.pc === pc) this.send(peer, "answer", { description: pc.localDescription?.sdp });
    } else if (action === "answer" && offerer && peer.pc?.signalingState === "have-local-offer") {
      await peer.pc.setRemoteDescription({ type: "answer", sdp: description });
    }
    const pc = peer.pc;
    if (pc?.remoteDescription) {
      for (const ice of peer.ice.splice(0)) await pc.addIceCandidate(ice);
    }
  }
}
