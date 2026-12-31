import { expect, it } from "vitest";
import type { MemberSample } from "../../scripts/meeting-load/browser";
import { baselineReady, checkRecovery, phaseCpuP95, ready, seats, summarize } from "../../scripts/meeting-load/metrics";

const plan = seats("smoke");
function frame(ms: number, roster = plan) {
  const members = roster.map((p): MemberSample => {
    const peers = roster.filter((s) => s.id !== p.id && s.room === p.room);
    return {
      id: p.id, connected: peers.length, created: peers.length, relay: 0, hidden: false, reconnect: false,
      ...(p.avatar && { motion: Object.fromEntries(peers.map(peer => [peer.id, ms])) }),
      tracks: peers.flatMap((peer) => {
        const kinds: MemberSample["tracks"][number]["kind"][] = ["audio"];
        if (peer.camera) kinds.push("camera");
        if (peer.host) kinds.push("screen");
        return kinds.map((kind) => ({
          kind, from: peer.id, key: peer.id + kind,
          bytes: ms * 100, packets: ms / 10, units: ms, lost: 0, freezes: 0, energy: ms / 1000,
        }));
      }),
      outbound: peers.map((s) => ({ to: s.id, screen: 2_150_000, camera: 350_000, bytes: ms, rttMs: 3, cpuLimited: false })),
    };
  });
  return { ms, members };
}

it.each([
  ["smoke", 6, 14], ["grid4", 12, 27], ["grid6", 30, 65], ["avatar6", 30, 35],
  ["presenter8", 56, 70], ["twin3", 12, 28], ["weak3", 6, 10],
] as const)("checks all directed endpoints and tracks in %s", (profile, endpoints, count) => {
  const roster = seats(profile);
  const summary = summarize([1, 2, 3].map((n) => frame(n * 2000, roster)), roster, false);
  expect(summary.endpoints).toBe(endpoints);
  expect(summary.tracks).toHaveLength(count);
  expect(summary.failures).toEqual([]);
});

it("requires advancing poses on each V2 path and forbids camera senders", () => {
  const roster = seats("avatar6");
  const frames = [1, 2, 3].map(n => frame(n * 2000, roster));
  const last = frames[2]!.members[0]!;
  last.motion!["room0-1"] = 4000;
  expect(summarize(frames, roster, false).failures).toContain("room0-1 → room0-0 avatar stalled");
  last.cameraPublished = true;
  expect(ready(frames[2]!.members, roster, false, true)).toBe(false);
});

it("rejects cross-room, duplicate and missing tracks even if the counts match", () => {
  const roster = seats("twin3");
  const { members } = frame(100, roster);
  const tracks = members[0]!.tracks;
  tracks[0]!.from = roster.at(-1)!.id;
  expect(ready(members, roster, false, true)).toBe(false);
  tracks[0] = tracks[1]!;
  expect(ready(members, roster, false, true)).toBe(false);
});

it("a moving camera cannot mask a shared screen stalled for six seconds", () => {
  const frames = [1, 2, 3, 4, 5].map((n) => frame(n * 2000));
  for (const f of frames.slice(1)) f.members[1]!.tracks.find((t) => t.kind === "screen")!.units = 4000;
  expect(summarize(frames, plan, false).failures).toEqual(["room0-0 → room0-1 screen stalled"]);
});

it("detects a renegotiated receive track and a wrong relay path", () => {
  const frames = [1, 2, 3].map((n) => frame(n * 2000));
  frames[1]!.members[1]!.tracks[0]!.key = "different";
  const errors = summarize(frames, plan, true).failures;
  expect(errors).toContain("missing media or incorrect connection route");
  expect(errors).toContain("room0-0 → room0-1 audio counter reset");
});

it("rejects silence with growing packet and sample counters after unsharing", () => {
  const frames = [1, 2, 3].map((n) => frame(n * 2000));
  for (const f of frames) {
    for (const m of f.members) m.tracks = m.tracks.filter((t) => t.kind !== "screen");
    f.members[1]!.tracks[0]!.energy = 1;
  }
  expect(summarize(frames, plan, false, false).failures).toEqual(["room0-0 → room0-1 audio silent"]);
});

it("requires real delay, separate backoff and recovery on the targeted link", () => {
  const before = [frame(1000)], delayed = [frame(2000)], after = [frame(3000)];
  const check = () => checkRecovery(before, delayed, after, plan);
  expect(check()).toContain("weak path did not back off");
  Object.assign(delayed[0]!.members[0]!.outbound[0]!, { rttMs: 737, screen: 100_000, camera: 25_000 });
  expect(check()).toEqual([]);
  after[0]!.members[0]!.outbound[0]!.rttMs = 735;
  expect(check()).toContain("incomplete recovery");
  after[0]!.members[0]!.outbound[0]!.rttMs = 1;
  after[0]!.members[0]!.outbound[0]!.screen = 100_000;
  delayed[0]!.members[0]!.outbound[1]!.screen = 100_000;
  expect(check()).toEqual(["incomplete recovery", "control path also degraded"]);
});

it("waits for three stable baseline samples on both paths before injecting delay", () => {
  const frames = [frame(0), frame(2000), frame(4000)];
  expect(baselineReady(frames, plan)).toBe(true);
  frames[0]!.members[0]!.outbound[1]!.screen = 100_000;
  expect(baselineReady(frames, plan)).toBe(false);
  frames.push(frame(6000));
  expect(baselineReady(frames, plan)).toBe(true);
  frames.at(-1)!.members[0]!.outbound[0]!.cpuLimited = true;
  expect(baselineReady(frames, plan)).toBe(false);
});

it("reports CPU only across complete in-phase intervals with counters", () => {
  expect(phaseCpuP95([{ cpuPct: 100 }, { cpuPct: 20 }, { cpuPct: 21 }])).toBe(21);
  expect(phaseCpuP95([{ cpuPct: 100 }, { cpuPct: null }])).toBeNull();
  expect(phaseCpuP95([{ cpuPct: null }, { cpuPct: 100 }])).toBe(100);
});
