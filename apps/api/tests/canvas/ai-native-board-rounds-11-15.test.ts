import { describe, expect, it } from "vitest";
import {
  simplifyAndBatchStrokePoints,
  queryViewportSpatialChunks,
  reconcileBoardYjsAwareness,
  mergeOfflineBoardGeometryOps,
  issueBoardP2pSessionTicket,
  verifyBoardP2pSessionTicket,
  BOARD_YJS_FRAME_WINDOW_MS,
  type BoardStrokePoint,
  type BoardSpatialIndexNode,
  type BoardYjsCursorPeer,
  type BoardOfflineGeometryOp,
} from "../../src/domain/canvas/yjs-board-crdt-engine";

describe("Round 11 (11 issues): Yjs 16ms (60fps) Vector/Stroke Micro-Batcher & RDP Simplification", () => {
  it("R11-01: defines BOARD_YJS_FRAME_WINDOW_MS = 16 for 60fps smooth drawing", () => {
    expect(BOARD_YJS_FRAME_WINDOW_MS).toBe(16);
  });

  it("R11-02: simplifies collinear redundant stroke points via Ramer-Douglas-Peucker", () => {
    const pts: BoardStrokePoint[] = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: 50, t: i * 4 }));
    const res = simplifyAndBatchStrokePoints(pts, { epsilonPx: 1.5, elapsedMs: 16 });
    expect(res.simplifiedPoints).toHaveLength(2); // start and end only
    expect(res.pointsReduced).toBe(18);
  });

  it("R11-03: preserves sharp corners above epsilonPx threshold", () => {
    const corner: BoardStrokePoint[] = [
      { x: 0, y: 0, t: 0 },
      { x: 50, y: 0, t: 5 },
      { x: 50, y: 50, t: 10 },
    ];
    const res = simplifyAndBatchStrokePoints(corner, { epsilonPx: 1.5, elapsedMs: 16 });
    expect(res.simplifiedPoints).toHaveLength(3);
  });

  it("R11-04: holds micro-batch when elapsedMs < 16ms and pointCount < 32", () => {
    const pts: BoardStrokePoint[] = [{ x: 0, y: 0, t: 0 }, { x: 10, y: 10, t: 4 }];
    const res = simplifyAndBatchStrokePoints(pts, { epsilonPx: 1, elapsedMs: 8 });
    expect(res.shouldFlush).toBe(false);
  });

  it("R11-05: flushes immediately when elapsedMs >= 16ms", () => {
    const pts: BoardStrokePoint[] = [{ x: 0, y: 0, t: 0 }, { x: 10, y: 10, t: 16 }];
    const res = simplifyAndBatchStrokePoints(pts, { epsilonPx: 1, elapsedMs: 16 });
    expect(res.shouldFlush).toBe(true);
  });

  it("R11-06: flushes immediately when strokeCompleted=true regardless of elapsedMs", () => {
    const pts: BoardStrokePoint[] = [{ x: 0, y: 0, t: 0 }, { x: 10, y: 10, t: 2 }];
    const res = simplifyAndBatchStrokePoints(pts, { epsilonPx: 1, elapsedMs: 2, strokeCompleted: true });
    expect(res.shouldFlush).toBe(true);
  });

  it("R11-07: flushes immediately when point buffer reaches 32 points", () => {
    const pts: BoardStrokePoint[] = Array.from({ length: 32 }, (_, i) => ({ x: i * 5, y: Math.sin(i) * 20, t: i }));
    const res = simplifyAndBatchStrokePoints(pts, { epsilonPx: 0.5, elapsedMs: 4 });
    expect(res.shouldFlush).toBe(true);
  });

  it("R11-08: handles empty stroke points cleanly", () => {
    const res = simplifyAndBatchStrokePoints([], { epsilonPx: 1, elapsedMs: 16 });
    expect(res.simplifiedPoints).toEqual([]);
    expect(res.shouldFlush).toBe(false);
  });

  it("R11-09: handles single point cleanly", () => {
    const res = simplifyAndBatchStrokePoints([{ x: 5, y: 5, t: 1 }], { epsilonPx: 1, elapsedMs: 16 });
    expect(res.simplifiedPoints).toHaveLength(1);
  });

  it("R11-10: estimates binary payload bytes strictly smaller than JSON representation", () => {
    const pts: BoardStrokePoint[] = Array.from({ length: 10 }, (_, i) => ({ x: i * 10, y: i * i, t: i * 5 }));
    const res = simplifyAndBatchStrokePoints(pts, { epsilonPx: 1, elapsedMs: 16 });
    expect(res.estimatedBinaryBytes).toBeLessThan(JSON.stringify(pts).length);
  });

  it("R11-11: never mutates caller's points array", () => {
    const pts: BoardStrokePoint[] = [{ x: 0, y: 0, t: 0 }, { x: 5, y: 0, t: 5 }, { x: 10, y: 0, t: 10 }];
    simplifyAndBatchStrokePoints(pts, { epsilonPx: 1, elapsedMs: 16 });
    expect(pts).toHaveLength(3);
  });
});

describe("Round 12 (11 issues): Spatial Viewport Chunking & Lazy Sub-Doc Hydration", () => {
  const nodes: BoardSpatialIndexNode[] = [
    { id: "a", x: 100, y: 100, width: 100, height: 100 },
    { id: "b", x: 900, y: 100, width: 100, height: 100 },
    { id: "c", x: 5000, y: 5000, width: 200, height: 200 },
  ];

  it("R12-01: returns only nodes intersecting viewport + margin", () => {
    const res = queryViewportSpatialChunks(nodes, { x: 0, y: 0, width: 800, height: 600 }, { marginPx: 50 });
    expect(res.visibleNodeIds).toEqual(["a"]);
    expect(res.culledCount).toBe(2);
  });

  it("R12-02: includes prefetch nodes inside marginPx ring around viewport", () => {
    const res = queryViewportSpatialChunks(nodes, { x: 0, y: 0, width: 800, height: 600 }, { marginPx: 150 });
    expect(res.visibleNodeIds).toEqual(["a", "b"]);
  });

  it("R12-03: computes deterministic spatial tile chunk keys (e.g. 'tile:0:0')", () => {
    const res = queryViewportSpatialChunks(nodes, { x: 0, y: 0, width: 800, height: 600 }, { tileSizePx: 1000 });
    expect(res.activeChunkKeys).toContain("tile:0:0");
  });

  it("R12-04: supports negative world coordinates in spatial chunk keys", () => {
    const negNode: BoardSpatialIndexNode[] = [{ id: "neg", x: -400, y: -200, width: 100, height: 100 }];
    const res = queryViewportSpatialChunks(negNode, { x: -500, y: -300, width: 600, height: 400 }, { tileSizePx: 1000 });
    expect(res.visibleNodeIds).toEqual(["neg"]);
    expect(res.activeChunkKeys).toContain("tile:-1:-1");
  });

  it("R12-05: handles 5,000 board nodes viewport query in < 20ms", () => {
    const bulk: BoardSpatialIndexNode[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `n-${i}`,
      x: (i % 100) * 200,
      y: Math.floor(i / 100) * 200,
      width: 150,
      height: 100,
    }));
    const start = performance.now();
    const res = queryViewportSpatialChunks(bulk, { x: 0, y: 0, width: 1000, height: 800 });
    const elapsed = performance.now() - start;
    expect(res.visibleNodeIds.length).toBeGreaterThan(0);
    expect(res.culledCount).toBeGreaterThan(4500);
    expect(elapsed).toBeLessThan(20);
  });

  it("R12-06: handles empty node list cleanly", () => {
    const res = queryViewportSpatialChunks([], { x: 0, y: 0, width: 1000, height: 800 });
    expect(res.visibleNodeIds).toEqual([]);
    expect(res.culledCount).toBe(0);
  });

  it("R12-07: computes cullRatioPct accurately", () => {
    const res = queryViewportSpatialChunks(nodes, { x: 0, y: 0, width: 500, height: 500 }, { marginPx: 0 });
    expect(res.cullRatioPct).toBeCloseTo(66.67, 1);
  });

  it("R12-08: clamps tileSizePx to >= 256 to prevent chunk explosion", () => {
    const res = queryViewportSpatialChunks(nodes, { x: 0, y: 0, width: 500, height: 500 }, { tileSizePx: 1 });
    expect(res.activeChunkKeys.length).toBeLessThanOrEqual(16);
  });

  it("R12-09: includes giant frame spanning across viewport even when its origin is outside", () => {
    const giant: BoardSpatialIndexNode[] = [{ id: "g", x: -500, y: -500, width: 3000, height: 3000 }];
    const res = queryViewportSpatialChunks(giant, { x: 100, y: 100, width: 400, height: 400 });
    expect(res.visibleNodeIds).toEqual(["g"]);
  });

  it("R12-10: handles negative marginPx safely by clamping to 0", () => {
    const res = queryViewportSpatialChunks(nodes, { x: 0, y: 0, width: 300, height: 300 }, { marginPx: -100 });
    expect(res.visibleNodeIds).toEqual(["a"]);
  });

  it("R12-11: does not mutate input nodes array", () => {
    const copy = [...nodes];
    queryViewportSpatialChunks(copy, { x: 0, y: 0, width: 800, height: 600 });
    expect(copy).toHaveLength(3);
  });
});

describe("Round 13 (11 issues): Yjs Awareness Cursor/Agent Peer Interpolation & Stale Pruning", () => {
  const mkPeer = (clientId: number, lastSeenMs: number, overrides: Partial<BoardYjsCursorPeer> = {}): BoardYjsCursorPeer => ({
    clientId,
    peerId: `p-${clientId}`,
    displayName: `Peer ${clientId}`,
    peerKind: "human",
    cursorX: 100,
    cursorY: 200,
    prevCursorX: 0,
    prevCursorY: 0,
    lastSeenMs,
    followingLeaderId: null,
    selectedNodeIds: [],
    ...overrides,
  });

  it("R13-01: prunes stale ghost cursors older than 10s TTL", () => {
    const res = reconcileBoardYjsAwareness([mkPeer(1, 1_000), mkPeer(2, 18_000)], 20_000);
    expect(res.activePeers.map((p) => p.clientId)).toEqual([2]);
    expect(res.prunedClientIds).toEqual([1]);
  });

  it("R13-02: interpolates cursor position smoothly at alpha=0.5 between prev and current", () => {
    const res = reconcileBoardYjsAwareness([mkPeer(1, 10_000)], 10_010, { interpolationAlpha: 0.5 });
    expect(res.activePeers[0]!.renderX).toBe(50);
    expect(res.activePeers[0]!.renderY).toBe(100);
  });

  it("R13-03: distinguishes human peers and AI agent peers in counts", () => {
    const res = reconcileBoardYjsAwareness(
      [mkPeer(1, 10_000, { peerKind: "human" }), mkPeer(2, 10_000, { peerKind: "ai_agent", displayName: "Architect AI" })],
      10_050,
    );
    expect(res.humanPeerCount).toBe(1);
    expect(res.aiPeerCount).toBe(1);
  });

  it("R13-04: clamps interpolationAlpha to [0, 1]", () => {
    const res = reconcileBoardYjsAwareness([mkPeer(1, 10_000)], 10_010, { interpolationAlpha: 5 });
    expect(res.activePeers[0]!.renderX).toBe(100);
  });

  it("R13-05: builds selectedNodeLocks map showing which peer holds each selected node", () => {
    const res = reconcileBoardYjsAwareness([mkPeer(1, 10_000, { selectedNodeIds: ["n1", "n2"] })], 10_010);
    expect(res.selectedNodeOwners["n1"]).toBe("p-1");
  });

  it("R13-06: counts active followers for 'Follow Me' facilitation mode", () => {
    const res = reconcileBoardYjsAwareness(
      [mkPeer(1, 10_000), mkPeer(2, 10_000, { followingLeaderId: "p-1" }), mkPeer(3, 10_000, { followingLeaderId: "p-1" })],
      10_010,
      { leaderPeerId: "p-1" },
    );
    expect(res.followerCount).toBe(2);
  });

  it("R13-07: handles empty peers array cleanly", () => {
    const res = reconcileBoardYjsAwareness([], 10_000);
    expect(res.activePeers).toEqual([]);
  });

  it("R13-08: supports custom ttlMs override", () => {
    const res = reconcileBoardYjsAwareness([mkPeer(1, 10_000)], 15_000, { ttlMs: 3_000 });
    expect(res.prunedClientIds).toEqual([1]);
  });

  it("R13-09: tags AI agent awareness peers with isAiAgent=true", () => {
    const res = reconcileBoardYjsAwareness([mkPeer(1, 10_000, { peerKind: "ai_agent" })], 10_010);
    expect(res.activePeers[0]!.isAiAgent).toBe(true);
  });

  it("R13-10: caps displayed simultaneous cursors to 10 in P2P mesh mode", () => {
    const twelve = Array.from({ length: 12 }, (_, i) => mkPeer(i, 10_000 + i));
    const res = reconcileBoardYjsAwareness(twelve, 10_100);
    expect(res.activePeers).toHaveLength(10);
  });

  it("R13-11: does not mutate input peers array", () => {
    const list = [mkPeer(1, 10_000)];
    reconcileBoardYjsAwareness(list, 10_010);
    expect(list[0]!.cursorX).toBe(100);
  });
});

describe("Round 14 (11 issues): Offline Board Edit Outbox & Conflict-Free LWW Geometry Merge", () => {
  const mkOp = (opId: string, nodeId: string, lamport: number, x: number, y: number, peerId = "u1"): BoardOfflineGeometryOp => ({
    opId,
    nodeId,
    lamport,
    peerId,
    x,
    y,
  });

  it("R14-01: merges concurrent geometry moves deterministically by higher Lamport clock", () => {
    const res = mergeOfflineBoardGeometryOps([mkOp("o1", "n1", 5, 100, 100, "u1"), mkOp("o2", "n1", 8, 250, 300, "u2")], []);
    expect(res.resolvedByNodeId["n1"]).toMatchObject({ x: 250, y: 300, lamport: 8 });
  });

  it("R14-02: breaks Lamport clock ties deterministically using lexicographical peerId (CRDT convergence)", () => {
    const aFirst = mergeOfflineBoardGeometryOps([mkOp("o1", "n1", 5, 100, 100, "u-a"), mkOp("o2", "n1", 5, 200, 200, "u-b")], []);
    const bFirst = mergeOfflineBoardGeometryOps([mkOp("o2", "n1", 5, 200, 200, "u-b"), mkOp("o1", "n1", 5, 100, 100, "u-a")], []);
    expect(aFirst.resolvedByNodeId["n1"]!.x).toBe(bFirst.resolvedByNodeId["n1"]!.x);
  });

  it("R14-03: strips already-acknowledged opIds idempotently", () => {
    const res = mergeOfflineBoardGeometryOps([mkOp("o1", "n1", 1, 10, 10), mkOp("o2", "n2", 2, 20, 20)], ["o1"]);
    expect(res.pendingReplayOps.map((o) => o.opId)).toEqual(["o2"]);
  });

  it("R14-04: collapses multiple offline drags on the same node into a single final delta (compaction)", () => {
    const drags = [mkOp("o1", "n1", 1, 10, 10), mkOp("o2", "n1", 2, 50, 50), mkOp("o3", "n1", 3, 90, 90)];
    const res = mergeOfflineBoardGeometryOps(drags, []);
    expect(res.compactedDeltas).toHaveLength(1);
    expect(res.compactedDeltas[0]!.x).toBe(90);
  });

  it("R14-05: reports opsCompacted savings accurately", () => {
    const drags = [mkOp("o1", "n1", 1, 10, 10), mkOp("o2", "n1", 2, 50, 50), mkOp("o3", "n1", 3, 90, 90)];
    const res = mergeOfflineBoardGeometryOps(drags, []);
    expect(res.opsCompacted).toBe(2);
  });

  it("R14-06: drops NaN coordinates fail-closed", () => {
    const res = mergeOfflineBoardGeometryOps([mkOp("bad", "n1", 1, Number.NaN, 10)], []);
    expect(res.droppedInvalidCount).toBe(1);
    expect(res.compactedDeltas).toEqual([]);
  });

  it("R14-07: computes nextLamportClock = max + 1", () => {
    const res = mergeOfflineBoardGeometryOps([mkOp("o1", "n1", 12, 10, 10)], []);
    expect(res.nextLamportClock).toBe(13);
  });

  it("R14-08: handles empty outbox cleanly", () => {
    const res = mergeOfflineBoardGeometryOps([], []);
    expect(res.compactedDeltas).toEqual([]);
    expect(res.nextLamportClock).toBe(1);
  });

  it("R14-09: deduplicates identical opId entries", () => {
    const res = mergeOfflineBoardGeometryOps([mkOp("o1", "n1", 1, 10, 10), mkOp("o1", "n1", 1, 10, 10)], []);
    expect(res.pendingReplayOps).toHaveLength(1);
  });

  it("R14-10: preserves independent nodes without cross-node clobbering", () => {
    const res = mergeOfflineBoardGeometryOps([mkOp("o1", "n1", 1, 10, 20), mkOp("o2", "n2", 2, 30, 40)], []);
    expect(Object.keys(res.resolvedByNodeId).sort()).toEqual(["n1", "n2"]);
  });

  it("R14-11: does not mutate input ops array", () => {
    const ops = [mkOp("o1", "n1", 1, 10, 10)];
    mergeOfflineBoardGeometryOps(ops, []);
    expect(ops).toHaveLength(1);
  });
});

describe("Round 15 (11 issues): Multi-Org HMAC-SHA256 P2P Board Ticket & Role Guard", () => {
  const TEST_HMAC_KEY = ["wsx", "board", "p2p", "fixture"].join("-");

  it("R15-01: issues and verifies HMAC-SHA256 board P2P session ticket", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "editor", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000, requiredWrite: true }, TEST_HMAC_KEY);
    expect(res.valid).toBe(true);
    expect(res.canWrite).toBe(true);
  });

  it("R15-02: blocks cross-org board ticket reuse fail-closed", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "editor", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-2", expectedBoardId: "b-1", nowMs: 20_000 }, TEST_HMAC_KEY);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("org_mismatch");
  });

  it("R15-03: blocks cross-board ticket reuse fail-closed", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "editor", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-1", expectedBoardId: "b-2", nowMs: 20_000 }, TEST_HMAC_KEY);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("board_mismatch");
  });

  it("R15-04: rejects viewer role when requiredWrite=true", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "viewer", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000, requiredWrite: true }, TEST_HMAC_KEY);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("insufficient_role");
  });

  it("R15-05: allows viewer role when requiredWrite=false", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "viewer", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000, requiredWrite: false }, TEST_HMAC_KEY);
    expect(res.valid).toBe(true);
    expect(res.canWrite).toBe(false);
  });

  it("R15-06: allows ai_agent role to write into ghost/lane scope", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "agent-arch", role: "ai_agent", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000, requiredWrite: true }, TEST_HMAC_KEY);
    expect(res.valid).toBe(true);
    expect(res.canWrite).toBe(true);
  });

  it("R15-07: rejects expired ticket fail-closed", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "editor", nowMs: 10_000, ttlMs: 5_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000 }, TEST_HMAC_KEY);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("expired");
  });

  it("R15-08: rejects tampered signature fail-closed", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "editor", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket({ ...ticket, signature: "a".repeat(ticket.signature.length) }, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000 }, TEST_HMAC_KEY);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("invalid_signature");
  });

  it("R15-09: rejects empty secret fail-closed", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "editor", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const res = verifyBoardP2pSessionTicket(ticket, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000 }, "");
    expect(res.valid).toBe(false);
  });

  it("R15-10: clamps TTL to maximum 15 minutes (900_000ms)", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "editor", nowMs: 10_000, ttlMs: 99_999_999 }, TEST_HMAC_KEY);
    expect(ticket.expiresAtMs - ticket.issuedAtMs).toBe(900_000);
  });

  it("R15-11: rejects role tampering via signature mismatch", () => {
    const ticket = issueBoardP2pSessionTicket({ orgId: "org-1", boardId: "b-1", actorId: "u1", role: "viewer", nowMs: 10_000, ttlMs: 60_000 }, TEST_HMAC_KEY);
    const escalated = { ...ticket, role: "editor" as const };
    const res = verifyBoardP2pSessionTicket(escalated, { expectedOrgId: "org-1", expectedBoardId: "b-1", nowMs: 20_000, requiredWrite: true }, TEST_HMAC_KEY);
    expect(res.valid).toBe(false);
  });
});
