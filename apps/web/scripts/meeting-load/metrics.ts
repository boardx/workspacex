import type { MemberSample } from "./browser";

// Closed profiles bound CPU, memory and the number of local ICE connections.
export const profiles = {
  smoke: { people: 3, cameras: 3, rooms: 1 },
  grid4: { people: 4, cameras: 4, rooms: 1 },
  grid6: { people: 6, cameras: 6, rooms: 1 },
  avatar6: { people: 6, cameras: 0, rooms: 1 },
  presenter8: { people: 8, cameras: 1, rooms: 1 },
  twin3: { people: 3, cameras: 3, rooms: 2 },
  weak3: { people: 3, cameras: 1, rooms: 1 },
};
export type Profile = keyof typeof profiles;
export type Seat = { id: string; room: string; camera: boolean; host: boolean; avatar?: boolean };
export function seats(profile: Profile): Seat[] {
  const plan = profiles[profile];
  return Array.from({ length: plan.rooms }, (_, r) => {
    const room = "room" + r;
    return Array.from({ length: plan.people }, (_, i) =>
      ({ room, id: room + "-" + i, camera: i < plan.cameras, host: i === 0, avatar: profile === "avatar6" }));
  }).flat();
}

type Track = MemberSample["tracks"][number];
type Frame = { ms: number; members: MemberSample[] };
function expected(seat: Seat, members: Seat[], sharing: boolean) {
  return members.filter((p) => p.room === seat.room && p.id !== seat.id).flatMap((p) => {
    const kinds: Track["kind"][] = ["audio"];
    if (p.camera) kinds.push("camera");
    if (sharing && p.host) kinds.push("screen");
    return kinds.map((kind) => ({ from: p.id, kind }));
  });
}

export function ready(members: MemberSample[], plan: Seat[], relay: boolean, sharing: boolean) {
  return members.length === plan.length && plan.every((seat) => {
    const m = members.find((s) => s.id === seat.id);
    const wanted = expected(seat, plan, sharing);
    const count = wanted.filter((t) => t.kind === "audio").length;
    return m && m.connected === count && m.relay === (relay ? count : 0) && !m.reconnect &&
      (!seat.avatar || (!m.cameraPublished && wanted.filter((t) => t.kind === "audio").every(
        ({ from }) => m.motion?.[from] !== undefined))) &&
      m.tracks.length === wanted.length && wanted.every(({ from, kind }) =>
        m.tracks.some((t) => t.kind === kind && t.from === from && t.bytes > 0 && t.units > 0));
  });
}

export function percentile(values: number[], fraction: number) {
  return values.slice().sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1] ?? 0;
}

// The initial snapshot starts the first measurement interval. Its CPU
// counters can cover just a few milliseconds since the previous phase.
export function phaseCpuP95(frames: { cpuPct: number | null }[]) {
  const intervals = frames.slice(1).flatMap((f) => f.cpuPct ?? []);
  return intervals.length ? percentile(intervals, 0.95) : null;
}

// Check each directed track independently. A working camera cannot mask a
// frozen share. Never subtract counters that belong to different SSRCs.
export function summarize(frames: Frame[], plan: Seat[], relay: boolean, sharing = true) {
  const failures = new Set<string>();
  const first = frames[0]!;
  const last = frames[frames.length - 1]!;
  const seconds = (last.ms - first.ms) / 1000;
  const tracks: Array<{ path: string; kind: Track["kind"]; units: number; kbps: number;
    fps?: number; energy?: number; lossPct: number; freezes: number; longestStallMs: number }> = [];
  if (frames.length < 3 || seconds <= 0) failures.add("insufficient measurements");
  for (const frame of frames) {
    if (!ready(frame.members, plan, relay, sharing)) failures.add("missing media or incorrect connection route");
    for (const m of frame.members) {
      if (m.hidden) failures.add(m.id + " background page");
      if (m.created !== m.connected) failures.add(m.id + " connection rebuilt");
    }
  }
  for (const seat of plan) {
    for (const { from, kind } of expected(seat, plan, sharing)) {
      if (seat.avatar && kind === "audio") {
        const sequences = frames.map(f => f.members.find(m => m.id === seat.id)?.motion?.[from]);
        if (sequences.some((seq, i) => seq === undefined || (i > 0 && seq === sequences[i - 1]))) {
          failures.add(from + " → " + seat.id + " avatar stalled");
        }
      }
      const path = from + " → " + seat.id + " " + kind;
      let previous: Track | undefined;
      let bytes = 0, units = 0, lost = 0, packets = 0, freezes = 0, longestStallMs = 0;
      let progress = first.ms, energy = 0;
      for (const frame of frames) {
        const current = frame.members.find((m) => m.id === seat.id)?.tracks
          .find((t) => t.from === from && t.kind === kind);
        if (!current) {
          failures.add(path + " missing");
          continue;
        }
        if (previous) {
          if (current.key !== previous.key || current.bytes < previous.bytes || current.units < previous.units) {
            failures.add(path + " counter reset");
          } else {
            bytes += current.bytes - previous.bytes;
            units += current.units - previous.units;
            lost += current.lost - previous.lost;
            packets += current.packets - previous.packets;
            freezes += current.freezes - previous.freezes;
            const sound = (current.energy ?? 0) - (previous.energy ?? 0);
            energy += sound;
            if (current.units > previous.units && (kind !== "audio" || sound > 0)) progress = frame.ms;
            else longestStallMs = Math.max(longestStallMs, frame.ms - progress);
          }
        }
        previous = current;
      }
      if (units <= 0 || bytes <= 0 || longestStallMs >= 6000) failures.add(path + " stalled");
      if (kind === "audio" && !(energy > 0)) failures.add(path + " silent");
      const missing = Math.max(0, lost);
      tracks.push({ path, kind, units, energy: kind === "audio" ? energy : undefined, kbps: Math.round(8 * bytes / (seconds * 1000)),
        fps: kind === "audio" ? undefined : Math.round(10 * units / seconds) / 10,
        lossPct: Math.round(10000 * missing / Math.max(1, packets + missing)) / 100, freezes, longestStallMs });
    }
  }
  const rtts = frames.flatMap((f) => f.members.flatMap((m) => m.outbound.map((o) => o.rttMs))).filter((v) => v >= 0);
  return {
    seconds: Math.round(seconds), endpoints: last.members.reduce((n, m) => n + m.connected, 0),
    rttP95: Math.round(percentile(rtts, 0.95)), failures: [...failures], tracks,
  };
}

// The fault must start from a healthy, reproducible baseline. An endpoint
// already at its lowest cap cannot demonstrate further backoff.
export function baselineReady(frames: Frame[], plan: Seat[]) {
  return frames.length >= 3 && frames.slice(-3).every((f) => {
    const host = f.members.find((m) => m.id === plan[0]!.id);
    return plan.slice(1).every((seat) => {
      const link = host?.outbound.find((o) => o.to === seat.id);
      return link && link.rttMs >= 0 && link.rttMs < 320 && link.screen >= 1_000_000 &&
        link.camera > 0 && !link.cpuLimited;
    });
  });
}

export function checkRecovery(baseline: Frame[], delayed: Frame[], restored: Frame[], plan: Seat[]) {
  const caps = (frame: Frame, to: string) =>
    frame.members.find((m) => m.id === plan[0]!.id)?.outbound.find((o) => o.to === to);
  const weak = plan[1]!.id, control = plan[2]!.id;
  const before = caps(baseline.at(-1)!, weak);
  const healthy = caps(baseline.at(-1)!, control);
  const reduced = caps(delayed.at(-1)!, weak);
  const after = caps(restored.at(-1)!, weak);
  const failures: string[] = [];
  if (!before || !reduced || reduced.rttMs < 500 || reduced.screen <= 0 || reduced.camera <= 0 ||
      reduced.screen >= before.screen || reduced.camera >= before.camera) failures.push("weak path did not back off");
  if (!before || !after || !(after.rttMs >= 0 && after.rttMs < 320) ||
      after.screen < before.screen || after.camera < before.camera) failures.push("incomplete recovery");
  if (!healthy?.screen || !healthy.camera || [...delayed, ...restored].some((f) => {
    const out = caps(f, control);
    return !out || out.screen < healthy.screen || out.camera < healthy.camera;
  })) failures.push("control path also degraded");
  return failures;
}
