"use client";

import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Gamepad2,
  HelpCircle,
  MapPin,
  Minimize2,
  Monitor,
  RotateCcw,
  SlidersHorizontal,
  Smile,
  Sparkles,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { findSteelcaseSpace } from "@repo/contracts/steelcase-spaces";
import type { AvatarConfig, SpatialOfficeConfig } from "@repo/contracts/workspace-spatial-3d";
import { Button } from "@/components/ui/button";
import {
  createPreviewBoardProjection,
  type PreviewBoardObject,
} from "@/components/whiteboard/fabric-preview/board-fabric-surface";
import { cn } from "@/lib/utils";
import { renderMonitorCanvas, type LiveMonitorTelemetry } from "@/lib/workspace-messaging/monitor-wall-renderer";
import {
  buildCustomizableAvatar,
  buildProceduralProp,
  buildSteelcaseArchitecture,
  computeMonitorTransforms,
  exportSpatialOfficeGlb,
} from "@/lib/workspace-messaging/spatial-office-builder";
import {
  clampPointInsideRoom,
  computeSpatialCameraPose,
  cycleSpatialCameraMode,
  type SpatialCameraMode,
} from "@/lib/workspace-messaging/spatial-office-camera";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";

export interface SpatialPeerState {
  userId: string;
  displayName: string;
  x: number;
  z: number;
  yaw: number;
  avatar: AvatarConfig;
  speaking?: boolean;
  handRaised?: boolean;
  emote?: string | null;
}

const EMOTE_WHEEL = ["👋", "👏", "🎉", "💡", "☕", "🤔", "❤️", "👍"] as const;
const POSITION_EPSILON = 0.02;
const YAW_EPSILON = 0.02;
const HEARTBEAT_MS = 3_000;
const SEAT_OCCUPANCY_RADIUS = 0.65;

interface PeerAvatarEntry {
  mesh: THREE.Object3D;
  visualKey: string;
  targetX: number;
  targetZ: number;
  targetYaw: number;
}

interface MonitorUpdaterEntry {
  monitor: SpatialOfficeConfig["monitors"][number];
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  boardProjection?: { update: (objs: readonly PreviewBoardObject[]) => void; dispose: () => void };
}

function clampAvatarPosition(x: number, z: number, W: number, D: number): { x: number; z: number } {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeZ = Number.isFinite(z) ? z : 0;
  return {
    x: Math.max(-W / 2 + 0.75, Math.min(W / 2 - 0.75, safeX)),
    z: Math.max(-D / 2 + 0.75, Math.min(D / 2 - 0.75, safeZ)),
  };
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.sharedCached) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => {
        if ("map" in m && m.map instanceof THREE.Texture) m.map.dispose();
        m.dispose();
      });
    } else if (mat) {
      if ("map" in mat && mat.map instanceof THREE.Texture) mat.map.dispose();
      mat.dispose();
    }
  });
}

export const SpatialOfficeView = React.memo(function SpatialOfficeView({
  spaceConfig,
  myAvatar,
  selfUserId,
  selfDisplayName,
  peers,
  boardObjects,
  telemetry,
  yjsClient,
  roomId,
  selfSpeaking = false,
  onSelfPositionChange,
  onOpenSpaceConfigurator,
  onOpenAvatarStudio,
}: {
  spaceConfig: SpatialOfficeConfig;
  myAvatar: AvatarConfig;
  selfUserId: string;
  selfDisplayName: string;
  peers: readonly SpatialPeerState[];
  boardObjects: readonly PreviewBoardObject[];
  telemetry: LiveMonitorTelemetry;
  yjsClient: WorkspaceYjsClient | null;
  roomId: string;
  selfSpeaking?: boolean;
  onSelfPositionChange?: (pos: { x: number; z: number; yaw: number }) => void;
  onOpenSpaceConfigurator: () => void;
  onOpenAvatarStudio: () => void;
}) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const sceneRef = React.useRef<THREE.Scene | null>(null);
  const cameraRef = React.useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = React.useRef<OrbitControls | null>(null);
  const floorMeshRef = React.useRef<THREE.Mesh | null>(null);
  const monitorMeshesRef = React.useRef<THREE.Mesh[]>([]);
  const monitorUpdatersRef = React.useRef<MonitorUpdaterEntry[]>([]);
  const lastMonitorSignatureRef = React.useRef<string>("");
  const avatarsGroupRef = React.useRef<THREE.Group | null>(null);
  const peerAvatarsRef = React.useRef<Map<string, PeerAvatarEntry>>(new Map());
  const selfVisualKeyRef = React.useRef<string>("");
  const aiVisualKeyRef = React.useRef<string>("");
  const focusTransitionRef = React.useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const lastBroadcastRef = React.useRef<{ x: number; z: number; yaw: number; at: number }>({
    x: Number.NaN,
    z: Number.NaN,
    yaw: Number.NaN,
    at: 0,
  });
  const peersRef = React.useRef(peers);
  peersRef.current = peers;
  const yjsClientRef = React.useRef(yjsClient);
  yjsClientRef.current = yjsClient;
  const roomIdRef = React.useRef(roomId);
  roomIdRef.current = roomId;
  const boardObjectsRef = React.useRef(boardObjects);
  boardObjectsRef.current = boardObjects;
  const telemetryRef = React.useRef(telemetry);
  telemetryRef.current = telemetry;

  const [cameraMode, setCameraMode] = React.useState<SpatialCameraMode>("orbit");
  const cameraModeRef = React.useRef<SpatialCameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
  const cameraLookTargetRef = React.useRef(new THREE.Vector3(0, 1.25, 0));
  const [showEmoteWheel, setShowEmoteWheel] = React.useState(false);
  const [activeEmote, setActiveEmote] = React.useState<string | null>(null);
  const [standupActive, setStandupActive] = React.useState(false);
  const [standupSpeakerIdx, setStandupSpeakerIdx] = React.useState(0);
  const [standupSeconds, setStandupSeconds] = React.useState(60);
  const [focusedMonitor, setFocusedMonitor] = React.useState<string | null>(null);
  const [focusedMonitorIdx, setFocusedMonitorIdx] = React.useState<number>(-1);
  const [seated, setSeated] = React.useState(false);
  const [cleanView, setCleanView] = React.useState(false);
  const [showOnboarding, setShowOnboarding] = React.useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem("wsx-3d-onboarding-dismissed") !== "1";
    } catch {
      return true;
    }
  });
  const [showShortcutsHelp, setShowShortcutsHelp] = React.useState(false);
  const [showRoster, setShowRoster] = React.useState(false);
  const [showMiniMap, setShowMiniMap] = React.useState(true);
  const [exportingGlb, setExportingGlb] = React.useState(false);
  const [actionToast, setActionToast] = React.useState<string | null>(null);
  const actionToastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [webglRetryNonce, setWebglRetryNonce] = React.useState(0);
  const seatedRef = React.useRef(seated);
  seatedRef.current = seated;
  const onSelfPositionChangeRef = React.useRef(onSelfPositionChange);
  onSelfPositionChangeRef.current = onSelfPositionChange;
  const seatPointsRef = React.useRef<{ x: number; z: number; ry: number }[]>([]);
  const [failed, setFailed] = React.useState(false);

  const showToast = React.useCallback((msg: string) => {
    setActionToast(msg);
    if (actionToastTimerRef.current) clearTimeout(actionToastTimerRef.current);
    actionToastTimerRef.current = setTimeout(() => setActionToast(null), 2400);
  }, []);

  React.useEffect(() => {
    return () => {
      if (actionToastTimerRef.current) clearTimeout(actionToastTimerRef.current);
    };
  }, []);

  const dismissOnboarding = React.useCallback(() => {
    setShowOnboarding(false);
    try {
      window.sessionStorage.setItem("wsx-3d-onboarding-dismissed", "1");
    } catch {
      // ignore storage errors
    }
  }, []);

  // Player live 3D position, smooth velocity, jump physics & walk target (Camera-relative WASD + Click-to-Walk)
  const playerPosRef = React.useRef({ x: 0, z: 2.2, yaw: Math.PI });
  const playerVelRef = React.useRef({ vx: 0, vz: 0, y: 0, vy: 0 });
  const walkTargetRef = React.useRef<{ x: number; z: number } | null>(null);
  const keysRef = React.useRef<Set<string>>(new Set());
  const [hudPos, setHudPos] = React.useState({ x: 0, z: 2.2, yaw: Math.PI });

  const toggleSeat = React.useCallback(() => {
    setSeated((wasSeated) => {
      if (!wasSeated && seatPointsRef.current.length > 0) {
        const p = playerPosRef.current;
        const activePeers = peersRef.current;
        const isSeatOccupied = (sx: number, sz: number) =>
          activePeers.some(
            (peer) =>
              peer.userId !== selfUserId &&
              Math.hypot(peer.x - sx, peer.z - sz) < SEAT_OCCUPANCY_RADIUS,
          );
        let best: { x: number; z: number; ry: number } | null = null;
        let bestDist = Infinity;
        for (const s of seatPointsRef.current) {
          if (isSeatOccupied(s.x, s.z)) continue;
          const d = Math.hypot(s.x - p.x, s.z - p.z);
          if (d < bestDist) {
            bestDist = d;
            best = s;
          }
        }
        if (!best) {
          for (const s of seatPointsRef.current) {
            const d = Math.hypot(s.x - p.x, s.z - p.z);
            if (d < bestDist) {
              bestDist = d;
              best = s;
            }
          }
        }
        if (!best) return false;
        p.x = best.x;
        p.z = best.z;
        p.yaw = best.ry;
        playerVelRef.current.vx = 0;
        playerVelRef.current.vz = 0;
        walkTargetRef.current = null;
        showToast("已入座最近空位（按 F 或走动起身）");
        return true;
      }
      showToast("已起身恢复自由漫游");
      return false;
    });
  }, [selfUserId, showToast]);

  const triggerJump = React.useCallback(() => {
    setSeated(false);
    if (playerVelRef.current.y <= 0.01) {
      playerVelRef.current.vy = 5.4;
    }
  }, []);

  const tpl = React.useMemo(() => findSteelcaseSpace(spaceConfig.templateId), [spaceConfig.templateId]);

  const applyCameraPose = React.useCallback(
    (mode: SpatialCameraMode) => {
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      const p = playerPosRef.current;
      const vel = playerVelRef.current;
      const pose = computeSpatialCameraPose(mode, tpl.dimensions, {
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        jumpY: vel.y,
        seated: seatedRef.current,
      });

      const selfObj = avatarsGroupRef.current?.getObjectByName("self-avatar");
      if (selfObj) {
        selfObj.visible = pose.selfAvatarVisible;
        const selfNameplate = selfObj.getObjectByName("avatar-nameplate");
        if (selfNameplate) selfNameplate.visible = pose.selfNameplateVisible;
      }

      if (!cam || !ctrl) return;
      ctrl.enabled = pose.orbitControlsEnabled;
      cam.position.set(pose.position.x, pose.position.y, pose.position.z);
      cameraLookTargetRef.current.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
      ctrl.target.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
      if (pose.orbitControlsEnabled) {
        ctrl.update();
      } else {
        cam.lookAt(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
      }
    },
    [tpl.dimensions],
  );

  React.useEffect(() => {
    applyCameraPose(cameraMode);
  }, [cameraMode, applyCameraPose]);

  const resetCamera = React.useCallback(() => {
    setFocusedMonitor(null);
    setFocusedMonitorIdx(-1);
    focusTransitionRef.current = null;
    setCameraMode("orbit");
    applyCameraPose("orbit");
    showToast("已重置全局视角");
  }, [applyCameraPose, showToast]);

  const exitMonitorFocus = React.useCallback(() => {
    setFocusedMonitor(null);
    setFocusedMonitorIdx(-1);
    focusTransitionRef.current = null;
    applyCameraPose(cameraModeRef.current);
  }, [applyCameraPose]);

  const focusMonitorByIndex = React.useCallback(
    (index: number) => {
      const meshes = monitorMeshesRef.current;
      if (meshes.length === 0) return;
      const safeIdx = ((index % meshes.length) + meshes.length) % meshes.length;
      const mesh = meshes[safeIdx]!;
      const ud = mesh.userData as { monitorTitle: string; worldPos: [number, number, number]; ry: number };
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      if (!cam || !ctrl) return;
      setFocusedMonitor(ud.monitorTitle);
      setFocusedMonitorIdx(safeIdx);
      const dist = 3.0;
      const focusPos = clampPointInsideRoom(
        {
          x: ud.worldPos[0] + Math.sin(ud.ry) * dist,
          y: ud.worldPos[1] + 0.15,
          z: ud.worldPos[2] + Math.cos(ud.ry) * dist,
        },
        tpl.dimensions,
      );
      ctrl.enabled = true;
      const reducedMotion =
        typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (reducedMotion) {
        focusTransitionRef.current = null;
        cam.position.set(focusPos.x, focusPos.y, focusPos.z);
        cameraLookTargetRef.current.set(ud.worldPos[0], ud.worldPos[1], ud.worldPos[2]);
        ctrl.target.set(ud.worldPos[0], ud.worldPos[1], ud.worldPos[2]);
        ctrl.update();
      } else {
        focusTransitionRef.current = {
          pos: new THREE.Vector3(focusPos.x, focusPos.y, focusPos.z),
          target: new THREE.Vector3(ud.worldPos[0], ud.worldPos[1], ud.worldPos[2]),
        };
      }
    },
    [tpl.dimensions],
  );

  const cycleFocusedMonitor = React.useCallback(
    (delta: number) => {
      const base = focusedMonitorIdx >= 0 ? focusedMonitorIdx : 0;
      focusMonitorByIndex(base + delta);
    },
    [focusedMonitorIdx, focusMonitorByIndex],
  );

  const walkToPeer = React.useCallback(
    (peer: SpatialPeerState) => {
      const clamped = clampAvatarPosition(peer.x + 0.9, peer.z + 0.6, tpl.dimensions.width, tpl.dimensions.depth);
      walkTargetRef.current = clamped;
      setSeated(false);
      setFocusedMonitor(null);
      setFocusedMonitorIdx(-1);
      setShowRoster(false);
      showToast(`正在前往 ${peer.displayName} 身边…`);
    },
    [tpl.dimensions.width, tpl.dimensions.depth, showToast],
  );

  const sendEmote = React.useCallback(
    (emoji: string) => {
      setActiveEmote(emoji);
      setShowEmoteWheel(false);
      yjsClientRef.current?.sendHuddleSignal(roomIdRef.current, "reaction", { emoji });
      setTimeout(() => setActiveEmote((cur) => (cur === emoji ? null : cur)), 2500);
    },
    [],
  );

  const retryWebgl = React.useCallback(() => {
    setFailed(false);
    setWebglRetryNonce((n) => n + 1);
  }, []);

  // Compute teammates within Steelcase social proximity radius
  const nearbyPeers = React.useMemo(() => {
    return peers.filter(
      (p) =>
        p.userId !== selfUserId &&
        Math.hypot(p.x - hudPos.x, p.z - hudPos.z) <= spaceConfig.socialRadiusMeters,
    );
  }, [peers, selfUserId, hudPos.x, hudPos.z, spaceConfig.socialRadiusMeters]);

  // AI 3D Standup countdown timer
  React.useEffect(() => {
    if (!standupActive) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      setStandupSeconds((s) => {
        if (s <= 1) {
          setStandupSpeakerIdx((idx) => (idx + 1) % Math.max(1, peers.length + 1));
          return 60;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [standupActive, peers.length]);

  // WASD + E emote wheel keyboard listener
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const k = e.key.toLowerCase();
      if (k === "escape" && !(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable)) {
        setShowShortcutsHelp(false);
        setShowRoster(false);
        setShowEmoteWheel(false);
        if (focusedMonitor) exitMonitorFocus();
        return;
      }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || target?.isContentEditable) return;
      if (typeof document !== "undefined" && document.querySelector('[role="dialog"]')) return;
      if (e.key === "?" || (e.shiftKey && k === "/")) {
        e.preventDefault();
        setShowShortcutsHelp((v) => !v);
        return;
      }
      if (k === "h") {
        setCleanView((v) => !v);
        return;
      }
      if (k === "e") {
        setShowEmoteWheel((v) => !v);
        return;
      }
      const digit = Number(e.key);
      if (Number.isInteger(digit) && digit >= 1 && digit <= 8) {
        const em = EMOTE_WHEEL[digit - 1];
        if (em) sendEmote(em);
        return;
      }
      if (k === "v") {
        setFocusedMonitor(null);
        setFocusedMonitorIdx(-1);
        setCameraMode((cur) => {
          const next = cycleSpatialCameraMode(cur);
          showToast(next === "orbit" ? "视角：自由视角" : next === "third_person" ? "视角：第三人称" : "视角：第一人称");
          return next;
        });
        return;
      }
      if (k === "f") {
        toggleSeat();
        return;
      }
      if (k === " " || e.code === "Space") {
        e.preventDefault();
        triggerJump();
        return;
      }
      if (["w", "a", "s", "d", "q", "r", "shift", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        keysRef.current.add(k);
        if (k !== "shift" && k !== "q" && k !== "r") {
          walkTargetRef.current = null;
          setSeated(false);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    const onWindowBlur = () => {
      keysRef.current.clear();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [toggleSeat, triggerJump, focusedMonitor, exitMonitorFocus, sendEmote, showToast]);

  // Build 3D Steelcase Space + Multi-Monitor Wall + Sand3D Props
  React.useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    } catch {
      setFailed(true);
      return;
    }

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const lightingBg =
      spaceConfig.ambientLighting === "night_focus"
        ? 0x101421
        : spaceConfig.ambientLighting === "neon_cyber"
          ? 0x090d1a
          : spaceConfig.ambientLighting === "warm_sunset"
            ? 0x2c2028
            : tpl.palette.bg;
    scene.background = new THREE.Color(lightingBg);

    const initialPose = computeSpatialCameraPose(cameraModeRef.current, tpl.dimensions, {
      x: playerPosRef.current.x,
      z: playerPosRef.current.z,
      yaw: playerPosRef.current.yaw,
      jumpY: playerVelRef.current.y,
      seated: seatedRef.current,
    });
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 90);
    camera.position.set(initialPose.position.x, initialPose.position.y, initialPose.position.z);
    cameraRef.current = camera;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = spaceConfig.ambientLighting === "daylight" ? 1.1 : 1.0;
    renderer.domElement.className = "block h-full w-full touch-none";
    renderer.domElement.setAttribute("aria-label", `${spaceConfig.customName} 3D 办公空间`);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const { width: W, depth: D, height: H } = tpl.dimensions;
    const addBox = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, roughness = 0.72) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness }));
      m.position.set(x, y, z);
      scene.add(m);
      return m;
    };

    // Architectural Shell: Floor, Back Wall, Left Wall, Rug, Center Table
    const floor = addBox(W, 0.2, D, tpl.palette.floor, 0, -0.1, 0, 0.8);
    floorMeshRef.current = floor;
    addBox(W, H, 0.2, tpl.palette.wall, 0, H / 2, -D / 2, 0.85);
    addBox(0.2, H, D, tpl.palette.wall, -W / 2, H / 2, 0, 0.85);
    addBox(W * 0.68, 0.03, D * 0.62, tpl.palette.rug, 0, 0.015, 0.3, 0.92);

    // Subtle floor grid (Sand3D architectural reference)
    const grid = new THREE.GridHelper(Math.max(W, D), Math.round(Math.max(W, D)), tpl.palette.accent, tpl.palette.metal);
    grid.position.y = 0.008;
    const gridMat = grid.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.14;
    scene.add(grid);

    // Central Steelcase Collaboration Table
    const tableW = Math.min(4.2, W * 0.34);
    const tableD = Math.min(2.2, D * 0.24);
    addBox(tableW, 0.14, tableD, tpl.palette.wood, 0, 0.92, 0.35, 0.55);
    for (const lx of [-tableW / 2 + 0.25, tableW / 2 - 0.25]) {
      for (const lz of [0.35 - tableD / 2 + 0.22, 0.35 + tableD / 2 - 0.22]) {
        addBox(0.11, 0.9, 0.11, tpl.palette.metal, lx, 0.45, lz, 0.4);
      }
    }

    // Multi-Monitor Data Visualization Wall (1 to 6 live monitors!)
    monitorMeshesRef.current = [];
    monitorUpdatersRef.current = [];
    lastMonitorSignatureRef.current = "";
    const monTransforms = computeMonitorTransforms(tpl, spaceConfig.monitors);
    const boardProjections: { update: (objs: readonly PreviewBoardObject[]) => void; dispose: () => void }[] = [];
    for (const entry of monTransforms) {
      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(entry.w + 0.16, entry.h + 0.16, 0.1),
        new THREE.MeshStandardMaterial({ color: tpl.palette.metal, roughness: 0.35 }),
      );
      bezel.position.set(...entry.pos);
      bezel.rotation.y = entry.ry;
      scene.add(bezel);

      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 512;
      let boardProjection: { update: (objs: readonly PreviewBoardObject[]) => void; dispose: () => void } | undefined;
      if (entry.monitor.source === "whiteboard") {
        boardProjection = createPreviewBoardProjection(canvas);
        boardProjection.update(boardObjectsRef.current);
        boardProjections.push(boardProjection);
      } else {
        renderMonitorCanvas(canvas, entry.monitor, telemetryRef.current);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      monitorUpdatersRef.current.push({ monitor: entry.monitor, canvas, tex, boardProjection });

      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(entry.w, entry.h),
        new THREE.MeshBasicMaterial({ map: tex }),
      );
      screen.position.set(0, 0, 0.06);
      screen.userData = { monitorSlotId: entry.monitor.slotId, monitorTitle: entry.monitor.title, worldPos: entry.pos, ry: entry.ry };
      bezel.add(screen);
      monitorMeshesRef.current.push(screen);
    }

    // Sand3D & Steelcase Architecture (slat wall, glass partition, ceiling beams, ergonomic chairs)
    const { seatPoints } = buildSteelcaseArchitecture(scene, tpl);
    seatPointsRef.current = seatPoints;

    // Sand3D & Steelcase Furniture Props
    const propsGroup = new THREE.Group();
    const spinOrbs: THREE.Object3D[] = [];
    for (const prop of spaceConfig.props) {
      propsGroup.add(buildProceduralProp(prop));
    }
    propsGroup.traverse((obj) => {
      if (obj.userData.spin) spinOrbs.push(obj);
    });
    scene.add(propsGroup);

    // Studio PBR Lighting (Sand3D 3-point light rig)
    const hemiSky = spaceConfig.ambientLighting === "warm_sunset" ? 0xffd6a5 : spaceConfig.ambientLighting === "neon_cyber" ? 0x38bdf8 : 0xfff8eb;
    const hemiGround = spaceConfig.ambientLighting === "night_focus" ? 0x1e293b : 0x8da099;
    scene.add(new THREE.HemisphereLight(hemiSky, hemiGround, spaceConfig.ambientLighting === "daylight" ? 2.4 : 1.7));
    const keyLight = new THREE.DirectionalLight(spaceConfig.ambientLighting === "warm_sunset" ? 0xffa96b : 0xfff4e7, 2.8);
    keyLight.position.set(5, 9, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.4);
    rimLight.position.set(-5, 5, -5);
    scene.add(rimLight);

    const peerAvatars = peerAvatarsRef.current;
    // Dynamic Avatars Layer
    const avatarsGroup = new THREE.Group();
    scene.add(avatarsGroup);
    avatarsGroupRef.current = avatarsGroup;

    const controls = new OrbitControls(camera, renderer.domElement);
    controlsRef.current = controls;
    const cancelFocusTransition = () => {
      focusTransitionRef.current = null;
    };
    controls.addEventListener("start", cancelFocusTransition);
    controls.target.set(initialPose.lookAt.x, initialPose.lookAt.y, initialPose.lookAt.z);
    cameraLookTargetRef.current.set(initialPose.lookAt.x, initialPose.lookAt.y, initialPose.lookAt.z);
    controls.minDistance = 1.5;
    controls.maxDistance = Math.max(W, D) * 2.2;
    controls.maxPolarAngle = Math.PI / 2.03;
    controls.enableDamping = true;
    controls.enabled = initialPose.orbitControlsEnabled;
    if (initialPose.orbitControlsEnabled) {
      controls.update();
    } else {
      camera.lookAt(initialPose.lookAt.x, initialPose.lookAt.y, initialPose.lookAt.z);
    }

    // Raycaster: Click floor to walk, click monitor to focus!
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    // Animated glowing floor waypoint ring for click-to-walk destination feedback
    const waypointRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.36, 32),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    waypointRing.rotation.x = -Math.PI / 2;
    waypointRing.position.y = 0.03;
    waypointRing.visible = false;
    scene.add(waypointRing);

    const clampAndAvoidTable = (x: number, z: number) => {
      const clamped = clampAvatarPosition(x, z, W, D);
      let nx = clamped.x;
      let nz = clamped.z;
      const tableHalfX = Math.min(W * 0.22, 1.55) + 0.35;
      const tableHalfZ = Math.min(D * 0.14, 0.85) + 0.35;
      if (Math.abs(nx) < tableHalfX && Math.abs(nz) < tableHalfZ) {
        const pushX = tableHalfX - Math.abs(nx);
        const pushZ = tableHalfZ - Math.abs(nz);
        if (pushX < pushZ) {
          nx = nx >= 0 ? tableHalfX : -tableHalfX;
        } else {
          nz = nz >= 0 ? tableHalfZ : -tableHalfZ;
        }
      }
      return { x: nx, z: nz };
    };

    let pointerDownPos: { x: number; y: number } | null = null;
    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button === 0) pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (!pointerDownPos || ev.button !== 0) return;
      const moveDist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (moveDist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      if (floorMeshRef.current) {
        const floorHits = raycaster.intersectObject(floorMeshRef.current, false);
        if (floorHits[0]) {
          const pt = floorHits[0].point;
          walkTargetRef.current = clampAndAvoidTable(pt.x, pt.z);
          setSeated(false);
          setFocusedMonitor(null);
        }
      }
    };

    const onPointerClick = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const monHits = raycaster.intersectObjects(monitorMeshesRef.current, false);
      if (monHits[0]) {
        const hitIdx = monitorMeshesRef.current.indexOf(monHits[0].object as THREE.Mesh);
        if (hitIdx >= 0) setFocusedMonitorIdx(hitIdx);
        const ud = monHits[0].object.userData as { monitorTitle: string; worldPos: [number, number, number]; ry: number };
        setFocusedMonitor(ud.monitorTitle);
        const dist = 3.0;
        const focusPos = clampPointInsideRoom(
          {
            x: ud.worldPos[0] + Math.sin(ud.ry) * dist,
            y: ud.worldPos[1] + 0.15,
            z: ud.worldPos[2] + Math.cos(ud.ry) * dist,
          },
          tpl.dimensions,
        );
        controls.enabled = true;
        const reducedMotion =
          typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (reducedMotion) {
          focusTransitionRef.current = null;
          camera.position.set(focusPos.x, focusPos.y, focusPos.z);
          cameraLookTargetRef.current.set(ud.worldPos[0], ud.worldPos[1], ud.worldPos[2]);
          controls.target.set(ud.worldPos[0], ud.worldPos[1], ud.worldPos[2]);
          controls.update();
        } else {
          focusTransitionRef.current = {
            pos: new THREE.Vector3(focusPos.x, focusPos.y, focusPos.z),
            target: new THREE.Vector3(ud.worldPos[0], ud.worldPos[1], ud.worldPos[2]),
          };
        }
        return;
      }

      if (floorMeshRef.current) {
        const floorHits = raycaster.intersectObject(floorMeshRef.current, false);
        if (floorHits[0]) {
          const pt = floorHits[0].point;
          walkTargetRef.current = clampAndAvoidTable(pt.x, pt.z);
          setSeated(false);
          setFocusedMonitor(null);
        }
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("dblclick", onPointerClick);

    const resize = () => {
      const cw = Math.max(container.clientWidth, 1);
      const ch = Math.max(container.clientHeight, 1);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch, false);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let raf = 0;
    let lastTime = performance.now();
    let lastSyncAt = 0;
    const tmpDir = new THREE.Vector3();
    const tmpCamTarget = new THREE.Vector3();
    const tmpLookTarget = new THREE.Vector3();

    const animate = (now: number) => {
      raf = requestAnimationFrame(animate);
      if (typeof document !== "undefined" && document.hidden) {
        lastTime = now;
        return;
      }
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const reducedMotion =
        typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

      // Spin cached AI pedestal orbs without per-frame scene graph traversal
      if (!reducedMotion) {
        for (const orb of spinOrbs) {
          orb.rotation.y += dt * 1.4;
        }
      }

      // Camera-relative WASD + Shift-to-Sprint + smooth inertia + shortest-angle yaw + Space jump
      const p = playerPosRef.current;
      const vel = playerVelRef.current;
      const mode = cameraModeRef.current;

      if (keysRef.current.has("q")) p.yaw += dt * 2.4;
      if (keysRef.current.has("r")) p.yaw -= dt * 2.4;

      let inputFwd = 0;
      let inputRight = 0;
      const sprinting = keysRef.current.has("shift");
      const maxSpeed = sprinting ? 6.4 : 3.8;
      if (keysRef.current.has("w") || keysRef.current.has("arrowup")) inputFwd += 1;
      if (keysRef.current.has("s") || keysRef.current.has("arrowdown")) inputFwd -= 1;
      if (keysRef.current.has("d") || keysRef.current.has("arrowright")) inputRight += 1;
      if (keysRef.current.has("a") || keysRef.current.has("arrowleft")) inputRight -= 1;

      let targetVx = 0;
      let targetVz = 0;
      let desiredYaw: number | null = null;

      if (inputFwd !== 0 || inputRight !== 0) {
        let fwdX = 0;
        let fwdZ = -1;
        if (mode === "first_person") {
          fwdX = Math.sin(p.yaw);
          fwdZ = Math.cos(p.yaw);
        } else {
          camera.getWorldDirection(tmpDir);
          const flatLen = Math.hypot(tmpDir.x, tmpDir.z);
          if (flatLen > 0.001) {
            fwdX = tmpDir.x / flatLen;
            fwdZ = tmpDir.z / flatLen;
          }
        }
        const rightX = -fwdZ;
        const rightZ = fwdX;
        const moveX = fwdX * inputFwd + rightX * inputRight;
        const moveZ = fwdZ * inputFwd + rightZ * inputRight;
        const len = Math.hypot(moveX, moveZ) || 1;
        targetVx = (moveX / len) * maxSpeed;
        targetVz = (moveZ / len) * maxSpeed;
        if (mode !== "first_person") {
          desiredYaw = Math.atan2(targetVx, targetVz);
        }
      } else if (walkTargetRef.current) {
        const tx = walkTargetRef.current.x - p.x;
        const tz = walkTargetRef.current.z - p.z;
        const dist = Math.hypot(tx, tz);
        if (dist < 0.14) {
          walkTargetRef.current = null;
        } else {
          const approachSpeed = Math.min(maxSpeed, Math.max(1.2, dist * 3.2));
          targetVx = (tx / dist) * approachSpeed;
          targetVz = (tz / dist) * approachSpeed;
          desiredYaw = Math.atan2(tx, tz);
        }
      }

      const accel = (targetVx !== 0 || targetVz !== 0) ? 14 : 11;
      const blend = Math.min(1, dt * accel);
      vel.vx += (targetVx - vel.vx) * blend;
      vel.vz += (targetVz - vel.vz) * blend;
      const speedMag = Math.hypot(vel.vx, vel.vz);
      const isMoving = speedMag > 0.08;

      if (isMoving) {
        const next = clampAndAvoidTable(p.x + vel.vx * dt, p.z + vel.vz * dt);
        p.x = next.x;
        p.z = next.z;
      }

      if (desiredYaw !== null) {
        const diff = Math.atan2(Math.sin(desiredYaw - p.yaw), Math.cos(desiredYaw - p.yaw));
        p.yaw += diff * Math.min(1, dt * 13);
      }

      // Jump gravity
      if (vel.y > 0 || vel.vy !== 0) {
        vel.y += vel.vy * dt;
        vel.vy -= 18 * dt;
        if (vel.y <= 0) {
          vel.y = 0;
          vel.vy = 0;
        }
      }

      // Waypoint ring pulse
      if (walkTargetRef.current) {
        waypointRing.visible = true;
        waypointRing.position.set(walkTargetRef.current.x, 0.03, walkTargetRef.current.z);
        const ringPulse = 0.85 + Math.sin(now * 0.008) * 0.2;
        waypointRing.scale.set(ringPulse, ringPulse, 1);
      } else {
        waypointRing.visible = false;
      }

      const selfObj = avatarsGroup.getObjectByName("self-avatar");
      const tSec = now / 1000;
      const isSeated = seatedRef.current;
      if (selfObj) {
        const showSelf = mode !== "first_person";
        selfObj.visible = showSelf;
        const selfNameplate = selfObj.getObjectByName("avatar-nameplate");
        if (selfNameplate) selfNameplate.visible = showSelf;
        const bob = isMoving && vel.y === 0 ? Math.abs(Math.sin(tSec * (sprinting ? 14 : 9))) * 0.05 : 0;
        selfObj.position.set(p.x, (isSeated ? -0.18 : 0) + vel.y + bob, p.z);
        selfObj.rotation.y = p.yaw;
        const swing = isMoving ? Math.sin(tSec * (sprinting ? 14 : 9)) * Math.min(0.55, speedMag * 0.12) : 0;
        const leftLeg = selfObj.getObjectByName("leftLeg");
        const rightLeg = selfObj.getObjectByName("rightLeg");
        const leftArm = selfObj.getObjectByName("leftArm");
        const rightArm = selfObj.getObjectByName("rightArm");
        if (leftLeg) leftLeg.rotation.x = isSeated ? -1.1 : swing;
        if (rightLeg) rightLeg.rotation.x = isSeated ? -1.1 : -swing;
        if (leftArm) leftArm.rotation.x = -swing * 0.7;
        if (rightArm) rightArm.rotation.x = swing * 0.7;
      }

      // Animate 3D expanding voice ripples on speaking avatars
      avatarsGroup.traverse((obj) => {
        if (obj.name === "voiceRipple") {
          const mat = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
          if (mat.opacity > 0.01) {
            const pulse = 1 + ((tSec * 1.8) % 0.75);
            obj.scale.set(pulse, pulse, 1);
          }
        }
      });

      if (mode === "third_person") {
        controls.enabled = false;
        const pose = computeSpatialCameraPose("third_person", tpl.dimensions, {
          x: p.x,
          z: p.z,
          yaw: p.yaw,
          jumpY: vel.y,
          seated: isSeated,
        });
        tmpCamTarget.set(pose.position.x, pose.position.y, pose.position.z);
        tmpLookTarget.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
        camera.position.lerp(tmpCamTarget, Math.min(1, dt * 8));
        const clampedPos = clampPointInsideRoom(camera.position, tpl.dimensions);
        camera.position.set(clampedPos.x, clampedPos.y, clampedPos.z);
        cameraLookTargetRef.current.lerp(tmpLookTarget, Math.min(1, dt * 10));
        controls.target.copy(cameraLookTargetRef.current);
        camera.lookAt(cameraLookTargetRef.current);
      } else if (mode === "first_person") {
        controls.enabled = false;
        const pose = computeSpatialCameraPose("first_person", tpl.dimensions, {
          x: p.x,
          z: p.z,
          yaw: p.yaw,
          jumpY: vel.y,
          seated: isSeated,
        });
        camera.position.set(pose.position.x, pose.position.y, pose.position.z);
        cameraLookTargetRef.current.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
        controls.target.copy(cameraLookTargetRef.current);
        camera.lookAt(cameraLookTargetRef.current);
      }

      // Smoothly interpolate remote peer avatars toward their latest network target pose
      const peerBlend = reducedMotion ? 1 : Math.min(1, dt * 10);
      for (const entry of peerAvatarsRef.current.values()) {
        const dx = entry.targetX - entry.mesh.position.x;
        const dz = entry.targetZ - entry.mesh.position.z;
        if (Math.hypot(dx, dz) > 6) {
          entry.mesh.position.x = entry.targetX;
          entry.mesh.position.z = entry.targetZ;
        } else {
          entry.mesh.position.x += dx * peerBlend;
          entry.mesh.position.z += dz * peerBlend;
        }
        const yawDiff = Math.atan2(
          Math.sin(entry.targetYaw - entry.mesh.rotation.y),
          Math.cos(entry.targetYaw - entry.mesh.rotation.y),
        );
        entry.mesh.rotation.y += yawDiff * peerBlend;
      }

      // Smooth damped camera focus transition for clicked monitors
      const focusTr = focusTransitionRef.current;
      if (focusTr && mode === "orbit") {
        camera.position.lerp(focusTr.pos, Math.min(1, dt * 9));
        controls.target.lerp(focusTr.target, Math.min(1, dt * 9));
        cameraLookTargetRef.current.copy(controls.target);
        if (
          camera.position.distanceTo(focusTr.pos) < 0.03 &&
          controls.target.distanceTo(focusTr.target) < 0.03
        ) {
          camera.position.copy(focusTr.pos);
          controls.target.copy(focusTr.target);
          cameraLookTargetRef.current.copy(focusTr.target);
          focusTransitionRef.current = null;
        }
      }

      if (now - lastSyncAt > 180) {
        lastSyncAt = now;
        setHudPos((prev) =>
          Math.abs(prev.x - p.x) > 0.05 || Math.abs(prev.z - p.z) > 0.05 || Math.abs(prev.yaw - p.yaw) > 0.08
            ? { x: p.x, z: p.z, yaw: p.yaw }
            : prev,
        );
        const lb = lastBroadcastRef.current;
        const movedEnough =
          !Number.isFinite(lb.x) ||
          Math.hypot(p.x - lb.x, p.z - lb.z) > POSITION_EPSILON ||
          Math.abs(Math.atan2(Math.sin(p.yaw - lb.yaw), Math.cos(p.yaw - lb.yaw))) > YAW_EPSILON;
        const heartbeatDue = now - lb.at >= HEARTBEAT_MS;
        if (movedEnough || heartbeatDue) {
          lastBroadcastRef.current = { x: p.x, z: p.z, yaw: p.yaw, at: now };
          onSelfPositionChangeRef.current?.({ x: p.x, z: p.z, yaw: p.yaw });
          yjsClientRef.current?.sendHuddleSignal(roomIdRef.current, "seat", { x: p.x, z: p.z, yaw: p.yaw });
        }
      }

      if (controls.enabled) {
        controls.update();
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(animate);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    const onContextRestored = () => {
      setFailed(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      cancelAnimationFrame(raf);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("dblclick", onPointerClick);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      for (const proj of boardProjections) proj.dispose();
      monitorUpdatersRef.current = [];
      peerAvatars.clear();
      selfVisualKeyRef.current = "";
      aiVisualKeyRef.current = "";
      focusTransitionRef.current = null;
      ro.disconnect();
      controls.removeEventListener("start", cancelFocusTransition);
      controls.dispose();
      disposeTree(scene);
      renderer.dispose();
      sceneRef.current = null;
      avatarsGroupRef.current = null;
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [tpl, spaceConfig, webglRetryNonce]);

  // Update monitor wall & whiteboard CanvasTextures in-place without rebuilding WebGLRenderer
  React.useEffect(() => {
    const updaters = monitorUpdatersRef.current;
    if (updaters.length === 0) return;
    const sig = `${boardObjects.length}:${boardObjects.map((o) => `${o.id}@${Math.round(o.x)},${Math.round(o.y)}`).join("|")}::${JSON.stringify(telemetry)}`;
    if (sig === lastMonitorSignatureRef.current) return;
    lastMonitorSignatureRef.current = sig;
    for (const entry of updaters) {
      if (entry.boardProjection) {
        entry.boardProjection.update(boardObjects);
      } else {
        renderMonitorCanvas(entry.canvas, entry.monitor, telemetry);
      }
      entry.tex.needsUpdate = true;
    }
  }, [boardObjects, telemetry]);

  // Incrementally sync dynamic 3D avatars (self + persistent peer mesh registry + AI Spatial Host)
  React.useEffect(() => {
    const group = avatarsGroupRef.current;
    if (!group) return;

    const selfKey = JSON.stringify([myAvatar, selfDisplayName, selfSpeaking, nearbyPeers.length > 0]);
    if (selfVisualKeyRef.current !== selfKey || !group.getObjectByName("self-avatar")) {
      const oldSelf = group.getObjectByName("self-avatar");
      if (oldSelf) {
        group.remove(oldSelf);
        disposeTree(oldSelf);
      }
      const selfAvatarMesh = buildCustomizableAvatar(myAvatar, {
        name: `${selfDisplayName} (我)`,
        speaking: selfSpeaking,
        inProximity: nearbyPeers.length > 0,
      });
      selfAvatarMesh.name = "self-avatar";
      const showSelf = cameraModeRef.current !== "first_person";
      selfAvatarMesh.visible = showSelf;
      const selfNameplate = selfAvatarMesh.getObjectByName("avatar-nameplate");
      if (selfNameplate) selfNameplate.visible = showSelf;
      selfAvatarMesh.position.set(playerPosRef.current.x, 0, playerPosRef.current.z);
      selfAvatarMesh.rotation.y = playerPosRef.current.yaw;
      group.add(selfAvatarMesh);
      selfVisualKeyRef.current = selfKey;
    }

    const activeIds = new Set<string>();
    for (const peer of peers) {
      if (peer.userId === selfUserId) continue;
      activeIds.add(peer.userId);
      const safeX = Number.isFinite(peer.x) ? peer.x : 0;
      const safeZ = Number.isFinite(peer.z) ? peer.z : 0;
      const safeYaw = Number.isFinite(peer.yaw) ? peer.yaw : 0;
      const inProx = Math.hypot(safeX - playerPosRef.current.x, safeZ - playerPosRef.current.z) <= spaceConfig.socialRadiusMeters;
      const visualKey = JSON.stringify([peer.avatar, peer.displayName, Boolean(peer.speaking), Boolean(peer.handRaised), inProx]);
      const existing = peerAvatarsRef.current.get(peer.userId);
      if (existing && existing.visualKey === visualKey) {
        existing.targetX = safeX;
        existing.targetZ = safeZ;
        existing.targetYaw = safeYaw;
      } else {
        if (existing) {
          group.remove(existing.mesh);
          disposeTree(existing.mesh);
        }
        const peerMesh = buildCustomizableAvatar(peer.avatar, {
          name: peer.displayName,
          speaking: peer.speaking,
          handRaised: peer.handRaised,
          inProximity: inProx,
        });
        peerMesh.position.set(existing ? existing.mesh.position.x : safeX, 0, existing ? existing.mesh.position.z : safeZ);
        peerMesh.rotation.y = existing ? existing.mesh.rotation.y : safeYaw;
        group.add(peerMesh);
        peerAvatarsRef.current.set(peer.userId, {
          mesh: peerMesh,
          visualKey,
          targetX: safeX,
          targetZ: safeZ,
          targetYaw: safeYaw,
        });
      }
    }

    // Dispose meshes only for peers that actually left
    for (const [uid, entry] of peerAvatarsRef.current.entries()) {
      if (!activeIds.has(uid)) {
        group.remove(entry.mesh);
        disposeTree(entry.mesh);
        peerAvatarsRef.current.delete(uid);
      }
    }

    const aiKey = spaceConfig.aiHostEnabled ? `on:${standupActive}:${tpl.dimensions.width}:${tpl.dimensions.depth}` : "off";
    if (aiVisualKeyRef.current !== aiKey) {
      const oldAi = group.getObjectByName("ai-spatial-host");
      if (oldAi) {
        group.remove(oldAi);
        disposeTree(oldAi);
      }
      if (spaceConfig.aiHostEnabled) {
        const aiMesh = buildCustomizableAvatar(myAvatar, {
          name: "✨ AI 空间向导",
          speaking: standupActive,
          isAi: true,
        });
        aiMesh.name = "ai-spatial-host";
        aiMesh.position.set(tpl.dimensions.width * 0.28, 0, -tpl.dimensions.depth * 0.12);
        aiMesh.rotation.y = -0.5;
        group.add(aiMesh);
      }
      aiVisualKeyRef.current = aiKey;
    }
  }, [myAvatar, selfDisplayName, selfUserId, selfSpeaking, peers, nearbyPeers.length, spaceConfig.aiHostEnabled, spaceConfig.socialRadiusMeters, standupActive, tpl.dimensions]);

  if (failed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-medium text-card-foreground">当前浏览器环境暂不支持或暂停了 WebGL 3D 渲染</p>
        <p className="text-xs text-muted-foreground">你可以点击下方重试恢复 3D 场景，或继续管理空间配置。</p>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" onClick={retryWebgl} className="gap-1.5">
            <RotateCcw className="h-3.5 w-3.5" />重试 3D 渲染
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onOpenSpaceConfigurator}>
            查看空间配置
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-background" data-testid="steelcase-spatial-office-view">
      <div ref={hostRef} className="h-full w-full" />

      {cleanView ? (
        <div className="absolute right-3 top-3 z-20">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            data-testid="spatial-clean-view-btn"
            aria-label="退出纯净模式并恢复界面"
            onClick={() => setCleanView(false)}
            className="animate-wsx-card-enter motion-reduce:animate-none h-7 gap-1.5 rounded-full border border-border/80 bg-background/90 px-3 text-xs shadow-sm backdrop-blur"
          >
            <Eye className="h-3.5 w-3.5" />恢复界面 (H)
          </Button>
        </div>
      ) : (
        <>
          {/* Unified Responsive Top HUD + Zero-Overlap Banner Stack */}
          <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Top-left Space Identity + Camera Modes */}
              <div
                data-testid="spatial-top-left-bar"
                className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-background/90 px-2 py-1 shadow-sm backdrop-blur"
              >
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">{tpl.code}</span>
                <span className="max-w-36 truncate text-xs font-semibold text-card-foreground">{spaceConfig.customName}</span>
                <span className="hidden text-[11px] text-muted-foreground xl:inline">({tpl.size} · {spaceConfig.monitors.filter((m) => m.enabled).length} 屏)</span>
                <div className="mx-0.5 h-4 w-px bg-border" />
                <Button type="button" size="sm" variant={cameraMode === "orbit" ? "secondary" : "ghost"} className="h-6 gap-1 px-1.5 text-[11px]" onClick={() => setCameraMode("orbit")}>
                  <Camera className="h-3 w-3" />自由
                </Button>
                <Button type="button" size="sm" variant={cameraMode === "third_person" ? "secondary" : "ghost"} className="h-6 gap-1 px-1.5 text-[11px]" onClick={() => setCameraMode("third_person")}>
                  <Gamepad2 className="h-3 w-3" />第三人称
                </Button>
                <Button type="button" size="sm" variant={cameraMode === "first_person" ? "secondary" : "ghost"} className="h-6 gap-1 px-1.5 text-[11px]" onClick={() => setCameraMode("first_person")}>
                  <Eye className="h-3 w-3" />第一人称
                </Button>
              </div>

              {/* Top-right Studio Actions */}
              <div
                data-testid="spatial-top-right-bar"
                className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-background/90 p-1 shadow-sm backdrop-blur"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={showRoster ? "secondary" : "outline"}
                  className="h-7 gap-1 px-2 text-xs"
                  data-testid="spatial-roster-btn"
                  aria-label="查看在线成员名册"
                  onClick={() => setShowRoster((v) => !v)}
                >
                  <Users className="h-3.5 w-3.5 text-success" />{peers.length + 1} 人
                </Button>
                <Button type="button" size="sm" variant={standupActive ? "primary" : "outline"} className="h-7 gap-1 px-2 text-xs" onClick={() => setStandupActive((v) => !v)}>
                  <Sparkles className="h-3.5 w-3.5" />{standupActive ? `站会 ${standupSeconds}s` : "AI 站会"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => {
                    setShowRoster(false);
                    setShowShortcutsHelp(false);
                    setShowEmoteWheel(false);
                    onOpenAvatarStudio();
                  }}
                  data-testid="open-avatar-studio-btn"
                >
                  <UserCheck className="h-3.5 w-3.5" />Avatar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => {
                    setShowRoster(false);
                    setShowShortcutsHelp(false);
                    setShowEmoteWheel(false);
                    dismissOnboarding();
                    onOpenSpaceConfigurator();
                  }}
                  data-testid="open-space-config-btn"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />空间配置
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  disabled={exportingGlb}
                  title="导出 Sand3D GLB 模型"
                  aria-label="导出 Sand3D GLB 模型"
                  onClick={() => {
                    if (!sceneRef.current || exportingGlb) return;
                    setExportingGlb(true);
                    showToast("正在导出 3D 空间 GLB 模型…");
                    void exportSpatialOfficeGlb(sceneRef.current, `${tpl.templateId}.glb`)
                      .then(() => showToast(`已导出 GLB：${tpl.templateId}.glb`))
                      .catch(() => showToast("导出 GLB 失败，请稍后重试"))
                      .finally(() => setExportingGlb(false));
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  data-testid="spatial-clean-view-btn"
                  title="纯净影院模式 (H)"
                  aria-label="纯净影院模式"
                  onClick={() => setCleanView(true)}
                >
                  <EyeOff className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant={showShortcutsHelp ? "secondary" : "ghost"}
                  className="h-7 w-7"
                  data-testid="spatial-help-btn"
                  title="操作与快捷键指南 (?)"
                  aria-label="操作与快捷键指南"
                  onClick={() => setShowShortcutsHelp((v) => !v)}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Unified Stacked Top Banners (Zero-Overlap Guarantee) */}
            <div
              data-testid="spatial-top-banner-stack"
              className="flex w-full flex-col items-center gap-1.5"
            >
            {nearbyPeers.length > 0 && (
              <div
                role="status"
                className="pointer-events-auto animate-wsx-card-enter motion-reduce:animate-none rounded-full border border-success/40 bg-background/90 px-3.5 py-1 text-xs font-medium text-success shadow-md backdrop-blur"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  近场社交圈（{spaceConfig.socialRadiusMeters}m）：正与 {nearbyPeers.map((p) => p.displayName).join("、")} 面对面交流
                </span>
              </div>
            )}

            {focusedMonitor && (
              <div
                role="status"
                className="pointer-events-auto animate-wsx-card-enter motion-reduce:animate-none flex items-center gap-1.5 rounded-full border border-primary/40 bg-background/95 px-2.5 py-1 text-xs text-card-foreground shadow-md backdrop-blur"
              >
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-5 w-5 rounded-full"
                  aria-label="切换上一屏"
                  title="上一屏"
                  onClick={() => cycleFocusedMonitor(-1)}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Monitor className="h-3.5 w-3.5 text-primary" />
                <span className="max-w-44 truncate font-medium">{focusedMonitor}</span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-5 w-5 rounded-full"
                  aria-label="切换下一屏"
                  title="下一屏"
                  onClick={() => cycleFocusedMonitor(1)}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
                <span className="mx-0.5 h-3.5 w-px bg-border" aria-hidden />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-5 rounded-full px-2 text-[11px]"
                  onClick={exitMonitorFocus}
                >
                  退出聚焦 (ESC)
                </Button>
              </div>
            )}

            {actionToast && (
              <div
                role="status"
                className="animate-wsx-card-enter motion-reduce:animate-none rounded-full border border-border bg-popover/95 px-3 py-1 text-xs text-card-foreground shadow-sm backdrop-blur"
              >
                {actionToast}
              </div>
            )}
          </div>
          </div>

          {/* First-Run Onboarding Guide Card */}
          {showOnboarding && (
            <div
              data-testid="spatial-onboarding-card"
              className="animate-wsx-card-enter motion-reduce:animate-none absolute left-3 top-16 z-20 w-64 rounded-xl border border-primary/30 bg-popover/95 p-3 text-xs shadow-lg backdrop-blur"
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-card-foreground">快速上手 3D 协作空间</span>
                <button
                  type="button"
                  aria-label="关闭新手引导"
                  onClick={dismissOnboarding}
                  className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <ul className="space-y-1 text-[11px] text-muted-foreground">
                <li>· 单击地面或按 <kbd className="rounded bg-muted px-1 font-mono text-[10px]">WASD</kbd> 自由走动</li>
                <li>· 双击任意数据屏放大阅读，<kbd className="rounded bg-muted px-1 font-mono text-[10px]">Esc</kbd> 退出</li>
                <li>· 按 <kbd className="rounded bg-muted px-1 font-mono text-[10px]">F</kbd> 入座、<kbd className="rounded bg-muted px-1 font-mono text-[10px]">1–8</kbd> 快捷表情、<kbd className="rounded bg-muted px-1 font-mono text-[10px]">?</kbd> 看全键位</li>
              </ul>
              <Button type="button" size="sm" variant="secondary" className="mt-2 h-6 w-full text-[11px]" onClick={dismissOnboarding}>
                我知道了
              </Button>
            </div>
          )}

          {/* Collapsible Online Peer Roster Drawer (Walk-to-Peer) */}
          {showRoster && (
            <div
              data-testid="spatial-roster-panel"
              className="animate-wsx-card-enter motion-reduce:animate-none absolute right-3 top-16 z-20 w-64 rounded-xl border border-border bg-popover/95 p-3 text-xs shadow-lg backdrop-blur"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-card-foreground">在线成员 ({peers.length + 1})</span>
                <button
                  type="button"
                  aria-label="关闭在线成员名册"
                  onClick={() => setShowRoster(false)}
                  className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="max-h-56 space-y-1.5 overflow-y-auto">
                <div className="flex items-center justify-between rounded-lg bg-muted/60 px-2 py-1.5">
                  <span className="truncate font-medium text-card-foreground">{selfDisplayName} (我)</span>
                  <span className="text-[10px] text-primary">{seated ? "已入座" : "漫游中"}</span>
                </div>
                {peers.filter((p) => p.userId !== selfUserId).length === 0 ? (
                  <p className="py-2 text-center text-[11px] text-muted-foreground">暂无其他同事在线，可邀请团队加入同房间</p>
                ) : (
                  peers
                    .filter((p) => p.userId !== selfUserId)
                    .map((peer) => {
                      const dist = Math.hypot(peer.x - hudPos.x, peer.z - hudPos.z);
                      return (
                        <div key={peer.userId} className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-2 py-1.5">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-card-foreground">
                              {peer.displayName}{peer.speaking ? " 🎙️" : ""}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {dist <= spaceConfig.socialRadiusMeters ? "近场社交圈内" : `距离 ${dist.toFixed(1)}m`}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                            onClick={() => walkToPeer(peer)}
                          >
                            <MapPin className="h-3 w-3" />走到身边
                          </Button>
                        </div>
                      );
                    })
                )}
              </div>
            </div>
          )}

          {/* Keyboard Shortcuts Help Overlay */}
          {showShortcutsHelp && (
            <div
              data-testid="spatial-shortcuts-help"
              role="dialog"
              aria-label="3D 空间快捷键指南"
              className="animate-wsx-card-enter motion-reduce:animate-none absolute left-1/2 top-1/2 z-30 w-80 max-w-[92%] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-popover p-4 text-xs shadow-xl"
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-card-foreground">3D 空间操作与快捷键</span>
                <button
                  type="button"
                  aria-label="关闭快捷键指南"
                  onClick={() => setShowShortcutsHelp(false)}
                  className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">WASD</kbd> / 方向键：移动</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">Shift</kbd>：疾跑加速</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">Space</kbd>：跳跃</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">F</kbd>：自动入座 / 起身</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">V</kbd>：切换 3 种视角</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">Q / R</kbd>：左右转向</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">E</kbd> / <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">1–8</kbd>：发送表情</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">H</kbd>：纯净影院模式</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">?</kbd>：打开本指南</div>
                <div><kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">Esc</kbd>：退出聚焦 / 浮层</div>
              </div>
              <p className="mt-3 border-t border-border pt-2 text-[11px] text-muted-foreground">
                鼠标操作：单击地面走动 · 双击数据屏放大阅读 · 拖拽旋转视角 · 滚轮缩放
              </p>
            </div>
          )}
        </>
      )}

      {/* Active Floating Emote Feedback */}
      {activeEmote && (
        <div className="pointer-events-none absolute left-1/2 top-1/3 -translate-x-1/2 animate-bounce text-5xl drop-shadow-md">
          {activeEmote}
        </div>
      )}

      {/* Unified Bottom Row: Radar (left) + Controls (center) — Zero Overlap */}
      {!cleanView && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex items-end justify-between gap-2">
          <div
            data-testid="spatial-bottom-radar"
            className="pointer-events-auto shrink-0 rounded-xl border border-border/80 bg-background/85 p-2 shadow-sm backdrop-blur"
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-muted-foreground">
              <span>战术雷达</span>
              <button
                type="button"
                aria-label={showMiniMap ? "收起战术雷达" : "展开战术雷达"}
                onClick={() => setShowMiniMap((v) => !v)}
                className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Minimize2 className="h-3 w-3" />
              </button>
            </div>
            {showMiniMap && (
              <button
                type="button"
                aria-label="点击小地图快速移动"
                onClick={(ev) => {
                  const rect = ev.currentTarget.getBoundingClientRect();
                  const nx = (ev.clientX - rect.left) / rect.width;
                  const nz = (ev.clientY - rect.top) / rect.height;
                  walkTargetRef.current = {
                    x: (nx - 0.5) * (tpl.dimensions.width - 1.6),
                    z: (nz - 0.5) * (tpl.dimensions.depth - 1.6),
                  };
                  setSeated(false);
                }}
                className="relative block h-20 w-28 overflow-hidden rounded-md border border-border bg-muted/60 transition-colors hover:border-primary/60"
              >
                {/* Self dot with directional heading pointer */}
                <span
                  title="我"
                  style={{
                    left: `${Math.max(8, Math.min(92, ((hudPos.x + tpl.dimensions.width / 2) / tpl.dimensions.width) * 100))}%`,
                    top: `${Math.max(8, Math.min(92, ((hudPos.z + tpl.dimensions.depth / 2) / tpl.dimensions.depth) * 100))}%`,
                    transform: `translate(-50%, -50%) rotate(${Math.round((-hudPos.yaw * 180) / Math.PI)}deg)`,
                  }}
                  className="absolute h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-background after:absolute after:-top-1.5 after:left-1/2 after:h-1.5 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-primary"
                />
                {peers.map((peer) => (
                  <span
                    key={peer.userId}
                    title={peer.displayName}
                    style={{
                      left: `${Math.max(8, Math.min(92, ((peer.x + tpl.dimensions.width / 2) / tpl.dimensions.width) * 100))}%`,
                      top: `${Math.max(8, Math.min(92, ((peer.z + tpl.dimensions.depth / 2) / tpl.dimensions.depth) * 100))}%`,
                    }}
                    className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-success"
                  />
                ))}
              </button>
            )}
          </div>

          <div
            data-testid="spatial-bottom-controls"
            className="pointer-events-auto mx-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-border/80 bg-background/90 px-2.5 py-1.5 text-[11px] text-muted-foreground shadow-sm backdrop-blur"
          >
            <span className="hidden 2xl:inline">单击走动 · WASD · Space 跳 · F 入座 · V 视角</span>
            <div className="mx-0.5 hidden h-3.5 w-px bg-border 2xl:block" />
            <Button type="button" size="sm" variant={seated ? "secondary" : "ghost"} className="h-6 rounded-full px-2 text-xs" onClick={toggleSeat}>
              {seated ? "起身" : "入座"}
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-6 rounded-full px-2 text-xs" onClick={triggerJump}>
              跳跃
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-6 rounded-full px-2 text-xs" onClick={resetCamera}>
              重置视角
            </Button>
            <Button type="button" size="sm" variant={showEmoteWheel ? "primary" : "ghost"} className="h-6 gap-1 rounded-full px-2 text-xs" onClick={() => setShowEmoteWheel((v) => !v)}>
              <Smile className="h-3.5 w-3.5" />表情
            </Button>
          </div>
          <div className="hidden w-12 shrink-0 xl:block" aria-hidden />
        </div>
      )}

      {showEmoteWheel && (
        <div className="animate-wsx-card-enter motion-reduce:animate-none absolute bottom-14 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full border border-border bg-popover px-3 py-1.5 shadow-lg">
          {EMOTE_WHEEL.map((em) => (
            <button
              key={em}
              type="button"
              aria-label={`发送表情 ${em}`}
              onClick={() => sendEmote(em)}
              className={cn("rounded-full p-1 text-xl transition-transform hover:scale-125 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {standupActive && (
        <div role="status" className="animate-wsx-card-enter motion-reduce:animate-none absolute bottom-14 right-3 rounded-xl border border-primary/40 bg-popover p-3 text-xs shadow-lg">
          <p className="font-semibold text-primary">✨ AI 3D 站会进行中</p>
          <p className="mt-0.5 text-muted-foreground">
            当前发言席位：#{standupSpeakerIdx + 1} · 剩余 {standupSeconds} 秒
          </p>
        </div>
      )}
    </div>
  );
});
