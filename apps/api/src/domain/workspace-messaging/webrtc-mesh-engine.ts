/**
 * Zero-Extra-Server WebRTC Full-Mesh P2P Engine (<= 10 peers)
 *
 * Implements:
 * - Round 1: 10-peer full-mesh admission, observer fallback, asymmetric Polite/Impolite roles
 * - Round 2: W3C Perfect Negotiation glare guard, ICE candidate buffering & restart backoff
 * - Round 3: Adaptive bitrate / resolution / FPS governor with Opus FEC & DTX
 * - Round 4: Active-speaker & pinned-peer priority + screen-share bandwidth allocation
 * - Round 5: 3D spatial voice attenuation, stereo panning, private booth isolation & stage override
 */

export const MAX_WEBRTC_MESH_PEERS = 10;
export const MAX_QUEUED_ICE_CANDIDATES = 64;
export const MAX_ICE_RESTART_ATTEMPTS = 3;

export interface MeshPeerLink {
  remotePeerId: string;
  polite: boolean;
}

export interface MeshAdmissionResult {
  admitted: boolean;
  mode: "mesh_peer" | "observer_text_only";
  topology: "p2p_full_mesh";
  peerLinks: MeshPeerLink[];
  totalMeshConnections: number;
  reason?: "empty_user_id" | "mesh_capacity_reached";
}

export function admitMeshParticipant(
  existingPeers: readonly string[],
  joiningUserId: string,
): MeshAdmissionResult {
  const userId = joiningUserId.trim();
  const uniqueExisting = Array.from(
    new Set(existingPeers.map((id) => id.trim()).filter((id) => id.length > 0)),
  );

  if (!userId) {
    const n = uniqueExisting.length;
    return {
      admitted: false,
      mode: "observer_text_only",
      topology: "p2p_full_mesh",
      peerLinks: [],
      totalMeshConnections: (n * (n - 1)) / 2,
      reason: "empty_user_id",
    };
  }

  const alreadyPresent = uniqueExisting.includes(userId);
  if (!alreadyPresent && uniqueExisting.length >= MAX_WEBRTC_MESH_PEERS) {
    const n = uniqueExisting.length;
    return {
      admitted: false,
      mode: "observer_text_only",
      topology: "p2p_full_mesh",
      peerLinks: [],
      totalMeshConnections: (n * (n - 1)) / 2,
      reason: "mesh_capacity_reached",
    };
  }

  const remotePeers = uniqueExisting.filter((id) => id !== userId);
  const totalParticipants = remotePeers.length + 1;
  const peerLinks: MeshPeerLink[] = remotePeers.map((remotePeerId) => ({
    remotePeerId,
    // Deterministic lexicographical ordering guarantees asymmetric polite/impolite assignment
    polite: userId < remotePeerId,
  }));

  return {
    admitted: true,
    mode: "mesh_peer",
    topology: "p2p_full_mesh",
    peerLinks,
    totalMeshConnections: (totalParticipants * (totalParticipants - 1)) / 2,
  };
}

export type NegotiationSignalingState = "stable" | "have-local-offer" | "have-remote-offer";

export interface NegotiationPeerState {
  polite: boolean;
  makingOffer: boolean;
  signalingState: NegotiationSignalingState;
  hasRemoteDescription: boolean;
  queuedIceCandidates: string[];
  iceRestartCount: number;
}

export type NegotiationSignalEvent =
  | { type: "offer"; sdp: string }
  | { type: "answer"; sdp: string }
  | { type: "ice_candidate"; candidate: string }
  | { type: "ice_failed" };

export type NegotiationAction =
  | "accept_offer_and_answer"
  | "rollback_and_accept_offer"
  | "ignore_glare_offer"
  | "apply_answer"
  | "ignore_unexpected_answer"
  | "queue_ice_candidate"
  | "apply_ice_candidate"
  | "restart_ice"
  | "disconnect_peer";

export interface NegotiationStepResult {
  action: NegotiationAction;
  state: NegotiationPeerState;
  flushedIceCandidates: string[];
  retryDelayMs?: number;
}

export function resolvePerfectNegotiationStep(
  current: NegotiationPeerState,
  event: NegotiationSignalEvent,
): NegotiationStepResult {
  const nextBase: NegotiationPeerState = {
    ...current,
    queuedIceCandidates: [...current.queuedIceCandidates],
  };

  if (event.type === "offer") {
    const offerCollision = current.makingOffer || current.signalingState !== "stable";
    if (offerCollision && !current.polite) {
      return {
        action: "ignore_glare_offer",
        state: nextBase,
        flushedIceCandidates: [],
      };
    }

    const flushed = [...nextBase.queuedIceCandidates];
    nextBase.queuedIceCandidates = [];
    nextBase.hasRemoteDescription = true;
    nextBase.makingOffer = false;
    nextBase.signalingState = "stable";

    return {
      action: offerCollision ? "rollback_and_accept_offer" : "accept_offer_and_answer",
      state: nextBase,
      flushedIceCandidates: flushed,
    };
  }

  if (event.type === "answer") {
    if (current.signalingState !== "have-local-offer") {
      return {
        action: "ignore_unexpected_answer",
        state: nextBase,
        flushedIceCandidates: [],
      };
    }

    const flushed = [...nextBase.queuedIceCandidates];
    nextBase.queuedIceCandidates = [];
    nextBase.hasRemoteDescription = true;
    nextBase.makingOffer = false;
    nextBase.signalingState = "stable";

    return {
      action: "apply_answer",
      state: nextBase,
      flushedIceCandidates: flushed,
    };
  }

  if (event.type === "ice_candidate") {
    if (!current.hasRemoteDescription) {
      if (nextBase.queuedIceCandidates.length < MAX_QUEUED_ICE_CANDIDATES) {
        nextBase.queuedIceCandidates.push(event.candidate);
      }
      return {
        action: "queue_ice_candidate",
        state: nextBase,
        flushedIceCandidates: [],
      };
    }
    return {
      action: "apply_ice_candidate",
      state: nextBase,
      flushedIceCandidates: [],
    };
  }

  // ice_failed
  if (current.iceRestartCount >= MAX_ICE_RESTART_ATTEMPTS) {
    return {
      action: "disconnect_peer",
      state: nextBase,
      flushedIceCandidates: [],
    };
  }

  const attempt = current.iceRestartCount + 1;
  const retryDelayMs = 1000 * Math.pow(2, attempt - 1);
  nextBase.iceRestartCount = attempt;
  return {
    action: "restart_ice",
    state: nextBase,
    flushedIceCandidates: [],
    retryDelayMs,
  };
}

export interface MeshBitrateInput {
  peerCount: number;
  uplinkKbps: number;
  packetLossPct: number;
  cpuLoadPct: number;
}

export interface MeshAdaptiveBitrateProfile {
  height: 720 | 360 | 180 | 0;
  fps: 30 | 24 | 15 | 0;
  perPeerVideoKbps: number;
  perPeerAudioKbps: number;
  audioOnly: boolean;
  opusFec: boolean;
  opusDtx: boolean;
}

export function computeMeshAdaptiveBitrate(input: MeshBitrateInput): MeshAdaptiveBitrateProfile {
  const peerCount = Math.max(1, Math.min(MAX_WEBRTC_MESH_PEERS, Math.floor(input.peerCount)));
  const remoteLinks = Math.max(1, peerCount - 1);
  const uplinkKbps = Math.max(0, input.uplinkKbps);
  const packetLossPct = Math.max(0, input.packetLossPct);
  const cpuLoadPct = Math.max(0, input.cpuLoadPct);

  const opusFec = packetLossPct >= 3;
  const opusDtx = packetLossPct >= 3;
  const perPeerAudioKbps = Math.max(32, Math.min(64, Math.floor(uplinkKbps / remoteLinks / 4) || 32));
  const rawPerPeerBudget = Math.floor(uplinkKbps / remoteLinks);

  if (packetLossPct >= 8 || rawPerPeerBudget < 120) {
    return {
      height: 0,
      fps: 0,
      perPeerVideoKbps: 0,
      perPeerAudioKbps: 32,
      audioOnly: true,
      opusFec,
      opusDtx,
    };
  }

  let height: 720 | 360 | 180 = 720;
  let fps: 30 | 24 | 15 = 30;
  let targetVideoKbps = 1200;

  if (peerCount >= 8) {
    height = 180;
    fps = 15;
    targetVideoKbps = 250;
  } else if (peerCount >= 4) {
    height = 360;
    fps = 24;
    targetVideoKbps = 550;
  } else if (peerCount === 3) {
    height = 720;
    fps = 24;
    targetVideoKbps = 900;
  }

  if (cpuLoadPct >= 80) {
    height = height === 720 ? 360 : 180;
    fps = 15;
    targetVideoKbps = Math.min(targetVideoKbps, 350);
  }

  const maxVideoByUplink = Math.max(0, rawPerPeerBudget - perPeerAudioKbps);
  const perPeerVideoKbps = Math.min(targetVideoKbps, maxVideoByUplink);

  if (perPeerVideoKbps < 80) {
    return {
      height: 0,
      fps: 0,
      perPeerVideoKbps: 0,
      perPeerAudioKbps: 32,
      audioOnly: true,
      opusFec,
      opusDtx,
    };
  }

  return {
    height,
    fps,
    perPeerVideoKbps,
    perPeerAudioKbps,
    audioOnly: false,
    opusFec,
    opusDtx,
  };
}

export interface MeshStreamPeer {
  id: string;
  speaking: boolean;
  pinned: boolean;
}

export interface MediaStreamBudgetInput {
  totalVideoKbps: number;
  screenSharing: boolean;
  maxVideoTiles?: number;
  peers: readonly MeshStreamPeer[];
}

export interface MediaStreamBudgetAllocation {
  screenShareKbps: number;
  screenShareFps: number;
  cameraTotalKbps: number;
  perVisibleCameraKbps: number;
  visibleVideoPeerIds: string[];
  audioOnlyPeerIds: string[];
}

export function allocateMediaStreamBudget(
  input: MediaStreamBudgetInput,
): MediaStreamBudgetAllocation {
  const totalVideoKbps = Math.max(0, input.totalVideoKbps);
  const maxTiles = Math.max(0, input.maxVideoTiles ?? MAX_WEBRTC_MESH_PEERS);

  if (totalVideoKbps === 0) {
    return {
      screenShareKbps: 0,
      screenShareFps: 0,
      cameraTotalKbps: 0,
      perVisibleCameraKbps: 0,
      visibleVideoPeerIds: [],
      audioOnlyPeerIds: input.peers.map((p) => p.id),
    };
  }

  const screenShareKbps = input.screenSharing ? Math.round(totalVideoKbps * 0.65) : 0;
  const screenShareFps = input.screenSharing ? 15 : 0;
  const cameraTotalKbps = totalVideoKbps - screenShareKbps;

  const rankedPeers = [...input.peers].sort((a, b) => {
    const scoreA = (a.pinned ? 2 : 0) + (a.speaking ? 1 : 0);
    const scoreB = (b.pinned ? 2 : 0) + (b.speaking ? 1 : 0);
    return scoreB - scoreA;
  });

  const visibleVideoPeerIds = rankedPeers.slice(0, maxTiles).map((p) => p.id);
  const audioOnlyPeerIds = rankedPeers.slice(maxTiles).map((p) => p.id);
  const perVisibleCameraKbps =
    visibleVideoPeerIds.length > 0 ? Math.floor(cameraTotalKbps / visibleVideoPeerIds.length) : 0;

  return {
    screenShareKbps,
    screenShareFps,
    cameraTotalKbps,
    perVisibleCameraKbps,
    visibleVideoPeerIds,
    audioOnlyPeerIds,
  };
}

export interface SpatialVoiceEndpoint {
  x: number;
  z: number;
  yawDeg?: number;
  zoneId: string | null;
  zonePrivate?: boolean;
  onStage?: boolean;
  muted?: boolean;
}

export interface SpatialVoiceMixInput {
  listener: SpatialVoiceEndpoint;
  speaker: SpatialVoiceEndpoint;
  radiusMeters: number;
  spatialEnabled?: boolean;
}

export interface SpatialVoiceMixResult {
  gain: number;
  pan: number;
  audible: boolean;
  isolatedByBooth: boolean;
  distanceMeters: number;
}

export function computeSpatialVoiceMix(input: SpatialVoiceMixInput): SpatialVoiceMixResult {
  const dx = input.speaker.x - input.listener.x;
  const dz = input.speaker.z - input.listener.z;
  const rawDistance = Math.hypot(dx, dz);
  const distanceMeters = Math.round(rawDistance * 100) / 100;

  if (input.speaker.muted) {
    return { gain: 0, pan: 0, audible: false, isolatedByBooth: false, distanceMeters };
  }

  if (input.spatialEnabled === false) {
    return { gain: 1, pan: 0, audible: true, isolatedByBooth: false, distanceMeters };
  }

  const listenerPrivate = Boolean(input.listener.zonePrivate && input.listener.zoneId);
  const speakerPrivate = Boolean(input.speaker.zonePrivate && input.speaker.zoneId);

  if (listenerPrivate || speakerPrivate) {
    if (input.listener.zoneId === input.speaker.zoneId) {
      return { gain: 1, pan: 0, audible: true, isolatedByBooth: false, distanceMeters };
    }
    return { gain: 0, pan: 0, audible: false, isolatedByBooth: true, distanceMeters };
  }

  if (input.speaker.onStage) {
    return { gain: 1, pan: 0, audible: true, isolatedByBooth: false, distanceMeters };
  }

  const radius = Math.max(1, input.radiusMeters);
  if (rawDistance >= radius) {
    return { gain: 0, pan: 0, audible: false, isolatedByBooth: false, distanceMeters };
  }

  const gain =
    rawDistance <= 1
      ? 1
      : Math.round(Math.max(0, 1 - (rawDistance - 1) / (radius - 1)) * 1000) / 1000;

  // Compute stereo pan relative to listener yaw (yawDeg=0 faces -Z/+Z, +X is right)
  const yawRad = ((input.listener.yawDeg ?? 0) * Math.PI) / 180;
  const rightX = Math.cos(yawRad);
  const rightZ = Math.sin(yawRad);
  const rawPan = rawDistance > 0.001 ? (dx * rightX + dz * rightZ) / rawDistance : 0;
  const pan = Math.max(-1, Math.min(1, Math.round(rawPan * 1000) / 1000));

  return {
    gain,
    pan,
    audible: gain > 0,
    isolatedByBooth: false,
    distanceMeters,
  };
}
