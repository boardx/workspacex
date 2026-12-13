/**
 * 3D Meeting Room Spatial Board Projection & Zero-Extra-Server WebRTC DataChannel Sync
 *
 * Implements:
 * - Round 6: 3D surface mount (wall / easel / tabletop) & raycast UV ⇄ canonical 2D board (x, y)
 * - Round 7: Distance & frustum-aware 3D texture LOD (4K / 2K / 1K / 512px) + dirty-rect merge
 * - Round 8: 3D avatar laser pointer projection, gaze awareness & Focus-on-Board camera framing
 * - Round 9: Multi-board 3D room switcher & private booth board isolation
 * - Round 10: Zero-extra-server WebRTC DataChannel P2P board delta relay (<= 10 peers, 16KB chunking)
 */

export const MAX_BOARD_WEBRTC_PEERS = 10;
export const WEBRTC_SCTP_CHUNK_BYTES = 16_384;

export type Board3dSurfaceType = "wall" | "easel" | "tabletop";

export interface Board3dMountSpec {
  mountId: string;
  boardId: string;
  surfaceType: Board3dSurfaceType;
  worldWidthMeters: number;
  worldHeightMeters: number;
  canvasWidthPx: number;
  canvasHeightPx: number;
  originWorldX: number;
  originWorldY: number;
  originWorldZ: number;
  zoneId: string | null;
  zonePrivate: boolean;
}

export interface Board3dUvPoint {
  u: number;
  v: number;
}

export interface Board2dViewportTransform {
  panX: number;
  panY: number;
  zoom: number;
}

export interface Board3dRaycastProjection {
  hit: boolean;
  boardX: number;
  boardY: number;
  surfaceType: Board3dSurfaceType;
  worldPoint: { x: number; y: number; z: number };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function project3dRaycastToBoard2d(
  mount: Board3dMountSpec,
  uv: Board3dUvPoint,
  viewport: Board2dViewportTransform = { panX: 0, panY: 0, zoom: 1 },
): Board3dRaycastProjection {
  if (
    !Number.isFinite(uv.u) ||
    !Number.isFinite(uv.v) ||
    uv.u < 0 ||
    uv.u > 1 ||
    uv.v < 0 ||
    uv.v > 1
  ) {
    return {
      hit: false,
      boardX: 0,
      boardY: 0,
      surfaceType: mount.surfaceType,
      worldPoint: { x: mount.originWorldX, y: mount.originWorldY, z: mount.originWorldZ },
    };
  }

  const safeZoom = Math.max(0.1, Number.isFinite(viewport.zoom) ? viewport.zoom : 1);
  // Invert V-up (3D) to Y-down (2D canonical board coordinates)
  const localPxX = uv.u * mount.canvasWidthPx;
  const localPxY = (1 - uv.v) * mount.canvasHeightPx;
  const boardX = round2(viewport.panX + localPxX / safeZoom);
  const boardY = round2(viewport.panY + localPxY / safeZoom);

  const worldX = round2(mount.originWorldX + (uv.u - 0.5) * mount.worldWidthMeters);
  const worldY =
    mount.surfaceType === "tabletop"
      ? round2(mount.originWorldY)
      : round2(mount.originWorldY + (uv.v - 0.5) * mount.worldHeightMeters);
  const worldZ =
    mount.surfaceType === "tabletop"
      ? round2(mount.originWorldZ + (0.5 - uv.v) * mount.worldHeightMeters)
      : round2(mount.originWorldZ);

  return {
    hit: true,
    boardX,
    boardY,
    surfaceType: mount.surfaceType,
    worldPoint: { x: worldX, y: worldY, z: worldZ },
  };
}

export interface Board3dDirtyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Board3dLodInput {
  distanceMeters: number;
  inFrustum: boolean;
  dirtyRects: readonly Board3dDirtyRect[];
  uplinkKbps: number;
}

export interface Board3dLodBudget {
  textureMaxDimPx: 4096 | 2048 | 1024 | 512;
  refreshHz: number;
  shouldUpload: boolean;
  mergedDirtyRect: Board3dDirtyRect | null;
  estimatedVramMb: number;
}

export function compute3dBoardLodBudget(input: Board3dLodInput): Board3dLodBudget {
  const dist = Math.max(0, input.distanceMeters);

  let tierIndex = 0; // 0=4096, 1=2048, 2=1024, 3=512
  let refreshHz = 30;

  if (dist > 12) {
    tierIndex = 3;
    refreshHz = 2;
  } else if (dist > 6) {
    tierIndex = 2;
    refreshHz = 10;
  } else if (dist > 2.5) {
    tierIndex = 1;
    refreshHz = 20;
  }

  if (input.uplinkKbps < 800 && tierIndex < 3) {
    tierIndex += 1;
  }

  const dims: ReadonlyArray<4096 | 2048 | 1024 | 512> = [4096, 2048, 1024, 512];
  const textureMaxDimPx = dims[tierIndex]!;

  let mergedDirtyRect: Board3dDirtyRect | null = null;
  if (input.dirtyRects.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const r of input.dirtyRects) {
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.width);
      maxY = Math.max(maxY, r.y + r.height);
    }
    mergedDirtyRect = {
      x: minX,
      y: minY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    };
  }

  const effectiveRefreshHz = input.inFrustum ? refreshHz : 0;
  const shouldUpload = input.inFrustum && mergedDirtyRect !== null;
  // RGBA8 + ~33% mipmap chain
  const estimatedVramMb = round2((textureMaxDimPx * textureMaxDimPx * 4 * 1.33) / (1024 * 1024));

  return {
    textureMaxDimPx,
    refreshHz: effectiveRefreshHz,
    shouldUpload,
    mergedDirtyRect,
    estimatedVramMb,
  };
}

export interface Board3dAvatarInteractionInput {
  avatarPos: { x: number; y: number; z: number };
  boardMount: Board3dMountSpec;
  laserActive: boolean;
  laserUv?: Board3dUvPoint;
  focusRequested: boolean;
}

export interface Board3dCameraPose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
}

export interface Board3dAvatarInteractionResult {
  distanceMeters: number;
  withinInteractiveReach: boolean;
  gazeAttendingBoard: boolean;
  laserVisible: boolean;
  laserBoardPoint: { x: number; y: number } | null;
  focusCameraPose: Board3dCameraPose | null;
}

export function compute3dAvatarBoardInteraction(
  input: Board3dAvatarInteractionInput,
): Board3dAvatarInteractionResult {
  const { avatarPos, boardMount } = input;
  const dx = avatarPos.x - boardMount.originWorldX;
  const dy = avatarPos.y - boardMount.originWorldY;
  const dz = avatarPos.z - boardMount.originWorldZ;
  const distanceMeters = round2(Math.hypot(dx, dy, dz));

  const withinInteractiveReach = distanceMeters <= 3.5;
  const gazeAttendingBoard = distanceMeters <= 8;

  let laserVisible = false;
  let laserBoardPoint: { x: number; y: number } | null = null;
  if (input.laserActive && distanceMeters <= 15 && input.laserUv) {
    const projected = project3dRaycastToBoard2d(boardMount, input.laserUv);
    if (projected.hit) {
      laserVisible = true;
      laserBoardPoint = { x: projected.boardX, y: projected.boardY };
    }
  }

  let focusCameraPose: Board3dCameraPose | null = null;
  if (input.focusRequested) {
    const target = {
      x: boardMount.originWorldX,
      y: boardMount.originWorldY,
      z: boardMount.originWorldZ,
    };
    const standoff = Math.max(1.8, boardMount.worldWidthMeters * 0.65);
    const position =
      boardMount.surfaceType === "tabletop"
        ? { x: target.x, y: round2(target.y + standoff), z: round2(target.z + 0.6) }
        : { x: target.x, y: target.y, z: round2(target.z + standoff) };
    focusCameraPose = { position, target };
  }

  return {
    distanceMeters,
    withinInteractiveReach,
    gazeAttendingBoard,
    laserVisible,
    laserBoardPoint,
    focusCameraPose,
  };
}

export interface Board3dRoomSurface {
  mountId: string;
  boardId: string;
  title: string;
  surfaceType: Board3dSurfaceType;
  zoneId: string | null;
  zonePrivate: boolean;
  active: boolean;
}

export interface Board3dRoomVisibilityOptions {
  viewerZoneId: string | null;
  requestedMountId?: string;
  facilitatorOverride?: boolean;
}

export interface Board3dRoomVisibilityResult {
  visibleSurfaces: Board3dRoomSurface[];
  isolatedMountIds: string[];
  primaryMountId: string | null;
  totalActiveBoardCount: number;
}

export function resolve3dRoomBoardVisibility(
  surfaces: readonly Board3dRoomSurface[],
  options: Board3dRoomVisibilityOptions,
): Board3dRoomVisibilityResult {
  const activeSurfaces = surfaces.filter((s) => s.active);
  const visibleSurfaces: Board3dRoomSurface[] = [];
  const isolatedMountIds: string[] = [];

  for (const surface of activeSurfaces) {
    const canSee =
      Boolean(options.facilitatorOverride) ||
      !surface.zonePrivate ||
      (surface.zoneId !== null && surface.zoneId === options.viewerZoneId);

    if (canSee) {
      visibleSurfaces.push(surface);
    } else {
      isolatedMountIds.push(surface.mountId);
    }
  }

  const visibleIds = new Set(visibleSurfaces.map((s) => s.mountId));
  let primaryMountId: string | null = visibleSurfaces[0]?.mountId ?? null;
  if (options.requestedMountId && visibleIds.has(options.requestedMountId)) {
    primaryMountId = options.requestedMountId;
  }

  return {
    visibleSurfaces,
    isolatedMountIds,
    primaryMountId,
    totalActiveBoardCount: activeSurfaces.length,
  };
}

export interface WebRtcBoardSyncPlanInput {
  existingPeerIds: readonly string[];
  localPeerId: string;
  payloadBytes: number;
  channelKind?: "yjs_delta" | "awareness_cursor";
}

export interface WebRtcBoardSyncPlanResult {
  mode: "p2p_mesh_editor" | "observer_readonly";
  targetPeerIds: string[];
  chunkCount: number;
  ordered: boolean;
  maxRetransmits: number | null;
  serverHopCount: 0;
}

export function planWebRtcBoardDataChannelSync(
  input: WebRtcBoardSyncPlanInput,
): WebRtcBoardSyncPlanResult {
  const uniquePeers = Array.from(
    new Set(input.existingPeerIds.map((p) => p.trim()).filter((p) => p.length > 0)),
  );
  const localId = input.localPeerId.trim();
  const alreadyPresent = uniquePeers.includes(localId);

  const channelKind = input.channelKind ?? "yjs_delta";
  const ordered = channelKind === "yjs_delta";
  const maxRetransmits = channelKind === "yjs_delta" ? null : 0;
  const safeBytes = Math.max(0, Math.floor(input.payloadBytes));
  const chunkCount = safeBytes === 0 ? 0 : Math.ceil(safeBytes / WEBRTC_SCTP_CHUNK_BYTES);

  if (!localId || (!alreadyPresent && uniquePeers.length >= MAX_BOARD_WEBRTC_PEERS)) {
    return {
      mode: "observer_readonly",
      targetPeerIds: [],
      chunkCount,
      ordered,
      maxRetransmits,
      serverHopCount: 0,
    };
  }

  const targetPeerIds = uniquePeers.filter((id) => id !== localId);
  return {
    mode: "p2p_mesh_editor",
    targetPeerIds,
    chunkCount,
    ordered,
    maxRetransmits,
    serverHopCount: 0,
  };
}
