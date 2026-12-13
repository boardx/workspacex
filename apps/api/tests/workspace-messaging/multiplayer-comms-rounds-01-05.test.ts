import { describe, expect, it } from "vitest";
import {
  admitMeshParticipant,
  resolvePerfectNegotiationStep,
  computeMeshAdaptiveBitrate,
  allocateMediaStreamBudget,
  computeSpatialVoiceMix,
  MAX_WEBRTC_MESH_PEERS,
  type NegotiationPeerState,
} from "../../src/domain/workspace-messaging/webrtc-mesh-engine";

describe("Round 1 (11 issues): Zero-Server 10-Peer WebRTC Full-Mesh Admission & Topology", () => {
  it("R01-01: enforces MAX_WEBRTC_MESH_PEERS = 10 for smooth zero-SFU P2P performance", () => {
    expect(MAX_WEBRTC_MESH_PEERS).toBe(10);
  });

  it("R01-02: admits participant into mesh when active count < 10 and returns N-1 peer links", () => {
    const res = admitMeshParticipant(["u1", "u2", "u3"], "u4");
    expect(res.admitted).toBe(true);
    expect(res.mode).toBe("mesh_peer");
    expect(res.peerLinks).toHaveLength(3);
  });

  it("R01-03: admits 10th participant cleanly (9 peer links per client)", () => {
    const existing = Array.from({ length: 9 }, (_, i) => `u${i + 1}`);
    const res = admitMeshParticipant(existing, "u10");
    expect(res.admitted).toBe(true);
    expect(res.peerLinks).toHaveLength(9);
  });

  it("R01-04: routes 11th participant gracefully to 'observer_text_only' without crashing mesh", () => {
    const full = Array.from({ length: 10 }, (_, i) => `u${i + 1}`);
    const res = admitMeshParticipant(full, "u11");
    expect(res.admitted).toBe(false);
    expect(res.mode).toBe("observer_text_only");
    expect(res.reason).toBe("mesh_capacity_reached");
  });

  it("R01-05: assigns deterministic asymmetric Polite/Impolite role per peer pair (preventing SDP glare)", () => {
    const rA = admitMeshParticipant(["u-b"], "u-a");
    const rB = admitMeshParticipant(["u-a"], "u-b");
    expect(rA.peerLinks[0]!.polite).not.toBe(rB.peerLinks[0]!.polite);
  });

  it("R01-06: handles idempotent re-join of an already-present participant without doubling count", () => {
    const res = admitMeshParticipant(["u1", "u2", "u3"], "u2");
    expect(res.admitted).toBe(true);
    expect(res.peerLinks.map((l) => l.remotePeerId)).toEqual(["u1", "u3"]);
  });

  it("R01-07: handles first participant joining empty room (0 remote peer links)", () => {
    const res = admitMeshParticipant([], "u1");
    expect(res.admitted).toBe(true);
    expect(res.peerLinks).toEqual([]);
  });

  it("R01-08: requires zero external SFU servers (topology='p2p_full_mesh')", () => {
    const res = admitMeshParticipant(["u1"], "u2");
    expect(res.topology).toBe("p2p_full_mesh");
  });

  it("R01-09: computes exact total mesh edge count = N*(N-1)/2 for telemetry", () => {
    const existing = Array.from({ length: 5 }, (_, i) => `u${i}`);
    const res = admitMeshParticipant(existing, "u5");
    expect(res.totalMeshConnections).toBe(15); // 6*5/2 = 15
  });

  it("R01-10: rejects empty userId fail-closed", () => {
    expect(admitMeshParticipant(["u1"], "").admitted).toBe(false);
  });

  it("R01-11: does not mutate caller's existingPeers array", () => {
    const list = ["u1", "u2"];
    admitMeshParticipant(list, "u3");
    expect(list).toEqual(["u1", "u2"]);
  });
});

describe("Round 2 (11 issues): WebRTC Perfect Negotiation Glare Guard & ICE Candidate Queue", () => {
  const basePeer: NegotiationPeerState = {
    polite: true,
    makingOffer: false,
    signalingState: "stable",
    hasRemoteDescription: false,
    queuedIceCandidates: [],
    iceRestartCount: 0,
  };

  it("R02-01: accepts incoming SDP offer cleanly when signalingState='stable'", () => {
    const res = resolvePerfectNegotiationStep(basePeer, { type: "offer", sdp: "v=0..." });
    expect(res.action).toBe("accept_offer_and_answer");
    expect(res.state.hasRemoteDescription).toBe(true);
  });

  it("R02-02: polite peer rolls back local offer on SDP glare collision and accepts remote offer", () => {
    const glarePeer: NegotiationPeerState = { ...basePeer, polite: true, makingOffer: true, signalingState: "have-local-offer" };
    const res = resolvePerfectNegotiationStep(glarePeer, { type: "offer", sdp: "v=0..." });
    expect(res.action).toBe("rollback_and_accept_offer");
  });

  it("R02-03: impolite peer ignores incoming offer on SDP glare collision to prevent deadlock", () => {
    const impoliteGlare: NegotiationPeerState = { ...basePeer, polite: false, makingOffer: true, signalingState: "have-local-offer" };
    const res = resolvePerfectNegotiationStep(impoliteGlare, { type: "offer", sdp: "v=0..." });
    expect(res.action).toBe("ignore_glare_offer");
  });

  it("R02-04: queues remote ICE candidate when hasRemoteDescription=false", () => {
    const res = resolvePerfectNegotiationStep(basePeer, { type: "ice_candidate", candidate: "cand-1" });
    expect(res.action).toBe("queue_ice_candidate");
    expect(res.state.queuedIceCandidates).toEqual(["cand-1"]);
  });

  it("R02-05: flushes queued ICE candidates immediately once remote description is applied", () => {
    const withQueue: NegotiationPeerState = { ...basePeer, queuedIceCandidates: ["c1", "c2"] };
    const res = resolvePerfectNegotiationStep(withQueue, { type: "offer", sdp: "v=0..." });
    expect(res.flushedIceCandidates).toEqual(["c1", "c2"]);
    expect(res.state.queuedIceCandidates).toEqual([]);
  });

  it("R02-06: applies ICE candidate immediately when hasRemoteDescription=true", () => {
    const ready: NegotiationPeerState = { ...basePeer, hasRemoteDescription: true };
    const res = resolvePerfectNegotiationStep(ready, { type: "ice_candidate", candidate: "cand-live" });
    expect(res.action).toBe("apply_ice_candidate");
  });

  it("R02-07: triggers ICE restart with exponential backoff on ice_failed up to 3 attempts", () => {
    const res = resolvePerfectNegotiationStep(basePeer, { type: "ice_failed" });
    expect(res.action).toBe("restart_ice");
    expect(res.retryDelayMs).toBe(1000);
    expect(res.state.iceRestartCount).toBe(1);
  });

  it("R02-08: escalates to relay_fallback_or_disconnect after 3 failed ICE restarts", () => {
    const exhausted: NegotiationPeerState = { ...basePeer, iceRestartCount: 3 };
    const res = resolvePerfectNegotiationStep(exhausted, { type: "ice_failed" });
    expect(res.action).toBe("disconnect_peer");
  });

  it("R02-09: accepts SDP answer when signalingState='have-local-offer' and resets to stable", () => {
    const waiting: NegotiationPeerState = { ...basePeer, signalingState: "have-local-offer" };
    const res = resolvePerfectNegotiationStep(waiting, { type: "answer", sdp: "v=0-ans" });
    expect(res.action).toBe("apply_answer");
    expect(res.state.signalingState).toBe("stable");
  });

  it("R02-10: ignores unexpected SDP answer when already stable", () => {
    const res = resolvePerfectNegotiationStep(basePeer, { type: "answer", sdp: "v=0-stale" });
    expect(res.action).toBe("ignore_unexpected_answer");
  });

  it("R02-11: caps queuedIceCandidates to 64 to prevent memory exhaustion", () => {
    const fullQueue: NegotiationPeerState = { ...basePeer, queuedIceCandidates: Array.from({ length: 64 }, (_, i) => `c${i}`) };
    const res = resolvePerfectNegotiationStep(fullQueue, { type: "ice_candidate", candidate: "c-overflow" });
    expect(res.state.queuedIceCandidates).toHaveLength(64);
  });
});

describe("Round 3 (11 issues): Zero-Server Adaptive Bitrate Governor for 2..10 Peers", () => {
  it("R03-01: allocates 720p@30fps (~1200kbps) per peer for 1-on-1 (2 peers) on healthy uplink", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 2, uplinkKbps: 4000, packetLossPct: 0.5, cpuLoadPct: 30 });
    expect(p.height).toBe(720);
    expect(p.fps).toBe(30);
    expect(p.audioOnly).toBe(false);
  });

  it("R03-02: scales down to 360p@24fps for 4–6 peers to preserve laptop CPU & uplink", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 5, uplinkKbps: 3500, packetLossPct: 1, cpuLoadPct: 45 });
    expect(p.height).toBe(360);
    expect(p.fps).toBeLessThanOrEqual(24);
  });

  it("R03-03: scales down to 180p@15fps for 8–10 peers in full mesh", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 10, uplinkKbps: 3000, packetLossPct: 1, cpuLoadPct: 55 });
    expect(p.height).toBe(180);
    expect(p.fps).toBe(15);
    expect(p.perPeerVideoKbps).toBeLessThanOrEqual(300);
  });

  it("R03-04: switches automatically to audioOnly when packetLossPct >= 8%", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 4, uplinkKbps: 3000, packetLossPct: 9, cpuLoadPct: 30 });
    expect(p.audioOnly).toBe(true);
    expect(p.perPeerVideoKbps).toBe(0);
  });

  it("R03-05: switches to audioOnly when uplink per peer drops below 120kbps", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 10, uplinkKbps: 600, packetLossPct: 0, cpuLoadPct: 20 });
    expect(p.audioOnly).toBe(true);
  });

  it("R03-06: steps down FPS & resolution when CPU load >= 80%", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 3, uplinkKbps: 5000, packetLossPct: 0, cpuLoadPct: 85 });
    expect(p.height).toBeLessThanOrEqual(360);
    expect(p.fps).toBeLessThanOrEqual(15);
  });

  it("R03-07: always reserves >= 32kbps per peer for Opus audio clarity", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 10, uplinkKbps: 500, packetLossPct: 5, cpuLoadPct: 80 });
    expect(p.perPeerAudioKbps).toBeGreaterThanOrEqual(32);
  });

  it("R03-08: enables Opus FEC & DTX whenever packetLossPct >= 3%", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 4, uplinkKbps: 2000, packetLossPct: 4, cpuLoadPct: 30 });
    expect(p.opusFec).toBe(true);
    expect(p.opusDtx).toBe(true);
  });

  it("R03-09: guarantees total projected uplink (audio + video) * (N-1) never exceeds available uplinkKbps", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 8, uplinkKbps: 2500, packetLossPct: 0, cpuLoadPct: 30 });
    expect((p.perPeerAudioKbps + p.perPeerVideoKbps) * 7).toBeLessThanOrEqual(2500);
  });

  it("R03-10: handles solo peer (peerCount=1) cleanly without division by zero", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 1, uplinkKbps: 2000, packetLossPct: 0, cpuLoadPct: 20 });
    expect(Number.isFinite(p.perPeerVideoKbps)).toBe(true);
  });

  it("R03-11: clamps peerCount to [1, 10]", () => {
    const p = computeMeshAdaptiveBitrate({ peerCount: 99, uplinkKbps: 4000, packetLossPct: 0, cpuLoadPct: 20 });
    expect(p.height).toBe(180);
  });
});

describe("Round 4 (11 issues): Active-Speaker Priority & Screen-Share Bandwidth Allocation", () => {
  it("R04-01: allocates 65% of video uplink to active screen share when screenSharing=true", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 2000, screenSharing: true, peers: [{ id: "p1", speaking: true, pinned: false }, { id: "p2", speaking: false, pinned: false }] });
    expect(alloc.screenShareKbps).toBe(1300);
    expect(alloc.cameraTotalKbps).toBe(700);
  });

  it("R04-02: allocates 100% of video uplink to cameras when screenSharing=false", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 2000, screenSharing: false, peers: [{ id: "p1", speaking: true, pinned: false }] });
    expect(alloc.screenShareKbps).toBe(0);
    expect(alloc.cameraTotalKbps).toBe(2000);
  });

  it("R04-03: prioritizes pinned and active-speaking peers at the top of visibleVideoPeerIds", () => {
    const alloc = allocateMediaStreamBudget({
      totalVideoKbps: 1500,
      screenSharing: false,
      maxVideoTiles: 2,
      peers: [
        { id: "silent-1", speaking: false, pinned: false },
        { id: "speaker-1", speaking: true, pinned: false },
        { id: "pinned-1", speaking: false, pinned: true },
        { id: "silent-2", speaking: false, pinned: false },
      ],
    });
    expect(alloc.visibleVideoPeerIds).toEqual(["pinned-1", "speaker-1"]);
  });

  it("R04-04: demotes off-screen peers to audio-only subscription list", () => {
    const alloc = allocateMediaStreamBudget({
      totalVideoKbps: 1500,
      screenSharing: false,
      maxVideoTiles: 1,
      peers: [{ id: "p1", speaking: true, pinned: false }, { id: "p2", speaking: false, pinned: false }],
    });
    expect(alloc.audioOnlyPeerIds).toEqual(["p2"]);
  });

  it("R04-05: handles zero peers cleanly without NaN", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 1000, screenSharing: false, peers: [] });
    expect(alloc.visibleVideoPeerIds).toEqual([]);
  });

  it("R04-06: puts all peers in audioOnlyPeerIds when totalVideoKbps === 0", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 0, screenSharing: false, peers: [{ id: "p1", speaking: true, pinned: false }] });
    expect(alloc.visibleVideoPeerIds).toEqual([]);
    expect(alloc.audioOnlyPeerIds).toEqual(["p1"]);
  });

  it("R04-07: preserves screenShareKbps=0 when totalVideoKbps === 0 even if screenSharing=true", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 0, screenSharing: true, peers: [] });
    expect(alloc.screenShareKbps).toBe(0);
  });

  it("R04-08: includes all peers in visibleVideoPeerIds when count <= maxVideoTiles", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 2000, screenSharing: false, maxVideoTiles: 6, peers: [{ id: "a", speaking: false, pinned: false }, { id: "b", speaking: false, pinned: false }] });
    expect(alloc.visibleVideoPeerIds).toHaveLength(2);
    expect(alloc.audioOnlyPeerIds).toEqual([]);
  });

  it("R04-09: computes perVisibleCameraKbps cleanly", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 1000, screenSharing: false, maxVideoTiles: 4, peers: [{ id: "a", speaking: true, pinned: false }, { id: "b", speaking: false, pinned: false }] });
    expect(alloc.perVisibleCameraKbps).toBe(500);
  });

  it("R04-10: caps screen-share FPS to 15fps for crisp slide/code readability", () => {
    const alloc = allocateMediaStreamBudget({ totalVideoKbps: 2000, screenSharing: true, peers: [] });
    expect(alloc.screenShareFps).toBe(15);
  });

  it("R04-11: never mutates caller's peers array", () => {
    const peers = [{ id: "a", speaking: false, pinned: false }, { id: "b", speaking: true, pinned: false }];
    allocateMediaStreamBudget({ totalVideoKbps: 1000, screenSharing: false, peers });
    expect(peers[0]!.id).toBe("a");
  });
});

describe("Round 5 (11 issues): 3D Spatial Voice Mesh Attenuation & Booth Isolation", () => {
  it("R05-01: returns full gain=1.0 for adjacent peers within 1.0m", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 0.5, z: 0, zoneId: null }, radiusMeters: 5 });
    expect(mix.gain).toBe(1);
    expect(mix.audible).toBe(true);
  });

  it("R05-02: attenuates smoothly between 1m and radiusMeters", () => {
    const near = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 2, z: 0, zoneId: null }, radiusMeters: 6 });
    const far = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 5, z: 0, zoneId: null }, radiusMeters: 6 });
    expect(near.gain).toBeGreaterThan(far.gain);
  });

  it("R05-03: mutes peer cleanly (gain=0) outside radiusMeters", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 8, z: 0, zoneId: null }, radiusMeters: 4 });
    expect(mix.gain).toBe(0);
    expect(mix.audible).toBe(false);
  });

  it("R05-04: isolates enclosed private booth completely (gain=0 across booth boundary)", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: "booth-1", zonePrivate: true }, speaker: { x: 0.5, z: 0, zoneId: null }, radiusMeters: 5 });
    expect(mix.gain).toBe(0);
    expect(mix.isolatedByBooth).toBe(true);
  });

  it("R05-05: gives crystal-clear gain=1.0 inside the same private booth", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: "booth-1", zonePrivate: true }, speaker: { x: 2, z: 0, zoneId: "booth-1", zonePrivate: true }, radiusMeters: 5 });
    expect(mix.gain).toBe(1);
    expect(mix.isolatedByBooth).toBe(false);
  });

  it("R05-06: supports stage broadcast override across open room", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 20, z: 0, zoneId: null, onStage: true }, radiusMeters: 4 });
    expect(mix.gain).toBe(1);
    expect(mix.pan).toBe(0);
  });

  it("R05-07: computes stereo pan right (+pan) and left (-pan) relative to listener yaw", () => {
    const r = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 3, z: 0, zoneId: null }, radiusMeters: 6 });
    const l = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: -3, z: 0, zoneId: null }, radiusMeters: 6 });
    expect(r.pan).toBeGreaterThan(0.5);
    expect(l.pan).toBeLessThan(-0.5);
  });

  it("R05-08: respects speaker muted=true overriding proximity and stage", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 0.2, z: 0, zoneId: null, onStage: true, muted: true }, radiusMeters: 5 });
    expect(mix.gain).toBe(0);
  });

  it("R05-09: bypasses distance attenuation in non-3D 'huddle' mode (gain=1 for all unmuted peers)", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 50, z: 0, zoneId: null }, radiusMeters: 4, spatialEnabled: false });
    expect(mix.gain).toBe(1);
    expect(mix.pan).toBe(0);
  });

  it("R05-10: clamps pan strictly to [-1, 1]", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 2, z: 0, zoneId: null }, radiusMeters: 5 });
    expect(mix.pan).toBeGreaterThanOrEqual(-1);
    expect(mix.pan).toBeLessThanOrEqual(1);
  });

  it("R05-11: returns rounded 2-decimal distanceMeters", () => {
    const mix = computeSpatialVoiceMix({ listener: { x: 0, z: 0, yawDeg: 0, zoneId: null }, speaker: { x: 3, z: 4, zoneId: null }, radiusMeters: 10 });
    expect(mix.distanceMeters).toBe(5);
  });
});
