// AXMC v1. A lost sample never blocks the next pose. No media or identity in the payload.
export function decodeMotion(packet: ArrayBuffer, previous?: number) {
  if (packet.byteLength !== 58) return;
  const data = new Uint8Array(packet);
  if (data[0] !== 0xa2) return;
  const sequence = new DataView(packet).getUint16(1, true);
  if (previous !== undefined) {
    const step = (sequence - previous) & 0xffff;
    if (!step || step >= 0x8000) return;
  }
  const angle = (index: number) => (data[index + 3]! - 128) / 127;
  const weight = (index: number) => data[index + 6]! / 255;
  return {
    sequence, yaw: angle(0), pitch: angle(1), roll: angle(2),
    blink: (weight(9) + weight(10)) / 2,
    gazeX: (weight(13) + weight(16) - weight(14) - weight(15)) / 2,
    mouth: weight(25), smile: (weight(44) + weight(45)) / 2,
  };
}

interface Sample {
  pose: NonNullable<ReturnType<typeof decodeMotion>>;
  at: number;
}

interface Remote {
  motion: RTCDataChannel;
  appearance: RTCDataChannel;
  preset?: string;
  sample?: Sample;
}

export class AvatarMotion {
  private readonly peers = new Map<string, Remote>();
  private local?: Sample;
  private sequence = 0;

  constructor(readonly selfId: string, private selected: string) {}

  get preset() { return this.selected; }

  setPreset(value: string) {
    if (value === this.selected || !/^[a-z_]{1,32}$/.test(value)) return;
    this.selected = value;
    for (const { appearance } of this.peers.values()) {
      if (appearance.readyState === "open") {
        try { appearance.send(value); } catch { /* A reconnect announces the current preset. */ }
      }
    }
  }

  nextSequence() {
    return this.sequence++ & 0xffff;
  }

  connect(id: string, pc: RTCPeerConnection) {
    this.disconnect(id);
    // Negotiated on both endpoints before SDP. Never open a fallback camera sender.
    let motion: RTCDataChannel | undefined;
    try {
      motion = pc.createDataChannel("axmc-v1", { id: 2, negotiated: true, ordered: false, maxRetransmits: 0 });
      const appearance = pc.createDataChannel("avatar-preset", { id: 4, negotiated: true });
      const peer: Remote = { motion, appearance };
      this.peers.set(id, peer);
      appearance.onopen = () => {
        if (appearance.readyState === "open") appearance.send(this.preset);
      };
      appearance.onmessage = ({ data }) => {
        // Only a preset key from our local catalogue, never a URL or a model.
        if (typeof data === "string" && /^[a-z_]{1,32}$/.test(data)) peer.preset = data;
      };
      motion.binaryType = "arraybuffer";
      motion.onmessage = ({ data }) => {
        if (!(data instanceof ArrayBuffer)) return;
        const at = performance.now();
        const last = peer.sample;
        const pose = decodeMotion(data, last && at - last.at < 5000 ? last.pose.sequence : undefined);
        if (pose) peer.sample = { pose, at };
      };
    } catch {
      motion?.close(); // Voice-only WebViews can still join.
    }
  }

  disconnect(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    for (const channel of [peer.motion, peer.appearance]) {
      channel.onmessage = channel.onopen = null;
      channel.close();
    }
  }

  publish(packet?: ArrayBuffer) {
    if (!packet) {
      this.local = undefined;
      return;
    }
    const pose = decodeMotion(packet);
    if (!pose) return;
    this.local = { pose, at: performance.now() };
    for (const { motion } of this.peers.values()) {
      if (motion.readyState !== "open" || motion.bufferedAmount > packet.byteLength * 2) continue;
      try { motion.send(packet); } catch { /* SCTP closed during a reconnect. */ }
    }
  }

  read(id: string, now: number) {
    const mine = id === this.selfId;
    const peer = this.peers.get(id);
    const sample = mine ? this.local : peer?.sample;
    return {
      preset: mine ? this.preset : peer?.preset,
      pose: sample && now - sample.at < 600 ? sample.pose : undefined,
    };
  }
}
