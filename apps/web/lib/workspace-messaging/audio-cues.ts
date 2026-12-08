"use client";

/**
 * Lightweight Web Audio API synthesized notification chimes (zero external audio files)
 * + Browser Desktop Notification API helper + 3D spatial audio gain computation.
 */
export function playNotificationChime(kind: "message" | "mention" | "huddle" | "system" = "message"): void {
  if (typeof window === "undefined") return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    const freqMap = {
      message: [587.33, 880],
      mention: [659.25, 987.77],
      huddle: [523.25, 659.25, 783.99],
      system: [440, 554.37],
    } as const;
    const notes = freqMap[kind];
    osc.type = "sine";
    notes.forEach((freq, idx) => {
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
    });
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + notes.length * 0.08 + 0.14);
    osc.start(now);
    osc.stop(now + notes.length * 0.08 + 0.16);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Autoplay policy may block before user gesture; fail silently.
  }
}

export async function requestDesktopNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "granted") return "granted";
  try {
    return await Notification.requestPermission();
  } catch {
    return "denied";
  }
}

export function showDesktopNotification(title: string, body: string, onClick?: () => void): void {
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  if (typeof document !== "undefined" && document.visibilityState === "visible") return;
  try {
    const notice = new Notification(title, { body, silent: true });
    notice.onclick = () => {
      window.focus();
      onClick?.();
      notice.close();
    };
  } catch {
    // ignore unsupported environment
  }
}

export const SEAT_COORDINATES: readonly { x: number; z: number; ry: number; label: string }[] = [
  { x: -2.05, z: 0.3, ry: Math.PI / 2, label: "左 1" },
  { x: 2.18, z: 0.3, ry: -Math.PI / 2, label: "右 1" },
  { x: 0.1, z: 2.1, ry: Math.PI, label: "前 1" },
  { x: 0.1, z: -1.21, ry: 0, label: "主位" },
  { x: -2.05, z: 1.35, ry: Math.PI / 2.4, label: "左 2" },
  { x: 2.18, z: 1.35, ry: -Math.PI / 2.4, label: "右 2" },
  { x: -1.1, z: 2.1, ry: Math.PI * 0.92, label: "前 2" },
  { x: 1.25, z: 2.1, ry: -Math.PI * 0.92, label: "前 3" },
];

/**
 * Computes distance-attenuated spatial audio gain [0.25, 1.0] between two seats
 * in the 3D meeting room so nearby teammates sound closer and pan naturally.
 */
export function computeSpatialAudioGain(selfSeatIndex: number, peerSeatIndex: number): { gain: number; pan: number } {
  const self = SEAT_COORDINATES[selfSeatIndex % SEAT_COORDINATES.length]!;
  const peer = SEAT_COORDINATES[peerSeatIndex % SEAT_COORDINATES.length]!;
  const dx = peer.x - self.x;
  const dz = peer.z - self.z;
  const dist = Math.hypot(dx, dz);
  const gain = Math.max(0.25, Math.min(1, 1 / (1 + dist * 0.18)));
  const pan = Math.max(-0.85, Math.min(0.85, dx / 4.5));
  return { gain, pan };
}
