/**
 * Yjs Board CRDT Real-Time Sync Optimization Engine
 *
 * Implements:
 * - Round 11: 16ms (60fps) stroke micro-batcher & Ramer-Douglas-Peucker path simplification
 * - Round 12: Spatial viewport chunking & lazy sub-doc tile hydration (5,000+ nodes <20ms)
 * - Round 13: Yjs Awareness binary cursor/AI-peer interpolation, selection locks & 10s stale pruning
 * - Round 14: Offline board geometry outbox, deterministic Lamport+peerId LWW merge & compaction
 * - Round 15: Multi-org HMAC-SHA256 P2P board session ticket & RBAC write guard
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const BOARD_YJS_FRAME_WINDOW_MS = 16;
export const BOARD_YJS_AWARENESS_TTL_MS = 10_000;
export const BOARD_P2P_MAX_TICKET_TTL_MS = 900_000;

export interface BoardStrokePoint {
  x: number;
  y: number;
  t: number;
}

export interface BoardStrokeBatchOptions {
  epsilonPx: number;
  elapsedMs: number;
  strokeCompleted?: boolean;
}

export interface BoardStrokeBatchResult {
  simplifiedPoints: BoardStrokePoint[];
  pointsReduced: number;
  shouldFlush: boolean;
  estimatedBinaryBytes: number;
}

function perpendicularDistance(
  pt: BoardStrokePoint,
  lineStart: BoardStrokePoint,
  lineEnd: BoardStrokePoint,
): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const denom = Math.hypot(dx, dy);
  if (denom === 0) {
    return Math.hypot(pt.x - lineStart.x, pt.y - lineStart.y);
  }
  return Math.abs(dy * pt.x - dx * pt.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x) / denom;
}

function rdpSimplify(points: readonly BoardStrokePoint[], epsilon: number): BoardStrokePoint[] {
  if (points.length <= 2) {
    return points.map((p) => ({ ...p }));
  }

  let maxDist = 0;
  let maxIndex = 0;
  const first = points[0]!;
  const last = points[points.length - 1]!;

  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i]!, first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIndex = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, maxIndex + 1), epsilon);
    const right = rdpSimplify(points.slice(maxIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [{ ...first }, { ...last }];
}

export function simplifyAndBatchStrokePoints(
  points: readonly BoardStrokePoint[],
  options: BoardStrokeBatchOptions,
): BoardStrokeBatchResult {
  if (points.length === 0) {
    return {
      simplifiedPoints: [],
      pointsReduced: 0,
      shouldFlush: false,
      estimatedBinaryBytes: 0,
    };
  }

  const epsilon = Math.max(0, options.epsilonPx);
  const simplifiedPoints = rdpSimplify(points, epsilon);
  const pointsReduced = Math.max(0, points.length - simplifiedPoints.length);
  const shouldFlush =
    Boolean(options.strokeCompleted) ||
    options.elapsedMs >= BOARD_YJS_FRAME_WINDOW_MS ||
    points.length >= 32;

  // Compact binary encoding: 4-byte header + 6 bytes per delta-encoded (x, y, dt) point
  const estimatedBinaryBytes = 4 + simplifiedPoints.length * 6;

  return {
    simplifiedPoints,
    pointsReduced,
    shouldFlush,
    estimatedBinaryBytes,
  };
}

export interface BoardSpatialIndexNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BoardSpatialViewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BoardSpatialChunkOptions {
  marginPx?: number;
  tileSizePx?: number;
}

export interface BoardSpatialChunkResult {
  visibleNodeIds: string[];
  culledCount: number;
  cullRatioPct: number;
  activeChunkKeys: string[];
}

export function queryViewportSpatialChunks(
  nodes: readonly BoardSpatialIndexNode[],
  viewport: BoardSpatialViewport,
  options: BoardSpatialChunkOptions = {},
): BoardSpatialChunkResult {
  const margin = Math.max(0, options.marginPx ?? 100);
  const tileSize = Math.max(256, Math.floor(options.tileSizePx ?? 1000));

  const minX = viewport.x - margin;
  const minY = viewport.y - margin;
  const maxX = viewport.x + viewport.width + margin;
  const maxY = viewport.y + viewport.height + margin;

  const visibleNodeIds: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (n.x + n.width >= minX && n.x <= maxX && n.y + n.height >= minY && n.y <= maxY) {
      visibleNodeIds.push(n.id);
    }
  }

  const startTileX = Math.floor(minX / tileSize);
  const endTileX = Math.floor(maxX / tileSize);
  const startTileY = Math.floor(minY / tileSize);
  const endTileY = Math.floor(maxY / tileSize);

  const activeChunkKeys: string[] = [];
  for (let tx = startTileX; tx <= endTileX; tx++) {
    for (let ty = startTileY; ty <= endTileY; ty++) {
      activeChunkKeys.push(`tile:${tx}:${ty}`);
      if (activeChunkKeys.length >= 64) break;
    }
    if (activeChunkKeys.length >= 64) break;
  }

  const culledCount = Math.max(0, nodes.length - visibleNodeIds.length);
  const cullRatioPct =
    nodes.length > 0 ? Math.round((culledCount / nodes.length) * 10000) / 100 : 0;

  return {
    visibleNodeIds,
    culledCount,
    cullRatioPct,
    activeChunkKeys,
  };
}

export interface BoardYjsCursorPeer {
  clientId: number;
  peerId: string;
  displayName: string;
  peerKind: "human" | "ai_agent";
  cursorX: number;
  cursorY: number;
  prevCursorX: number;
  prevCursorY: number;
  lastSeenMs: number;
  followingLeaderId: string | null;
  selectedNodeIds: string[];
}

export interface BoardYjsInterpolatedPeer extends BoardYjsCursorPeer {
  renderX: number;
  renderY: number;
  isAiAgent: boolean;
}

export interface BoardYjsAwarenessOptions {
  ttlMs?: number;
  interpolationAlpha?: number;
  leaderPeerId?: string;
}

export interface BoardYjsAwarenessResult {
  activePeers: BoardYjsInterpolatedPeer[];
  prunedClientIds: number[];
  humanPeerCount: number;
  aiPeerCount: number;
  followerCount: number;
  selectedNodeOwners: Record<string, string>;
}

export function reconcileBoardYjsAwareness(
  peers: readonly BoardYjsCursorPeer[],
  nowMs: number,
  options: BoardYjsAwarenessOptions = {},
): BoardYjsAwarenessResult {
  const ttlMs = Math.max(1_000, options.ttlMs ?? BOARD_YJS_AWARENESS_TTL_MS);
  const alpha = Math.max(0, Math.min(1, options.interpolationAlpha ?? 1));

  const alive: BoardYjsCursorPeer[] = [];
  const prunedClientIds: number[] = [];

  for (const peer of peers) {
    if (nowMs - peer.lastSeenMs > ttlMs) {
      prunedClientIds.push(peer.clientId);
    } else {
      alive.push(peer);
    }
  }

  // Cap rendered simultaneous P2P cursors to 10 (freshest first)
  const capped = [...alive]
    .sort((a, b) => b.lastSeenMs - a.lastSeenMs)
    .slice(0, 10);

  const selectedNodeOwners: Record<string, string> = {};
  const activePeers: BoardYjsInterpolatedPeer[] = capped.map((p) => {
    for (const nodeId of p.selectedNodeIds) {
      if (!selectedNodeOwners[nodeId]) {
        selectedNodeOwners[nodeId] = p.peerId;
      }
    }
    return {
      ...p,
      renderX: Math.round((p.prevCursorX + (p.cursorX - p.prevCursorX) * alpha) * 100) / 100,
      renderY: Math.round((p.prevCursorY + (p.cursorY - p.prevCursorY) * alpha) * 100) / 100,
      isAiAgent: p.peerKind === "ai_agent",
    };
  });

  const humanPeerCount = activePeers.filter((p) => !p.isAiAgent).length;
  const aiPeerCount = activePeers.filter((p) => p.isAiAgent).length;
  const followerCount = options.leaderPeerId
    ? activePeers.filter((p) => p.followingLeaderId === options.leaderPeerId).length
    : 0;

  return {
    activePeers,
    prunedClientIds,
    humanPeerCount,
    aiPeerCount,
    followerCount,
    selectedNodeOwners,
  };
}

export interface BoardOfflineGeometryOp {
  opId: string;
  nodeId: string;
  lamport: number;
  peerId: string;
  x: number;
  y: number;
}

export interface BoardOfflineGeometryMergeResult {
  resolvedByNodeId: Record<string, BoardOfflineGeometryOp>;
  pendingReplayOps: BoardOfflineGeometryOp[];
  compactedDeltas: BoardOfflineGeometryOp[];
  opsCompacted: number;
  droppedInvalidCount: number;
  nextLamportClock: number;
}

function isLwwWinner(candidate: BoardOfflineGeometryOp, current: BoardOfflineGeometryOp): boolean {
  if (candidate.lamport !== current.lamport) {
    return candidate.lamport > current.lamport;
  }
  return candidate.peerId > current.peerId;
}

export function mergeOfflineBoardGeometryOps(
  ops: readonly BoardOfflineGeometryOp[],
  acknowledgedOpIds: readonly string[],
): BoardOfflineGeometryMergeResult {
  const ackSet = new Set(acknowledgedOpIds);
  const seenOpIds = new Set<string>();
  const pendingReplayOps: BoardOfflineGeometryOp[] = [];
  const resolvedByNodeId: Record<string, BoardOfflineGeometryOp> = {};

  let droppedInvalidCount = 0;
  let maxLamport = 0;

  for (const op of ops) {
    if (op.lamport > maxLamport) {
      maxLamport = op.lamport;
    }
    if (!Number.isFinite(op.x) || !Number.isFinite(op.y) || !op.nodeId.trim()) {
      droppedInvalidCount += 1;
      continue;
    }
    if (ackSet.has(op.opId) || seenOpIds.has(op.opId)) {
      continue;
    }
    seenOpIds.add(op.opId);
    pendingReplayOps.push({ ...op });

    const existing = resolvedByNodeId[op.nodeId];
    if (!existing || isLwwWinner(op, existing)) {
      resolvedByNodeId[op.nodeId] = { ...op };
    }
  }

  const compactedDeltas = Object.values(resolvedByNodeId);
  const opsCompacted = Math.max(0, pendingReplayOps.length - compactedDeltas.length);

  return {
    resolvedByNodeId,
    pendingReplayOps,
    compactedDeltas,
    opsCompacted,
    droppedInvalidCount,
    nextLamportClock: maxLamport + 1,
  };
}

export type BoardP2pActorRole = "editor" | "commenter" | "viewer" | "ai_agent";

export interface BoardP2pTicketInput {
  orgId: string;
  boardId: string;
  actorId: string;
  role: BoardP2pActorRole;
  nowMs: number;
  ttlMs: number;
}

export interface BoardP2pSessionTicket {
  orgId: string;
  boardId: string;
  actorId: string;
  role: BoardP2pActorRole;
  issuedAtMs: number;
  expiresAtMs: number;
  signature: string;
}

function signBoardTicket(
  orgId: string,
  boardId: string,
  actorId: string,
  role: BoardP2pActorRole,
  issuedAtMs: number,
  expiresAtMs: number,
  secret: string,
): string {
  const payload = `${orgId}:${boardId}:${actorId}:${role}:${issuedAtMs}:${expiresAtMs}`;
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function issueBoardP2pSessionTicket(
  input: BoardP2pTicketInput,
  secret: string,
): BoardP2pSessionTicket {
  const ttl = Math.max(1_000, Math.min(BOARD_P2P_MAX_TICKET_TTL_MS, Math.floor(input.ttlMs)));
  const issuedAtMs = Math.floor(input.nowMs);
  const expiresAtMs = issuedAtMs + ttl;
  const signature = signBoardTicket(
    input.orgId,
    input.boardId,
    input.actorId,
    input.role,
    issuedAtMs,
    expiresAtMs,
    secret,
  );
  return {
    orgId: input.orgId,
    boardId: input.boardId,
    actorId: input.actorId,
    role: input.role,
    issuedAtMs,
    expiresAtMs,
    signature,
  };
}

export interface BoardP2pTicketVerifyContext {
  expectedOrgId: string;
  expectedBoardId: string;
  nowMs: number;
  requiredWrite?: boolean;
}

export interface BoardP2pTicketVerifyResult {
  valid: boolean;
  canWrite: boolean;
  reason?:
    | "missing_secret"
    | "org_mismatch"
    | "board_mismatch"
    | "expired"
    | "invalid_signature"
    | "insufficient_role";
}

export function verifyBoardP2pSessionTicket(
  ticket: BoardP2pSessionTicket,
  ctx: BoardP2pTicketVerifyContext,
  secret: string,
): BoardP2pTicketVerifyResult {
  if (!secret.trim()) {
    return { valid: false, canWrite: false, reason: "missing_secret" };
  }
  if (ticket.orgId !== ctx.expectedOrgId) {
    return { valid: false, canWrite: false, reason: "org_mismatch" };
  }
  if (ticket.boardId !== ctx.expectedBoardId) {
    return { valid: false, canWrite: false, reason: "board_mismatch" };
  }
  if (ctx.nowMs > ticket.expiresAtMs) {
    return { valid: false, canWrite: false, reason: "expired" };
  }

  const expectedSig = signBoardTicket(
    ticket.orgId,
    ticket.boardId,
    ticket.actorId,
    ticket.role,
    ticket.issuedAtMs,
    ticket.expiresAtMs,
    secret,
  );

  const actualBuf = Buffer.from(ticket.signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return { valid: false, canWrite: false, reason: "invalid_signature" };
  }

  const canWrite = ticket.role === "editor" || ticket.role === "ai_agent";
  if (ctx.requiredWrite && !canWrite) {
    return { valid: false, canWrite: false, reason: "insufficient_role" };
  }

  return { valid: true, canWrite };
}
