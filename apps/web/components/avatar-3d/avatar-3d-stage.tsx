"use client";

import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  Armchair,
  Camera,
  Hand,
  Moon,
  PartyPopper,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Sunset,
  User,
} from "lucide-react";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  AvatarStudioCameraView,
  AvatarStudioLighting,
  AvatarStudioPose,
} from "@/lib/workspace-messaging/avatar-3d-catalog";
import {
  applyAvatarStudioPose,
  buildCustomizableAvatar,
} from "@/lib/workspace-messaging/spatial-office-builder";

const LIGHTING_RIGS: Record<
  AvatarStudioLighting,
  {
    bg: number;
    pedestalTop: number;
    pedestalBase: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    keyColor: number;
    keyIntensity: number;
    rimColor: number;
    rimIntensity: number;
  }
> = {
  daylight: {
    bg: 0xf1f4f2,
    pedestalTop: 0xffffff,
    pedestalBase: 0xd9e2ec,
    hemiSky: 0xfffbf2,
    hemiGround: 0x9fb0a8,
    hemiIntensity: 2.35,
    keyColor: 0xfff6e9,
    keyIntensity: 2.65,
    rimColor: 0x93c5fd,
    rimIntensity: 1.35,
  },
  warm_sunset: {
    bg: 0x291e24,
    pedestalTop: 0x45343c,
    pedestalBase: 0x2a1f26,
    hemiSky: 0xffd199,
    hemiGround: 0x3b2a35,
    hemiIntensity: 1.9,
    keyColor: 0xff9f68,
    keyIntensity: 2.95,
    rimColor: 0xf472b6,
    rimIntensity: 1.6,
  },
  neon_cyber: {
    bg: 0x0b1120,
    pedestalTop: 0x1e293b,
    pedestalBase: 0x0f172a,
    hemiSky: 0x38bdf8,
    hemiGround: 0x1e1b4b,
    hemiIntensity: 1.8,
    keyColor: 0xe0f2fe,
    keyIntensity: 2.4,
    rimColor: 0x818cf8,
    rimIntensity: 2.1,
  },
};

const CAMERA_FRAMING: Record<
  AvatarStudioCameraView,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  studio_45: { pos: [0.92, 1.42, 3.08], target: [0, 0.98, 0] },
  portrait: { pos: [0.24, 1.52, 1.54], target: [0, 1.44, 0.04] },
  full: { pos: [0, 1.28, 3.32], target: [0, 0.96, 0] },
};

function hasWebglSupport(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") || probe.getContext("webgl"));
  } catch {
    return false;
  }
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if ("map" in m && m.map instanceof THREE.Texture) m.map.dispose();
        m.dispose();
      }
    } else if (mat) {
      if ("map" in mat && mat.map instanceof THREE.Texture) mat.map.dispose();
      mat.dispose();
    }
  });
}

/**
 * Rich multi-layered 3D-shaded isometric illustration fallback used ONLY when WebGL
 * is unavailable (e.g. headless JSDOM tests or disabled GPU acceleration).
 * Reflects all 6 hairstyles, 4 outfit styles, 3 archetypes, 5 accessories,
 * facial features, accentColor, badgeTitle, and favoriteEmote.
 */
function Avatar3dFallbackVector({
  avatar,
  displayName,
  pose,
  lighting,
  isZh,
  onRetryWebgl,
}: {
  avatar: AvatarConfig;
  displayName: string;
  pose: AvatarStudioPose;
  lighting: AvatarStudioLighting;
  isZh: boolean;
  onRetryWebgl: () => void;
}) {
  const bodyRx = avatar.archetype === "slim" ? 21 : avatar.archetype === "athletic" ? 29 : 25;
  const isDarkStage = lighting !== "daylight";
  const waveRaise = pose === "wave" || pose === "celebrate";
  const bothRaise = pose === "celebrate";

  return (
    <div
      data-testid="avatar-3d-fallback-vector"
      className={cn(
        "relative flex h-full w-full flex-col items-center justify-center overflow-hidden p-4 select-none",
        isDarkStage ? "bg-inverse text-inverse-foreground" : "bg-muted/60 text-card-foreground",
      )}
    >
      <svg
        viewBox="0 0 200 220"
        className="h-56 w-52 drop-shadow-md"
        role="img"
        aria-label={isZh ? "3D Avatar 实时舞台预览" : "3D Avatar live stage preview"}
      >
        {/* 3D Turntable Plinth */}
        <ellipse cx="100" cy="196" rx="64" ry="14" fill={avatar.accentColor} opacity="0.24" />
        <ellipse cx="100" cy="194" rx="56" ry="11" fill="#1e293b" opacity={isDarkStage ? "0.8" : "0.18"} />

        {/* Legs & Two-Tone Sneakers */}
        <rect x="83" y={pose === "seated" ? "154" : "144"} width="13" height={pose === "seated" ? "28" : "42"} rx="6.5" fill="#262e3d" />
        <rect x="104" y={pose === "seated" ? "154" : "144"} width="13" height={pose === "seated" ? "28" : "42"} rx="6.5" fill="#262e3d" />
        <rect x="80" y={pose === "seated" ? "177" : "182"} width="18" height="8" rx="4" fill="#f8fafc" />
        <rect x="102" y={pose === "seated" ? "177" : "182"} width="18" height="8" rx="4" fill="#f8fafc" />
        <rect x="84" y={pose === "seated" ? "176" : "181"} width="9" height="4" rx="2" fill={avatar.accentColor} />
        <rect x="107" y={pose === "seated" ? "176" : "181"} width="9" height="4" rx="2" fill={avatar.accentColor} />

        {/* Wave Back Hair Layer */}
        {avatar.hairStyle === "wave" && (
          <path
            d="M68 62 C58 84, 60 112, 72 122 L128 122 C140 112, 142 84, 132 62 Z"
            fill={avatar.hairColor}
          />
        )}
        {avatar.hairStyle === "bob" && (
          <path
            d="M71 62 C64 78, 66 98, 76 104 L124 104 C134 98, 136 78, 129 62 Z"
            fill={avatar.hairColor}
          />
        )}

        {/* Hoodie Back Hood */}
        {avatar.outfitStyle === "hoodie" && (
          <ellipse cx="100" cy="96" rx={bodyRx * 0.85} ry="12" fill={avatar.outfitColor} opacity="0.82" />
        )}

        {/* Left & Right Arms */}
        <g transform={bothRaise ? "rotate(138 72 106)" : undefined}>
          <rect
            x={100 - bodyRx - 11}
            y="102"
            width="12"
            height={avatar.outfitStyle === "tshirt" ? "20" : "38"}
            rx="6"
            fill={avatar.outfitColor}
          />
          {avatar.outfitStyle === "tshirt" && (
            <rect x={100 - bodyRx - 10} y="120" width="10" height="20" rx="5" fill={avatar.skinTone} />
          )}
          <circle cx={100 - bodyRx - 5} cy="143" r="6" fill={avatar.skinTone} />
        </g>
        <g transform={waveRaise ? "rotate(-138 128 106)" : undefined}>
          <rect
            x={100 + bodyRx - 1}
            y="102"
            width="12"
            height={avatar.outfitStyle === "tshirt" ? "20" : "38"}
            rx="6"
            fill={avatar.outfitColor}
          />
          {avatar.outfitStyle === "tshirt" && (
            <rect x={100 + bodyRx} y="120" width="10" height="20" rx="5" fill={avatar.skinTone} />
          )}
          <circle cx={100 + bodyRx + 5} cy="143" r="6" fill={avatar.skinTone} />
        </g>

        {/* Sculpted Torso */}
        <rect x={100 - bodyRx} y="96" width={bodyRx * 2} height="56" rx="18" fill={avatar.outfitColor} />

        {/* 4 Distinct Outfit Styles Details */}
        {avatar.outfitStyle === "blazer" && (
          <g>
            <polygon points="91,96 109,96 100,124" fill="#f8fafc" />
            <polygon points="84,96 92,96 99,124 90,120" fill="#0f172a" opacity="0.22" />
            <polygon points="116,96 108,96 101,124 110,120" fill="#0f172a" opacity="0.22" />
            <rect x="108" y="109" width="9" height="5" rx="1.5" fill={avatar.accentColor} />
          </g>
        )}
        {avatar.outfitStyle === "hoodie" && (
          <g>
            <line x1="94" y1="100" x2="94" y2="118" stroke={avatar.accentColor} strokeWidth="2.5" strokeLinecap="round" />
            <line x1="106" y1="100" x2="106" y2="118" stroke={avatar.accentColor} strokeWidth="2.5" strokeLinecap="round" />
            <rect x="86" y="128" width="28" height="15" rx="6" fill="#0f172a" opacity="0.18" />
          </g>
        )}
        {avatar.outfitStyle === "sweater" && (
          <g>
            <rect x={100 - bodyRx + 4} y="95" width={(bodyRx - 4) * 2} height="7" rx="3.5" fill={avatar.accentColor} />
            <rect x={100 - bodyRx + 2} y="144" width={(bodyRx - 2) * 2} height="7" rx="3.5" fill={avatar.accentColor} />
          </g>
        )}
        {avatar.outfitStyle === "tshirt" && (
          <g>
            <path d="M88 97 Q100 106 112 97" stroke={avatar.accentColor} strokeWidth="3.5" fill="none" strokeLinecap="round" />
            <circle cx="111" cy="112" r="4.5" fill={avatar.accentColor} />
          </g>
        )}

        {/* Neck, Ears & Head */}
        <rect x="93" y="84" width="14" height="16" rx="6" fill={avatar.skinTone} />
        <ellipse cx="73" cy="66" rx="4.5" ry="6.5" fill={avatar.skinTone} />
        <ellipse cx="127" cy="66" rx="4.5" ry="6.5" fill={avatar.skinTone} />
        <ellipse cx="100" cy="64" rx="26" ry="28" fill={avatar.skinTone} />

        {/* Expressive Eyes + Specular Catchlights + Smile */}
        <ellipse cx="90" cy="64" rx="3.2" ry="3.8" fill="#18181b" />
        <ellipse cx="110" cy="64" rx="3.2" ry="3.8" fill="#18181b" />
        <circle cx="91.2" cy="62.6" r="1.2" fill="#ffffff" />
        <circle cx="111.2" cy="62.6" r="1.2" fill="#ffffff" />
        <path d="M85 57 Q90 55 95 57" stroke={avatar.hairColor} strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M105 57 Q110 55 115 57" stroke={avatar.hairColor} strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M94 75 Q100 80 106 75" stroke="#7c2d12" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.65" />

        {/* 6 Distinct Hairstyles */}
        {avatar.hairStyle === "short" && (
          <path d="M74 58 C74 34, 126 34, 126 58 C118 46, 86 45, 74 58 Z" fill={avatar.hairColor} />
        )}
        {avatar.hairStyle === "bob" && (
          <path d="M72 64 C72 33, 128 33, 128 64 L123 52 L77 52 Z" fill={avatar.hairColor} />
        )}
        {avatar.hairStyle === "bun" && (
          <g>
            <circle cx="100" cy="27" r="11" fill={avatar.hairColor} />
            <rect x="91" y="34" width="18" height="4" rx="2" fill={avatar.accentColor} />
            <path d="M74 58 C74 35, 126 35, 126 58 C116 46, 84 46, 74 58 Z" fill={avatar.hairColor} />
          </g>
        )}
        {avatar.hairStyle === "spiky" && (
          <path
            d="M74 58 L78 38 L88 45 L94 27 L102 41 L110 28 L116 44 L124 37 L126 58 C114 48, 86 48, 74 58 Z"
            fill={avatar.hairColor}
          />
        )}
        {avatar.hairStyle === "wave" && (
          <path d="M72 60 C72 32, 128 32, 128 60 C115 45, 88 43, 72 60 Z" fill={avatar.hairColor} />
        )}

        {/* 5 Accessories */}
        {avatar.accessory === "glasses" && (
          <g stroke="#1e293b" strokeWidth="2.2" fill="rgba(186,230,253,0.24)">
            <rect x="81" y="59" width="16" height="11" rx="3.5" />
            <rect x="103" y="59" width="16" height="11" rx="3.5" />
            <line x1="97" y1="64" x2="103" y2="64" />
          </g>
        )}
        {avatar.accessory === "vr_visor" && (
          <g>
            <rect x="76" y="56" width="48" height="15" rx="7" fill="#0f172a" />
            <rect x="81" y="61" width="38" height="4" rx="2" fill={avatar.accentColor} />
          </g>
        )}
        {avatar.accessory === "headphones" && (
          <g>
            <path d="M72 65 C72 32, 128 32, 128 65" stroke="#1e293b" strokeWidth="5" fill="none" />
            <rect x="67" y="57" width="8" height="17" rx="4" fill={avatar.accentColor} />
            <rect x="125" y="57" width="8" height="17" rx="4" fill={avatar.accentColor} />
          </g>
        )}
        {avatar.accessory === "hat" && (
          <g>
            <path d="M77 44 C78 27, 122 27, 123 44 Z" fill={avatar.outfitColor} />
            <rect x="77" y="40" width="46" height="5" rx="2" fill={avatar.accentColor} />
            <ellipse cx="100" cy="45" rx="35" ry="5.5" fill={avatar.outfitColor} />
          </g>
        )}
      </svg>

      <div className="mt-1 flex items-center gap-2">
        <span className="rounded-pill bg-background/85 px-2.5 py-0.5 text-11 font-medium text-card-foreground shadow-sm">
          {displayName}
          {avatar.badgeTitle.trim() ? ` · ${avatar.badgeTitle.trim()}` : ""}
        </span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={onRetryWebgl}
          data-testid="avatar-3d-retry-webgl"
        >
          <RefreshCw aria-hidden className="h-3 w-3" />
          {isZh ? "启用 WebGL" : "Enable WebGL"}
        </Button>
      </div>
    </div>
  );
}

export interface Avatar3dStageProps {
  readonly avatar: AvatarConfig;
  readonly displayName: string;
  readonly pose: AvatarStudioPose;
  readonly onPoseChange: (pose: AvatarStudioPose) => void;
  readonly lighting: AvatarStudioLighting;
  readonly onLightingChange: (lighting: AvatarStudioLighting) => void;
  readonly cameraView: AvatarStudioCameraView;
  readonly onCameraViewChange: (view: AvatarStudioCameraView) => void;
  readonly isZh: boolean;
  readonly compact?: boolean;
  readonly className?: string;
}

export const Avatar3dStage = React.memo(function Avatar3dStage({
  avatar,
  displayName,
  pose,
  onPoseChange,
  lighting,
  onLightingChange,
  cameraView,
  onCameraViewChange,
  isZh,
  compact = false,
  className,
}: Avatar3dStageProps) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const sceneRef = React.useRef<THREE.Scene | null>(null);
  const cameraRef = React.useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = React.useRef<OrbitControls | null>(null);
  const avatarHolderRef = React.useRef<THREE.Group | null>(null);
  const stoolGroupRef = React.useRef<THREE.Group | null>(null);
  const pedestalRingRef = React.useRef<THREE.Mesh | null>(null);
  const pedestalTopRef = React.useRef<THREE.Mesh | null>(null);
  const pedestalBaseRef = React.useRef<THREE.Mesh | null>(null);
  const lightsRef = React.useRef<{
    hemi: THREE.HemisphereLight;
    key: THREE.DirectionalLight;
    rim: THREE.DirectionalLight;
  } | null>(null);
  const transitionRef = React.useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const poseRef = React.useRef<AvatarStudioPose>(pose);
  poseRef.current = pose;

  const [autoRotate, setAutoRotate] = React.useState(true);
  const autoRotateRef = React.useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const userInteractingRef = React.useRef(false);

  const [webglFailed, setWebglFailed] = React.useState(false);
  const [retryNonce, setRetryNonce] = React.useState(0);

  const triggerEmoteWave = React.useCallback(() => {
    onPoseChange(poseRef.current === "wave" ? "celebrate" : "wave");
  }, [onPoseChange]);

  const resetStageCamera = React.useCallback(() => {
    onCameraViewChange("studio_45");
    setAutoRotate(true);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (cam && ctrl) {
      const cfg = CAMERA_FRAMING.studio_45;
      transitionRef.current = {
        pos: new THREE.Vector3(...cfg.pos),
        target: new THREE.Vector3(...cfg.target),
      };
    }
  }, [onCameraViewChange]);

  // Initialize Three.js WebGL Studio Stage once
  React.useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    if (!hasWebglSupport()) {
      setWebglFailed(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
    } catch {
      setWebglFailed(true);
      return;
    }

    setWebglFailed(false);
    const rig = LIGHTING_RIGS[lighting];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(rig.bg);
    sceneRef.current = scene;

    const initialFrame = CAMERA_FRAMING[cameraView];
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 30);
    camera.position.set(...initialFrame.pos);
    cameraRef.current = camera;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = "block h-full w-full touch-none cursor-grab active:cursor-grabbing";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute(
      "aria-label",
      isZh ? "3D Avatar 交互旋转预览舞台" : "Interactive 3D Avatar turntable stage",
    );
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Sculpted Architectural Two-Tier Turntable Pedestal
    const pedestalGroup = new THREE.Group();
    const basePlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.82, 0.08, 40),
      new THREE.MeshStandardMaterial({ color: rig.pedestalBase, roughness: 0.45, metalness: 0.15 }),
    );
    basePlinth.position.y = -0.05;
    pedestalBaseRef.current = basePlinth;

    const topPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.7, 0.04, 40),
      new THREE.MeshStandardMaterial({ color: rig.pedestalTop, roughness: 0.35, metalness: 0.08 }),
    );
    topPlinth.position.y = 0.005;
    pedestalTopRef.current = topPlinth;

    const accentRing = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.695, 48),
      new THREE.MeshBasicMaterial({
        color: avatar.accentColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    accentRing.rotation.x = -Math.PI / 2;
    accentRing.position.y = 0.028;
    pedestalRingRef.current = accentRing;

    pedestalGroup.add(basePlinth, topPlinth, accentRing);
    scene.add(pedestalGroup);

    // Minimalist Studio Stool (shown when pose === "seated")
    const stoolGroup = new THREE.Group();
    const stoolSeat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.05, 24),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 }),
    );
    stoolSeat.position.set(0, 0.42, -0.04);
    const stoolStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, 0.4, 14),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.5 }),
    );
    stoolStem.position.set(0, 0.21, -0.04);
    const stoolFoot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, 0.03, 20),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.4 }),
    );
    stoolFoot.position.set(0, 0.02, -0.04);
    stoolGroup.add(stoolSeat, stoolStem, stoolFoot);
    stoolGroup.visible = poseRef.current === "seated";
    stoolGroupRef.current = stoolGroup;
    scene.add(stoolGroup);

    // 3-Point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(rig.hemiSky, rig.hemiGround, rig.hemiIntensity);
    const key = new THREE.DirectionalLight(rig.keyColor, rig.keyIntensity);
    key.position.set(3.2, 4.8, 3.8);
    const rim = new THREE.DirectionalLight(rig.rimColor, rig.rimIntensity);
    rim.position.set(-3.4, 3.2, -3.0);
    scene.add(hemi, key, rim);
    lightsRef.current = { hemi, key, rim };

    // Turntable Avatar Holder
    const avatarHolder = new THREE.Group();
    scene.add(avatarHolder);
    avatarHolderRef.current = avatarHolder;

    const controls = new OrbitControls(camera, renderer.domElement);
    controlsRef.current = controls;
    controls.target.set(...initialFrame.target);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.15;
    controls.maxDistance = 4.2;
    controls.minPolarAngle = 0.28;
    controls.maxPolarAngle = Math.PI / 2 + 0.08;
    controls.update();

    const onStartInteract = () => {
      userInteractingRef.current = true;
      transitionRef.current = null;
    };
    const onEndInteract = () => {
      userInteractingRef.current = false;
    };
    controls.addEventListener("start", onStartInteract);
    controls.addEventListener("end", onEndInteract);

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

    const reducedMotion =
      typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== "undefined" && document.hidden) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      const currentAvatar = avatarHolder.children[0];
      if (currentAvatar) {
        applyAvatarStudioPose(currentAvatar, poseRef.current, elapsed, { reducedMotion });
      }
      if (stoolGroupRef.current) {
        stoolGroupRef.current.visible = poseRef.current === "seated";
      }

      if (!reducedMotion && autoRotateRef.current && !userInteractingRef.current) {
        avatarHolder.rotation.y += dt * 0.42;
      }

      const tr = transitionRef.current;
      if (tr) {
        if (reducedMotion) {
          camera.position.copy(tr.pos);
          controls.target.copy(tr.target);
          transitionRef.current = null;
        } else {
          camera.position.lerp(tr.pos, Math.min(1, dt * 8));
          controls.target.lerp(tr.target, Math.min(1, dt * 8));
          if (camera.position.distanceTo(tr.pos) < 0.02 && controls.target.distanceTo(tr.target) < 0.02) {
            camera.position.copy(tr.pos);
            controls.target.copy(tr.target);
            transitionRef.current = null;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    const onContextRestored = () => {
      setWebglFailed(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      controls.removeEventListener("start", onStartInteract);
      controls.removeEventListener("end", onEndInteract);
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      avatarHolderRef.current = null;
      stoolGroupRef.current = null;
      lightsRef.current = null;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryNonce, isZh]);

  // Rebuild sculpted 3D avatar mesh whenever draft config or displayName changes
  React.useEffect(() => {
    const holder = avatarHolderRef.current;
    if (!holder) return;
    while (holder.children.length > 0) {
      const prev = holder.children[0]!;
      holder.remove(prev);
      disposeObject3D(prev);
    }
    const mesh = buildCustomizableAvatar(avatar, {
      name: displayName || (isZh ? "我" : "Me"),
      hideNameplate: true,
      showEmoteBubble: true,
    });
    applyAvatarStudioPose(mesh, poseRef.current, 0);
    holder.add(mesh);

    if (pedestalRingRef.current) {
      const mat = pedestalRingRef.current.material as THREE.MeshBasicMaterial;
      mat.color.set(avatar.accentColor);
    }
  }, [avatar, displayName, isZh, retryNonce]);

  // Update lighting palette in-place without recreating WebGL context
  React.useEffect(() => {
    const rig = LIGHTING_RIGS[lighting];
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(rig.bg);
    }
    if (lightsRef.current) {
      lightsRef.current.hemi.color.setHex(rig.hemiSky);
      lightsRef.current.hemi.groundColor.setHex(rig.hemiGround);
      lightsRef.current.hemi.intensity = rig.hemiIntensity;
      lightsRef.current.key.color.setHex(rig.keyColor);
      lightsRef.current.key.intensity = rig.keyIntensity;
      lightsRef.current.rim.color.setHex(rig.rimColor);
      lightsRef.current.rim.intensity = rig.rimIntensity;
    }
    if (pedestalTopRef.current) {
      (pedestalTopRef.current.material as THREE.MeshStandardMaterial).color.setHex(rig.pedestalTop);
    }
    if (pedestalBaseRef.current) {
      (pedestalBaseRef.current.material as THREE.MeshStandardMaterial).color.setHex(rig.pedestalBase);
    }
  }, [lighting]);

  // Glide camera when preset view changes
  React.useEffect(() => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const cfg = CAMERA_FRAMING[cameraView];
    transitionRef.current = {
      pos: new THREE.Vector3(...cfg.pos),
      target: new THREE.Vector3(...cfg.target),
    };
  }, [cameraView]);

  const poseItems: readonly { id: AvatarStudioPose; zh: string; en: string; Icon: typeof User }[] = [
    { id: "idle", zh: "呼吸", en: "Idle", Icon: User },
    { id: "wave", zh: "挥手", en: "Wave", Icon: Hand },
    { id: "seated", zh: "坐姿", en: "Seat", Icon: Armchair },
    { id: "celebrate", zh: "庆祝", en: "Cheer", Icon: PartyPopper },
  ];

  const lightingItems: readonly { id: AvatarStudioLighting; zh: string; en: string; Icon: typeof Sun }[] = [
    { id: "daylight", zh: "日光摄影棚", en: "Studio Daylight", Icon: Sun },
    { id: "warm_sunset", zh: "暖暮工坊", en: "Warm Sunset", Icon: Sunset },
    { id: "neon_cyber", zh: "赛博霓虹", en: "Cyber Neon", Icon: Moon },
  ];

  const cameraItems: readonly { id: AvatarStudioCameraView; zh: string; en: string }[] = [
    { id: "studio_45", zh: "45°", en: "45°" },
    { id: "portrait", zh: "半身", en: "Bust" },
    { id: "full", zh: "全身", en: "Full" },
  ];

  return (
    <div className="flex flex-col gap-1.5">
      <div
        data-testid="avatar-live-preview"
        className={cn(
          "relative flex flex-col overflow-hidden rounded-card border border-border bg-muted/40 shadow-sm",
          compact ? "h-72" : "h-80 md:h-96",
          className,
        )}
      >
        {/* Top Floating Studio Controls: Lighting + Turntable Toggle + Emote + Reset */}
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-10 flex items-center justify-between gap-1.5">
          <div
            className="pointer-events-auto inline-flex items-center gap-0.5 rounded-pill border border-border/70 bg-background/85 p-0.5 shadow-sm backdrop-blur-md"
            role="group"
            aria-label={isZh ? "舞台灯光环境" : "Stage lighting"}
          >
            {lightingItems.map(({ id, zh, en, Icon }) => {
              const active = lighting === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`avatar-3d-light-${id}`}
                  aria-label={isZh ? zh : en}
                  aria-pressed={active}
                  title={isZh ? zh : en}
                  onClick={() => onLightingChange(id)}
                  className={cn(
                    "inline-flex h-6 w-6 items-center justify-center rounded-pill text-11 transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-card-foreground",
                  )}
                >
                  <Icon aria-hidden className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>

          <div className="pointer-events-auto inline-flex items-center gap-1">
            <button
              type="button"
              data-testid="avatar-3d-turntable-toggle"
              aria-pressed={autoRotate}
              title={isZh ? "自动旋转展台" : "Auto-rotate turntable"}
              onClick={() => setAutoRotate((v) => !v)}
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-pill border px-2 text-10 font-medium shadow-sm backdrop-blur-md transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                autoRotate
                  ? "border-primary/40 bg-background/90 text-primary hover:bg-muted"
                  : "border-border/70 bg-background/80 text-muted-foreground hover:bg-muted hover:text-card-foreground",
              )}
            >
              <Sparkles aria-hidden className="h-3 w-3" />
              <span>360°</span>
            </button>

            <button
              type="button"
              data-testid="avatar-3d-emote-trigger"
              aria-label={isZh ? `触发招牌表情 ${avatar.favoriteEmote}` : `Trigger signature emote ${avatar.favoriteEmote}`}
              title={isZh ? "点击演示招牌表情动作" : "Preview signature emote"}
              onClick={triggerEmoteWave}
              className="inline-flex h-6 items-center gap-1 rounded-pill border border-border/70 bg-background/85 px-2 text-11 shadow-sm backdrop-blur-md transition-all duration-fast hover:scale-105 hover:bg-muted active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{avatar.favoriteEmote || "👋"}</span>
            </button>

            <button
              type="button"
              data-testid="avatar-3d-reset-camera"
              aria-label={isZh ? "重置 3D 视角" : "Reset 3D camera"}
              title={isZh ? "重置 3D 视角" : "Reset 3D camera"}
              onClick={resetStageCamera}
              className="inline-flex h-6 w-6 items-center justify-center rounded-pill border border-border/70 bg-background/85 text-muted-foreground shadow-sm backdrop-blur-md transition-all duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw aria-hidden className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Live Retina Nameplate Pill — positioned cleanly below top controls with zero overlap */}
        <div
          data-testid="avatar-3d-stage-nameplate"
          className="pointer-events-none absolute inset-x-3 top-10 z-10 flex justify-center"
        >
          <span className="max-w-full truncate rounded-pill border border-border/60 bg-inverse/85 px-3 py-0.5 text-11 font-medium text-inverse-foreground shadow-sm backdrop-blur-md">
            {displayName || (isZh ? "我" : "Me")}
            {avatar.badgeTitle.trim() ? ` · ${avatar.badgeTitle.trim()}` : ""}
          </span>
        </div>

        {/* WebGL Canvas Container or Fallback Vector */}
        {webglFailed ? (
          <Avatar3dFallbackVector
            avatar={avatar}
            displayName={displayName || (isZh ? "我" : "Me")}
            pose={pose}
            lighting={lighting}
            isZh={isZh}
            onRetryWebgl={() => setRetryNonce((n) => n + 1)}
          />
        ) : (
          <div ref={hostRef} data-testid="avatar-3d-webgl-canvas" className="h-full w-full flex-1" />
        )}

        {/* Single Sleek Centered Bottom Pose Bar — leaves sneakers & turntable plinth unobstructed */}
        <div className="pointer-events-none absolute inset-x-2.5 bottom-2 z-10 flex justify-center">
          <div
            className="pointer-events-auto inline-flex items-center gap-0.5 rounded-pill border border-border/70 bg-background/85 p-0.5 shadow-sm backdrop-blur-md"
            role="group"
            aria-label={isZh ? "3D 动作姿态预览" : "3D pose preview"}
          >
            {poseItems.map(({ id, zh, en, Icon }) => {
              const active = pose === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`avatar-3d-pose-${id}`}
                  aria-pressed={active}
                  onClick={() => onPoseChange(id)}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-pill px-2 text-10 font-medium transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-card-foreground",
                  )}
                >
                  <Icon aria-hidden className="h-3 w-3" />
                  <span>{isZh ? zh : en}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Camera Framing Sub-bar neatly docked below the stage */}
      <div
        className="flex items-center justify-between gap-1 rounded-control border border-border bg-muted/40 px-2 py-1"
        role="group"
        aria-label={isZh ? "镜头景别切换" : "Camera framing"}
      >
        <span className="inline-flex items-center gap-1 text-10 font-medium text-muted-foreground">
          <Camera aria-hidden className="h-3 w-3" />
          <span>{isZh ? "镜头景别" : "Framing"}</span>
        </span>
        <div className="inline-flex items-center gap-1">
          {cameraItems.map((cam) => {
            const active = cameraView === cam.id;
            return (
              <button
                key={cam.id}
                type="button"
                data-testid={`avatar-3d-cam-${cam.id}`}
                aria-pressed={active}
                onClick={() => onCameraViewChange(cam.id)}
                className={cn(
                  "inline-flex h-5 items-center rounded-control px-2 text-10 font-medium transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-background font-semibold text-card-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-background/60 hover:text-card-foreground",
                )}
              >
                {isZh ? cam.zh : cam.en}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
