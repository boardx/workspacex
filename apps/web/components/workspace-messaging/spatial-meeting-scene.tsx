"use client";

import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { workspaceSpatial3d as S } from "@repo/contracts";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { Armchair, Camera, Presentation, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createPreviewBoardProjection,
  type PreviewBoardObject,
} from "@/components/whiteboard/fabric-preview/board-fabric-surface";
import type { HuddleParticipant, HuddleTheme } from "@/lib/workspace-messaging/api";
import { SEAT_COORDINATES } from "@/lib/workspace-messaging/audio-cues";
import {
  isAvatarDraftDirty,
  loadMyAvatarProfile,
  subscribeAvatar3dUpdated,
} from "@/lib/workspace-messaging/avatar-3d-catalog";
import {
  applyAvatarStudioPose,
  buildCustomizableAvatar,
} from "@/lib/workspace-messaging/spatial-office-builder";

export interface SpatialReactionBurst {
  id: string;
  userId: string;
  emoji: string;
  createdAt: number;
}

const THEME_PALETTES: Record<
  HuddleTheme,
  {
    bg: number;
    floor: number;
    wall: number;
    wood: number;
    dark: number;
    edge: number;
    rug: number;
    linen: number;
    hemiSky: number;
    hemiGround: number;
    dirColor: number;
    label: string;
  }
> = {
  warm_studio: {
    bg: 0xe8efec,
    floor: 0xd9cbb6,
    wall: 0xf3eadb,
    wood: 0xab7451,
    dark: 0x372f2c,
    edge: 0x4e6159,
    rug: 0x8ca59a,
    linen: 0xe3cea5,
    hemiSky: 0xfff4df,
    hemiGround: 0x9db0aa,
    dirColor: 0xfff0d7,
    label: "暖木工作室",
  },
  glass_office: {
    bg: 0xe2ecf6,
    floor: 0xcbd5e1,
    wall: 0xf1f5f9,
    wood: 0x64748b,
    dark: 0x1e293b,
    edge: 0x334155,
    rug: 0x94a3b8,
    linen: 0xcbd5e1,
    hemiSky: 0xf8fafc,
    hemiGround: 0x94a3b8,
    dirColor: 0xe0f2fe,
    label: "现代玻璃房",
  },
  dark_lounge: {
    bg: 0x131722,
    floor: 0x1f2433,
    wall: 0x262c3d,
    wood: 0x4b3b30,
    dark: 0x111827,
    edge: 0x3b82f6,
    rug: 0x2d3548,
    linen: 0x374151,
    hemiSky: 0x818cf8,
    hemiGround: 0x1e1b4b,
    dirColor: 0xc7d2fe,
    label: "暗夜专注舱",
  },
};

const CAMERA_PRESETS = {
  overview: { pos: [0, 8.2, 11.2] as const, target: [0, 1.0, -0.5] as const, label: "全景" },
  board: { pos: [0, 2.0, 2.6] as const, target: [0, 1.75, -3.7] as const, label: "白板" },
  table: { pos: [0.1, 3.2, 6.2] as const, target: [0, 1.05, 0.3] as const, label: "会议桌" },
};

function makeNameplateSprite(name: string, speaking: boolean, handRaised: boolean): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = speaking ? "rgba(16, 185, 129, 0.92)" : "rgba(15, 23, 42, 0.78)";
    ctx.beginPath();
    ctx.roundRect(8, 10, 240, 44, 22);
    ctx.fill();
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const prefix = handRaised ? "✋ " : speaking ? "🔊 " : "";
    const text = `${prefix}${name}`.slice(0, 14);
    ctx.fillText(text, 128, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.65, 0.42, 1);
  return sprite;
}

function makeEmojiSprite(emoji: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.font = "84px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji, 64, 70);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.7, 0.7, 1);
  return sprite;
}

function disposeObject3D(root: THREE.Object3D): void {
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

/**
 * Production 3D Spatial Collaboration Room integrated into Workspace Messaging Huddles.
 * - Real Three.js conference room with selectable themes
 * - Up to 8 live Yjs-synced participants with floating nameplates, speaking rings, hand-raise & reaction bursts
 * - Real-time Yjs whiteboard projected onto the conference wall screen
 * - Interactive seat selection, camera presets, WebGL fallback, and clean GPU disposal
 */
export const SpatialMeetingScene = React.memo(function SpatialMeetingScene({
  objects,
  participants,
  selfUserId,
  theme,
  reactions,
  onSelectSeat,
  onChangeTheme,
  onFallbackTo2D,
}: {
  objects: readonly PreviewBoardObject[];
  participants: readonly HuddleParticipant[];
  selfUserId: string;
  theme: HuddleTheme;
  reactions: readonly SpatialReactionBurst[];
  onSelectSeat: (seatIndex: number) => void;
  onChangeTheme: (theme: HuddleTheme) => void;
  onFallbackTo2D: () => void;
}) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const cameraRef = React.useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = React.useRef<OrbitControls | null>(null);
  const transitionRef = React.useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const savedPoseRef = React.useRef<{ pos: [number, number, number]; target: [number, number, number] } | null>(null);
  const boardUpdaterRef = React.useRef<((objs: readonly PreviewBoardObject[]) => void) | null>(null);
  const avatarsGroupRef = React.useRef<THREE.Group | null>(null);
  const reactionsGroupRef = React.useRef<THREE.Group | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [webglRetryNonce, setWebglRetryNonce] = React.useState(0);
  const [preset, setPreset] = React.useState<keyof typeof CAMERA_PRESETS>("overview");
  const [selfAvatar, setSelfAvatar] = React.useState<AvatarConfig>(() => S.AvatarConfig.parse({}));

  React.useEffect(() => {
    let cancelled = false;
    void loadMyAvatarProfile({ userId: selfUserId }).then((loaded) => {
      if (cancelled) return;
      setSelfAvatar((prev) =>
        isAvatarDraftDirty(prev, loaded) || prev.updatedAt !== loaded.updatedAt ? loaded : prev,
      );
    });
    const unsubscribe = subscribeAvatar3dUpdated((updated) => {
      if (!cancelled) setSelfAvatar(updated);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [selfUserId]);

  const retryWebgl = React.useCallback(() => {
    setFailed(false);
    setWebglRetryNonce((n) => n + 1);
  }, []);

  const pickFirstOpenSeat = React.useCallback(() => {
    const used = new Set(participants.map((p) => p.seatIndex % SEAT_COORDINATES.length));
    for (let i = 0; i < SEAT_COORDINATES.length; i++) {
      if (!used.has(i)) {
        onSelectSeat(i);
        return;
      }
    }
  }, [participants, onSelectSeat]);

  const applyCameraPreset = React.useCallback((next: keyof typeof CAMERA_PRESETS) => {
    setPreset(next);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const cfg = CAMERA_PRESETS[next];
    const reducedMotion =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      transitionRef.current = null;
      cam.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      ctrl.target.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      ctrl.update();
    } else {
      transitionRef.current = {
        pos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        target: new THREE.Vector3(cfg.target[0], cfg.target[1], cfg.target[2]),
      };
    }
  }, []);

  // Build static room + WebGL renderer per theme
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

    const palette = THEME_PALETTES[theme] ?? THEME_PALETTES.warm_studio;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(palette.bg);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 70);
    const initialPose = savedPoseRef.current ?? CAMERA_PRESETS.overview;
    camera.position.set(initialPose.pos[0], initialPose.pos[1], initialPose.pos[2]);
    cameraRef.current = camera;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    // Match container CSS box on HiDPI/Retina screens when calling setSize(w, h, false);
    // without width/height 100%, canvas renders at 2x CSS pixels and clips the scene into the bottom-right corner.
    renderer.domElement.className = "block h-full w-full touch-none cursor-grab active:cursor-grabbing";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.setAttribute("aria-label", "3D 空间协作会议室");
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const boardCanvas = document.createElement("canvas");
    boardCanvas.width = 1024;
    boardCanvas.height = 496;
    const boardTexture = new THREE.CanvasTexture(boardCanvas);
    boardTexture.colorSpace = THREE.SRGBColorSpace;
    const projection = createPreviewBoardProjection(boardCanvas);
    projection.update(objects);
    boardTexture.needsUpdate = true;

    const addBox = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color }),
      );
      mesh.position.set(x, y, z);
      scene.add(mesh);
      return mesh;
    };

    // Floor, walls, rug, conference screen, table
    addBox(12, 0.22, 9, palette.floor, 0, -0.12, 0);
    addBox(12, 3.4, 0.22, palette.wall, 0, 1.7, -4.2);
    addBox(0.22, 3.4, 9, palette.wall, -6, 1.7, 0);
    addBox(8.2, 0.04, 5.8, palette.rug, 0.2, 0.02, 0.6);
    addBox(4.7, 2.35, 0.18, palette.edge, 0, 1.85, -4.02);

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4.45, 2.15),
      new THREE.MeshBasicMaterial({ map: boardTexture }),
    );
    screenMesh.position.set(0, 1.85, -3.91);
    scene.add(screenMesh);

    // Conference table
    addBox(3.5, 0.18, 2.1, palette.wood, 0.05, 0.95, 0.55);
    for (const lx of [-1.45, 1.55]) {
      for (const lz of [-0.25, 1.35]) {
        addBox(0.14, 0.95, 0.14, palette.dark, lx, 0.47, lz);
      }
    }
    // Side console & wall art
    addBox(0.85, 0.94, 1.1, palette.dark, 4.45, 0.47, -2.75);
    addBox(0.92, 0.07, 1.18, palette.wood, 4.45, 0.96, -2.75);
    addBox(0.7, 1.4, 0.07, palette.linen, -4.0, 1.9, -4.06);
    addBox(0.7, 1.4, 0.07, palette.edge, -3.15, 1.9, -4.06);

    scene.add(new THREE.HemisphereLight(palette.hemiSky, palette.hemiGround, 2.5));
    const dirLight = new THREE.DirectionalLight(palette.dirColor, 3.0);
    dirLight.position.set(4, 8, 5);
    scene.add(dirLight);

    const avatarsGroup = new THREE.Group();
    scene.add(avatarsGroup);
    avatarsGroupRef.current = avatarsGroup;

    const reactionsGroup = new THREE.Group();
    scene.add(reactionsGroup);
    reactionsGroupRef.current = reactionsGroup;

    const controls = new OrbitControls(camera, renderer.domElement);
    controlsRef.current = controls;
    controls.target.set(initialPose.target[0], initialPose.target[1], initialPose.target[2]);
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.minDistance = 2.2;
    controls.maxDistance = 26;
    controls.minPolarAngle = 0.15;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.update();

    // User pointer/wheel interaction immediately cancels any preset camera glide so controls never fight the user.
    const cancelTransition = () => {
      transitionRef.current = null;
    };
    controls.addEventListener("start", cancelTransition);

    const resize = () => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    boardUpdaterRef.current = (nextObjs) => {
      projection.update(nextObjs);
      boardTexture.needsUpdate = true;
    };

    const reducedMotion =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== "undefined" && document.hidden) return;
      const elapsed = (now - startTime) / 1000;
      if (!reducedMotion) {
        for (const child of avatarsGroup.children) {
          const seatedMesh = child.getObjectByName("huddle-seated-avatar");
          if (seatedMesh) {
            applyAvatarStudioPose(seatedMesh, "seated", elapsed, {
              handRaised: Boolean(child.userData.handRaised),
            });
          }
          if (child.userData.speaking) {
            child.position.y = Math.sin(elapsed * 8) * 0.035;
          } else {
            child.position.y = 0;
          }
        }
        for (const sprite of reactionsGroup.children) {
          const age = (Date.now() - (sprite.userData.createdAt as number)) / 1000;
          sprite.position.y = 2.15 + age * 0.55;
          const mat = (sprite as THREE.Sprite).material;
          mat.opacity = Math.max(0, 1 - age / 3);
        }
      }
      const tr = transitionRef.current;
      if (tr) {
        camera.position.lerp(tr.pos, 0.16);
        controls.target.lerp(tr.target, 0.16);
        if (camera.position.distanceTo(tr.pos) < 0.03 && controls.target.distanceTo(tr.target) < 0.03) {
          camera.position.copy(tr.pos);
          controls.target.copy(tr.target);
          transitionRef.current = null;
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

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
      savedPoseRef.current = {
        pos: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
      };
      transitionRef.current = null;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      controls.removeEventListener("start", cancelTransition);
      controls.dispose();
      boardUpdaterRef.current = null;
      avatarsGroupRef.current = null;
      reactionsGroupRef.current = null;
      disposeObject3D(scene);
      boardTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, webglRetryNonce]);

  // Sync whiteboard objects onto 3D conference screen
  React.useEffect(() => {
    boardUpdaterRef.current?.(objects);
  }, [objects]);

  // Sync Yjs participants into 3D chairs & avatars
  React.useEffect(() => {
    const group = avatarsGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) {
      const child = group.children[0]!;
      group.remove(child);
      disposeObject3D(child);
    }

    const palette = THEME_PALETTES[theme] ?? THEME_PALETTES.warm_studio;
    const seatOccupants = new Map<number, HuddleParticipant>();
    for (const p of participants) {
      seatOccupants.set(p.seatIndex % SEAT_COORDINATES.length, p);
    }

    SEAT_COORDINATES.forEach((coord, seatIdx) => {
      const chair = new THREE.Group();
      chair.position.set(coord.x, 0, coord.z);
      chair.rotation.y = coord.ry;

      const addPart = (geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color }));
        mesh.position.set(x, y, z);
        chair.add(mesh);
      };

      // Chair frame
      addPart(new THREE.BoxGeometry(0.68, 0.12, 0.65), palette.dark, 0, 0.56, 0);
      addPart(new THREE.BoxGeometry(0.68, 0.52, 0.12), palette.dark, 0, 0.8, -0.3);
      for (const lx of [-0.24, 0.24]) {
        for (const lz of [-0.23, 0.23]) {
          addPart(new THREE.BoxGeometry(0.065, 0.54, 0.065), palette.dark, lx, 0.27, lz);
        }
      }

      const occupant = seatOccupants.get(seatIdx);
      if (occupant) {
        const isSelf = occupant.userId === selfUserId;
        const isSpeaking = occupant.speaking && !occupant.muted;
        chair.userData.speaking = isSpeaking;
        chair.userData.handRaised = occupant.handRaised;

        const validHex = /^#[0-9a-fA-F]{6}$/.test(occupant.color ?? "") ? occupant.color : "#3b6e66";
        const peerFallbackAvatar = S.AvatarConfig.parse({
          outfitColor: validHex,
          hairStyle: (["short", "bob", "bun", "spiky", "wave"] as const)[seatIdx % 5],
          outfitStyle: (["blazer", "hoodie", "sweater", "tshirt"] as const)[seatIdx % 4],
        });
        const avatarMesh = buildCustomizableAvatar(isSelf ? selfAvatar : peerFallbackAvatar, {
          name: occupant.displayName,
          speaking: isSpeaking,
          handRaised: occupant.handRaised,
          hideNameplate: true,
        });
        avatarMesh.name = "huddle-seated-avatar";
        avatarMesh.position.set(0, 0.14, 0.03);
        applyAvatarStudioPose(avatarMesh, "seated", 0, { handRaised: occupant.handRaised });
        chair.add(avatarMesh);

        const label = isSelf ? `${occupant.displayName} (我)` : occupant.displayName;
        const nameplate = makeNameplateSprite(label, isSpeaking, occupant.handRaised);
        nameplate.position.set(0, 1.92, 0);
        chair.add(nameplate);
      }

      group.add(chair);
    });
  }, [participants, selfUserId, theme, selfAvatar]);

  // Sync floating 3D emoji reactions above sender seats
  React.useEffect(() => {
    const group = reactionsGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) {
      const child = group.children[0]!;
      group.remove(child);
      disposeObject3D(child);
    }
    const byUser = new Map(participants.map((p) => [p.userId, p.seatIndex]));
    for (const burst of reactions.slice(-24)) {
      const seatIdx = (byUser.get(burst.userId) ?? 0) % SEAT_COORDINATES.length;
      const coord = SEAT_COORDINATES[seatIdx]!;
      const sprite = makeEmojiSprite(burst.emoji);
      sprite.position.set(coord.x, 2.2, coord.z);
      sprite.userData.createdAt = burst.createdAt;
      group.add(sprite);
    }
  }, [reactions, participants]);

  const selfParticipant = participants.find((p) => p.userId === selfUserId);

  if (failed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-muted/40 p-6 text-center">
        <p className="text-sm font-medium text-card-foreground">当前浏览器环境暂不支持或暂停了 WebGL 3D 渲染</p>
        <p className="text-xs text-muted-foreground">可一键重试恢复 3D 会议室，或切换到 2D 共享白板协作视图（Yjs 实时同步）。</p>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={retryWebgl}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />重试 3D 渲染
          </Button>
          <Button type="button" size="sm" onClick={onFallbackTo2D}>
            <Presentation className="mr-1.5 h-4 w-4" />切换到 2D 共享白板
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden" data-testid="spatial-meeting-scene">
      <div ref={hostRef} className="h-full w-full" />

      {/* Simplified Top-left Camera & Theme Bar */}
      <div className="absolute left-3 top-3 z-10 flex items-center gap-1 rounded-full border border-border/70 bg-background/85 px-1.5 py-1 shadow-sm backdrop-blur">
        <Camera className="mx-1 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        {(Object.keys(CAMERA_PRESETS) as (keyof typeof CAMERA_PRESETS)[]).map((key) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant={preset === key ? "secondary" : "ghost"}
            className="h-6 rounded-full px-2.5 text-xs"
            onClick={() => applyCameraPreset(key)}
          >
            {CAMERA_PRESETS[key].label}
          </Button>
        ))}
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-6 w-6 rounded-full"
          title="重置全局视角"
          aria-label="重置全局视角"
          onClick={() => applyCameraPreset("overview")}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
        <span className="mx-0.5 h-3.5 w-px bg-border" aria-hidden />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 gap-1 rounded-full px-2.5 text-xs text-muted-foreground"
          title="切换空间风格"
          onClick={() => {
            const keys = Object.keys(THEME_PALETTES) as HuddleTheme[];
            const next = keys[(keys.indexOf(theme) + 1) % keys.length]!;
            onChangeTheme(next);
          }}
        >
          <Sparkles className="h-3 w-3" aria-hidden />
          {THEME_PALETTES[theme].label}
        </Button>
      </div>

      {/* Compact Bottom Seat Picker with Auto-Seat & Online Summary */}
      <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border/70 bg-background/85 px-2.5 py-1 shadow-sm backdrop-blur">
        <Armchair className="mr-0.5 h-3 w-3 text-muted-foreground" aria-hidden />
        <span className="mr-1 text-[11px] font-medium text-muted-foreground">
          {participants.length} 人在线
        </span>
        {SEAT_COORDINATES.map((seat, idx) => {
          const occupant = participants.find((p) => p.seatIndex === idx);
          const isMine = selfParticipant?.seatIndex === idx;
          return (
            <button
              key={seat.label}
              type="button"
              disabled={Boolean(occupant && !isMine)}
              onClick={() => onSelectSeat(idx)}
              aria-label={occupant ? `座位 ${idx + 1}：${occupant.displayName}` : `入座座位 ${idx + 1}`}
              title={occupant ? `${seat.label}: ${occupant.displayName}` : `入座 ${seat.label}`}
              className={
                isMine
                  ? "rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  : occupant
                    ? "cursor-not-allowed rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                    : "rounded-full px-2 py-0.5 text-[11px] text-card-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              }
            >
              {idx + 1}
            </button>
          );
        })}
        <span className="mx-0.5 h-3.5 w-px bg-border" aria-hidden />
        <button
          type="button"
          onClick={pickFirstOpenSeat}
          aria-label="自动入座最近空位"
          className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-card-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          自动入座
        </button>
      </div>

      {/* Subtle Orbit Control Hint */}
      <div className="pointer-events-none absolute bottom-3 right-3 z-10 hidden rounded-full border border-border/60 bg-background/70 px-2.5 py-0.5 text-[11px] text-muted-foreground backdrop-blur sm:block">
        左键旋转 · 滚轮缩放 · 右键平移
      </div>
    </div>
  );
});
