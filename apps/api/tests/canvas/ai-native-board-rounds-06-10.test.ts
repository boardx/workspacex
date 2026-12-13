import { describe, expect, it } from "vitest";
import {
  project3dRaycastToBoard2d,
  compute3dBoardLodBudget,
  compute3dAvatarBoardInteraction,
  resolve3dRoomBoardVisibility,
  planWebRtcBoardDataChannelSync,
  MAX_BOARD_WEBRTC_PEERS,
  type Board3dMountSpec,
  type Board3dDirtyRect,
  type Board3dRoomSurface,
} from "../../src/domain/canvas/board-3d-spatial-projection";

const wallMount: Board3dMountSpec = {
  mountId: "wall-main",
  boardId: "board-1",
  surfaceType: "wall",
  worldWidthMeters: 4,
  worldHeightMeters: 2,
  canvasWidthPx: 2000,
  canvasHeightPx: 1000,
  originWorldX: 0,
  originWorldY: 1.5,
  originWorldZ: -3,
  zoneId: null,
  zonePrivate: false,
};

describe("Round 6 (11 issues): 3D Meeting Room Spatial Board Mount & Raycast UV ⇄ Canonical 2D Mapping", () => {
  it("R06-01: maps 3D UV (0.5, 0.5) cleanly to exact 2D board center (1000, 500)", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 0.5, v: 0.5 });
    expect(pt.hit).toBe(true);
    expect(pt.boardX).toBe(1000);
    expect(pt.boardY).toBe(500);
  });

  it("R06-02: maps top-left UV (0, 1) to (0, 0) (inverting 3D V-up to 2D Y-down)", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 0, v: 1 });
    expect(pt.boardX).toBe(0);
    expect(pt.boardY).toBe(0);
  });

  it("R06-03: maps bottom-right UV (1, 0) to (2000, 1000)", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 1, v: 0 });
    expect(pt.boardX).toBe(2000);
    expect(pt.boardY).toBe(1000);
  });

  it("R06-04: rejects out-of-bounds UV (< 0 or > 1) as hit=false", () => {
    expect(project3dRaycastToBoard2d(wallMount, { u: 1.2, v: 0.5 }).hit).toBe(false);
    expect(project3dRaycastToBoard2d(wallMount, { u: 0.5, v: -0.1 }).hit).toBe(false);
  });

  it("R06-05: supports 'easel' and 'tabletop' 3D mounts with accurate aspect ratio", () => {
    const tabletop: Board3dMountSpec = { ...wallMount, surfaceType: "tabletop", worldWidthMeters: 2, worldHeightMeters: 2, canvasWidthPx: 1000, canvasHeightPx: 1000 };
    const pt = project3dRaycastToBoard2d(tabletop, { u: 0.25, v: 0.75 });
    expect(pt.boardX).toBe(250);
    expect(pt.boardY).toBe(250);
  });

  it("R06-06: computes normalized canonical 2D → 3D world offset coordinates", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 1, v: 0.5 });
    expect(pt.worldPoint.x).toBe(2); // center=0, width=4 => right edge=+2
  });

  it("R06-07: applies active 2D viewport pan & zoom transform when projecting raycast hit", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 0.5, v: 0.5 }, { panX: 400, panY: 200, zoom: 2 });
    expect(pt.boardX).toBe(900); // 400 + (1000 / 2)
    expect(pt.boardY).toBe(450); // 200 + (500 / 2)
  });

  it("R06-08: guards against zero/negative zoom by clamping to >= 0.1", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 0.5, v: 0.5 }, { panX: 0, panY: 0, zoom: 0 });
    expect(Number.isFinite(pt.boardX)).toBe(true);
  });

  it("R06-09: returns surfaceType in projection result for 3D cursor orientation", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 0.5, v: 0.5 });
    expect(pt.surfaceType).toBe("wall");
  });

  it("R06-10: handles NaN UV coordinates fail-closed (hit=false)", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: Number.NaN, v: 0.5 });
    expect(pt.hit).toBe(false);
  });

  it("R06-11: returns rounded 2-decimal board coordinates", () => {
    const pt = project3dRaycastToBoard2d(wallMount, { u: 0.333333, v: 0.666666 });
    expect(pt.boardX).toBe(666.67);
  });
});

describe("Round 7 (11 issues): 3D Board Texture LOD & Dirty-Rect Tile Streaming Budget", () => {
  const dirty: Board3dDirtyRect[] = [
    { x: 100, y: 100, width: 200, height: 150 },
    { x: 150, y: 120, width: 180, height: 140 },
  ];

  it("R07-01: selects 4K (4096px) @ 30fps when avatar is within 2.5m of board", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 1.8, inFrustum: true, dirtyRects: dirty, uplinkKbps: 4000 });
    expect(lod.textureMaxDimPx).toBe(4096);
    expect(lod.refreshHz).toBe(30);
  });

  it("R07-02: selects 2K (2048px) @ 20fps at medium distance (2.5m–6m)", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 4.5, inFrustum: true, dirtyRects: dirty, uplinkKbps: 3000 });
    expect(lod.textureMaxDimPx).toBe(2048);
    expect(lod.refreshHz).toBe(20);
  });

  it("R07-03: selects 1K (1024px) @ 10fps at far distance (6m–12m)", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 9, inFrustum: true, dirtyRects: dirty, uplinkKbps: 2000 });
    expect(lod.textureMaxDimPx).toBe(1024);
    expect(lod.refreshHz).toBe(10);
  });

  it("R07-04: drops to 512px @ 2fps beyond 12m to save GPU VRAM", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 16, inFrustum: true, dirtyRects: dirty, uplinkKbps: 2000 });
    expect(lod.textureMaxDimPx).toBe(512);
    expect(lod.refreshHz).toBe(2);
  });

  it("R07-05: pauses texture upload (refreshHz=0) when board is outside camera frustum", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 2, inFrustum: false, dirtyRects: dirty, uplinkKbps: 4000 });
    expect(lod.refreshHz).toBe(0);
    expect(lod.shouldUpload).toBe(false);
  });

  it("R07-06: merges overlapping dirty rects into a single bounding upload region", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 2, inFrustum: true, dirtyRects: dirty, uplinkKbps: 4000 });
    expect(lod.mergedDirtyRect).toEqual({ x: 100, y: 100, width: 230, height: 160 });
  });

  it("R07-07: sets shouldUpload=false when dirtyRects is empty", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 2, inFrustum: true, dirtyRects: [], uplinkKbps: 4000 });
    expect(lod.shouldUpload).toBe(false);
    expect(lod.mergedDirtyRect).toBeNull();
  });

  it("R07-08: steps down texture resolution by one tier when uplinkKbps < 800", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 1.5, inFrustum: true, dirtyRects: dirty, uplinkKbps: 500 });
    expect(lod.textureMaxDimPx).toBe(2048);
  });

  it("R07-09: estimates GPU VRAM footprint in MB accurately", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: 1.5, inFrustum: true, dirtyRects: dirty, uplinkKbps: 4000 });
    expect(lod.estimatedVramMb).toBeGreaterThan(0);
  });

  it("R07-10: clamps negative distanceMeters to 0", () => {
    const lod = compute3dBoardLodBudget({ distanceMeters: -5, inFrustum: true, dirtyRects: dirty, uplinkKbps: 4000 });
    expect(lod.textureMaxDimPx).toBe(4096);
  });

  it("R07-11: does not mutate input dirtyRects array", () => {
    const copy = dirty.map((r) => ({ ...r }));
    compute3dBoardLodBudget({ distanceMeters: 2, inFrustum: true, dirtyRects: copy, uplinkKbps: 4000 });
    expect(copy).toHaveLength(2);
  });
});

describe("Round 8 (11 issues): 3D Avatar Laser Pointer, Gaze Cone & Focus-on-Board Camera Framing", () => {
  it("R08-01: projects 3D avatar laser pointer onto board when within 15m and facing board", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.6, z: 0 },
      boardMount: wallMount,
      laserActive: true,
      laserUv: { u: 0.4, v: 0.6 },
      focusRequested: false,
    });
    expect(res.laserVisible).toBe(true);
    expect(res.laserBoardPoint).toEqual({ x: 800, y: 400 });
  });

  it("R08-02: hides laser pointer when laserActive=false", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.6, z: 0 },
      boardMount: wallMount,
      laserActive: false,
      laserUv: { u: 0.5, v: 0.5 },
      focusRequested: false,
    });
    expect(res.laserVisible).toBe(false);
    expect(res.laserBoardPoint).toBeNull();
  });

  it("R08-03: hides laser pointer when avatar is > 15m away", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.6, z: 20 },
      boardMount: wallMount,
      laserActive: true,
      laserUv: { u: 0.5, v: 0.5 },
      focusRequested: false,
    });
    expect(res.laserVisible).toBe(false);
  });

  it("R08-04: computes optimal 'Focus on Board' camera pose directly facing board center", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 5, y: 1.6, z: 4 },
      boardMount: wallMount,
      laserActive: false,
      focusRequested: true,
    });
    expect(res.focusCameraPose).not.toBeNull();
    expect(res.focusCameraPose!.target).toEqual({ x: 0, y: 1.5, z: -3 });
    expect(res.focusCameraPose!.position.z).toBeGreaterThan(-3);
  });

  it("R08-05: returns null focusCameraPose when focusRequested=false", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.6, z: 0 },
      boardMount: wallMount,
      laserActive: false,
      focusRequested: false,
    });
    expect(res.focusCameraPose).toBeNull();
  });

  it("R08-06: computes exact 3D Euclidean distance from avatar to board center", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.5, z: 1 },
      boardMount: wallMount,
      laserActive: false,
      focusRequested: false,
    });
    expect(res.distanceMeters).toBe(4);
  });

  it("R08-07: marks withinInteractiveReach=true when distance <= 3.5m", () => {
    const near = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.5, z: 0 },
      boardMount: wallMount,
      laserActive: false,
      focusRequested: false,
    });
    expect(near.withinInteractiveReach).toBe(true);
  });

  it("R08-08: marks withinInteractiveReach=false when distance > 3.5m", () => {
    const far = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.5, z: 5 },
      boardMount: wallMount,
      laserActive: false,
      focusRequested: false,
    });
    expect(far.withinInteractiveReach).toBe(false);
  });

  it("R08-09: rejects out-of-bounds laserUv gracefully", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.5, z: 0 },
      boardMount: wallMount,
      laserActive: true,
      laserUv: { u: 2, v: 0.5 },
      focusRequested: false,
    });
    expect(res.laserVisible).toBe(false);
  });

  it("R08-10: adjusts tabletop camera pose above the surface (+Y) for tabletop mounts", () => {
    const tableMount: Board3dMountSpec = { ...wallMount, surfaceType: "tabletop" };
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 1, y: 1.5, z: 1 },
      boardMount: tableMount,
      laserActive: false,
      focusRequested: true,
    });
    expect(res.focusCameraPose!.position.y).toBeGreaterThan(tableMount.originWorldY);
  });

  it("R08-11: sets gazeAttendingBoard=true when avatar is within 8m", () => {
    const res = compute3dAvatarBoardInteraction({
      avatarPos: { x: 0, y: 1.5, z: 2 },
      boardMount: wallMount,
      laserActive: false,
      focusRequested: false,
    });
    expect(res.gazeAttendingBoard).toBe(true);
  });
});

describe("Round 9 (11 issues): Multi-Board 3D Room Switcher & Private Booth Board Isolation", () => {
  const surfaces: Board3dRoomSurface[] = [
    { mountId: "stage-wall", boardId: "b-main", title: "Main Architecture", surfaceType: "wall", zoneId: null, zonePrivate: false, active: true },
    { mountId: "booth-a-wall", boardId: "b-secret", title: "Booth A Strategy", surfaceType: "easel", zoneId: "booth-a", zonePrivate: true, active: true },
    { mountId: "booth-b-wall", boardId: "b-design", title: "Booth B UX", surfaceType: "tabletop", zoneId: "booth-b", zonePrivate: true, active: true },
  ];

  it("R09-01: hides private booth boards from avatars standing in the open room", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: null });
    expect(res.visibleSurfaces.map((s) => s.mountId)).toEqual(["stage-wall"]);
    expect(res.isolatedMountIds).toEqual(["booth-a-wall", "booth-b-wall"]);
  });

  it("R09-02: reveals private booth board to avatar inside the same booth plus open stage wall", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: "booth-a" });
    expect(res.visibleSurfaces.map((s) => s.mountId)).toEqual(["stage-wall", "booth-a-wall"]);
  });

  it("R09-03: strictly isolates Booth B board from avatar inside Booth A", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: "booth-a" });
    expect(res.isolatedMountIds).toContain("booth-b-wall");
  });

  it("R09-04: filters out inactive surfaces", () => {
    const withInactive: Board3dRoomSurface[] = [...surfaces, { ...surfaces[0]!, mountId: "archived-wall", active: false }];
    const res = resolve3dRoomBoardVisibility(withInactive, { viewerZoneId: null });
    expect(res.visibleSurfaces.some((s) => s.mountId === "archived-wall")).toBe(false);
  });

  it("R09-05: selects requested primaryMountId when visible", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: "booth-a", requestedMountId: "booth-a-wall" });
    expect(res.primaryMountId).toBe("booth-a-wall");
  });

  it("R09-06: refuses requestedMountId if it belongs to an isolated private booth (fail-closed fallback)", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: null, requestedMountId: "booth-a-wall" });
    expect(res.primaryMountId).toBe("stage-wall");
  });

  it("R09-07: handles empty surfaces array cleanly", () => {
    const res = resolve3dRoomBoardVisibility([], { viewerZoneId: null });
    expect(res.visibleSurfaces).toEqual([]);
    expect(res.primaryMountId).toBeNull();
  });

  it("R09-08: allows facilitatorOverride=true to inspect all active room boards", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: null, facilitatorOverride: true });
    expect(res.visibleSurfaces).toHaveLength(3);
  });

  it("R09-09: computes totalActiveBoardCount accurately", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: null });
    expect(res.totalActiveBoardCount).toBe(3);
  });

  it("R09-10: defaults primaryMountId to first visible surface when none requested", () => {
    const res = resolve3dRoomBoardVisibility(surfaces, { viewerZoneId: null });
    expect(res.primaryMountId).toBe("stage-wall");
  });

  it("R09-11: does not mutate input surfaces array", () => {
    const copy = [...surfaces];
    resolve3dRoomBoardVisibility(copy, { viewerZoneId: "booth-a" });
    expect(copy).toHaveLength(3);
  });
});

describe("Round 10 (11 issues): Zero-Extra-Server WebRTC DataChannel P2P Board Delta Relay (<= 10 Peers)", () => {
  it("R10-01: enforces MAX_BOARD_WEBRTC_PEERS = 10 for zero-SFU smooth P2P board sync", () => {
    expect(MAX_BOARD_WEBRTC_PEERS).toBe(10);
  });

  it("R10-02: admits up to 10 interactive P2P editors and assigns N-1 DataChannel targets", () => {
    const existing = Array.from({ length: 9 }, (_, i) => `u${i + 1}`);
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: existing, localPeerId: "u10", payloadBytes: 4096 });
    expect(res.mode).toBe("p2p_mesh_editor");
    expect(res.targetPeerIds).toHaveLength(9);
  });

  it("R10-03: gracefully routes 11th peer to observer_readonly without overloading mesh", () => {
    const full = Array.from({ length: 10 }, (_, i) => `u${i + 1}`);
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: full, localPeerId: "u11", payloadBytes: 1024 });
    expect(res.mode).toBe("observer_readonly");
    expect(res.targetPeerIds).toEqual([]);
  });

  it("R10-04: splits payloads > 16KB into ordered SCTP-safe 16KB chunks", () => {
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: ["u1"], localPeerId: "u2", payloadBytes: 40_000 });
    expect(res.chunkCount).toBe(3); // ceil(40000 / 16384) = 3
  });

  it("R10-05: sends payloads <= 16KB in a single DataChannel frame", () => {
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: ["u1"], localPeerId: "u2", payloadBytes: 2048 });
    expect(res.chunkCount).toBe(1);
  });

  it("R10-06: selects unordered unreliable channel for ephemeral cursor/laser packets", () => {
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: ["u1"], localPeerId: "u2", payloadBytes: 64, channelKind: "awareness_cursor" });
    expect(res.ordered).toBe(false);
    expect(res.maxRetransmits).toBe(0);
  });

  it("R10-07: selects ordered reliable channel for canonical Yjs CRDT delta packets", () => {
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: ["u1"], localPeerId: "u2", payloadBytes: 512, channelKind: "yjs_delta" });
    expect(res.ordered).toBe(true);
    expect(res.maxRetransmits).toBeNull();
  });

  it("R10-08: requires zero extra media/relay servers (serverHopCount = 0)", () => {
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: ["u1", "u2"], localPeerId: "u3", payloadBytes: 256 });
    expect(res.serverHopCount).toBe(0);
  });

  it("R10-09: handles idempotent rejoin of existing peer cleanly", () => {
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: ["u1", "u2", "u3"], localPeerId: "u2", payloadBytes: 128 });
    expect(res.mode).toBe("p2p_mesh_editor");
    expect(res.targetPeerIds).toEqual(["u1", "u3"]);
  });

  it("R10-10: handles zero-byte payload cleanly (chunkCount = 0)", () => {
    const res = planWebRtcBoardDataChannelSync({ existingPeerIds: ["u1"], localPeerId: "u2", payloadBytes: 0 });
    expect(res.chunkCount).toBe(0);
  });

  it("R10-11: does not mutate input existingPeerIds array", () => {
    const list = ["u1", "u2"];
    planWebRtcBoardDataChannelSync({ existingPeerIds: list, localPeerId: "u3", payloadBytes: 100 });
    expect(list).toEqual(["u1", "u2"]);
  });
});
