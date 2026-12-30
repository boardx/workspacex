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
import { disposeViewxSafe } from "@/lib/avatar-3d/viewx-sculpt";
import {
  DEFAULT_AVATAR_MOTION,
  sampleSpeechFrame,
  type AvatarMotionSettings,
  type SpeechRhythm,
} from "@/lib/avatar-3d/viewx-speech-motion";
import type {
  AvatarStudioCameraView,
  AvatarStudioLighting,
  AvatarStudioPose,
} from "@/lib/workspace-messaging/avatar-3d-catalog";
import {
  applyAvatarStudioPose,
  buildCustomizableAvatar,
} from "@/lib/workspace-messaging/spatial-office-builder";

/**
 * ViewX-calibrated 3-point editorial lighting rigs:
 * Warm key (`0xffeada`), crisp rim (`0xfffffb`), and soft hemisphere (`0xfff7f0 / 0xe9d8d5`)
 * paired with transparent WebGL (`alpha: true`) over ViewX geometric SVG scenery.
 */
const LIGHTING_RIGS: Record<
  AvatarStudioLighting,
  {
    sceneryBg: string;
    sceneryBlob: string;
    sceneryStar: string;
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
    sceneryBg: "#e8effa",
    sceneryBlob: "#ffffff",
    sceneryStar: "#284ee8",
    pedestalTop: 0xffffff,
    pedestalBase: 0xd9e2ec,
    hemiSky: 0xfff7f0,
    hemiGround: 0xe9d8d5,
    hemiIntensity: 1.75,
    keyColor: 0xffeada,
    keyIntensity: 2.15,
    rimColor: 0xfffffb,
    rimIntensity: 2.35,
  },
  warm_sunset: {
    sceneryBg: "#2e1f27",
    sceneryBlob: "#4a303d",
    sceneryStar: "#ff9f68",
    pedestalTop: 0x45343c,
    pedestalBase: 0x2a1f26,
    hemiSky: 0xffd6ad,
    hemiGround: 0x3b2a35,
    hemiIntensity: 1.65,
    keyColor: 0xffa66e,
    keyIntensity: 2.4,
    rimColor: 0xfbcfe8,
    rimIntensity: 1.9,
  },
  neon_cyber: {
    sceneryBg: "#0d1426",
    sceneryBlob: "#192646",
    sceneryStar: "#38bdf8",
    pedestalTop: 0x1e293b,
    pedestalBase: 0x0f172a,
    hemiSky: 0x7dd3fc,
    hemiGround: 0x1e1b4b,
    hemiIntensity: 1.55,
    keyColor: 0xe0f2fe,
    keyIntensity: 2.1,
    rimColor: 0x818cf8,
    rimIntensity: 2.3,
  },
};

const CAMERA_FRAMING: Record<
  AvatarStudioCameraView,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  portrait: { pos: [0.12, 1.49, 1.38], target: [0, 1.45, 0.03] },
  studio_45: { pos: [0.88, 1.42, 3.04], target: [0, 1.0, 0] },
  full: { pos: [0, 1.28, 3.28], target: [0, 0.98, 0] },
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

/**
 * ViewX Editorial Geometric Scenery Backdrop (adapted from `viewx.us/portrait.js` `backdrop()`),
 * rendered behind the transparent `alpha: true` WebGL2 sculpture canvas.
 */
function ViewxSceneryBackdrop({
  lighting,
  accentColor,
}: {
  lighting: AvatarStudioLighting;
  accentColor: string;
}) {
  const rig = LIGHTING_RIGS[lighting];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <svg
        viewBox="0 0 360 360"
        preserveAspectRatio="xMidYMid slice"
        className="block h-full w-full"
      >
        <rect width="360" height="360" fill={rig.sceneryBg} />
        <circle cx="276" cy="118" r="122" fill={rig.sceneryBlob} opacity="0.42" />
        <path d="M0 360Q115 205 360 238V360Z" fill={rig.sceneryBlob} opacity="0.26" />
        <path
          d="M58 88Q60 104 76 106Q60 108 58 124Q56 108 40 106Q56 104 58 88Z"
          fill={rig.sceneryStar}
          opacity="0.55"
        />
        <circle cx="294" cy="192" r="6.5" fill={accentColor} opacity="0.72" />
      </svg>
    </div>
  );
}

function Avatar3dFallbackVector({
  avatar,
  displayName,
  pose,
  lighting,
  speaking,
  isZh,
  onRetryWebgl,
}: {
  avatar: AvatarConfig;
  displayName: string;
  pose: AvatarStudioPose;
  lighting: AvatarStudioLighting;
  speaking: boolean;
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
        "relative z-[1] flex h-full w-full flex-col items-center justify-center overflow-hidden p-4 select-none",
        isDarkStage ? "text-inverse-foreground" : "text-card-foreground",
      )}
    >
      <svg
        viewBox="0 0 200 220"
        className="h-56 w-52 drop-shadow-md"
        role="img"
        aria-label={isZh ? "3D Avatar 实时舞台预览" : "3D Avatar live stage preview"}
      >
        <ellipse cx="100" cy="196" rx="64" ry="14" fill={avatar.accentColor} opacity="0.28" />
        <ellipse cx="100" cy="194" rx="56" ry="11" fill="#1e293b" opacity={isDarkStage ? "0.8" : "0.18"} />

        <rect x="83" y={pose === "seated" ? "154" : "144"} width="13" height={pose === "seated" ? "28" : "42"} rx="6.5" fill="#262e3d" />
        <rect x="104" y={pose === "seated" ? "154" : "144"} width="13" height={pose === "seated" ? "28" : "42"} rx="6.5" fill="#262e3d" />
        <rect x="80" y={pose === "seated" ? "177" : "182"} width="18" height="8" rx="4" fill="#fffbf2" />
        <rect x="102" y={pose === "seated" ? "177" : "182"} width="18" height="8" rx="4" fill="#fffbf2" />

        {avatar.hairStyle === "wave" && (
          <path d="M68 62 C58 84, 60 112, 72 122 L128 122 C140 112, 142 84, 132 62 Z" fill={avatar.hairColor} />
        )}
        {avatar.hairStyle === "bob" && (
          <path d="M71 62 C64 78, 66 98, 76 104 L124 104 C134 98, 136 78, 129 62 Z" fill={avatar.hairColor} />
        )}

        <g transform={bothRaise ? "rotate(138 72 106)" : undefined}>
          <rect x={100 - bodyRx - 11} y="102" width="12" height={avatar.outfitStyle === "tshirt" ? "20" : "38"} rx="6" fill={avatar.outfitColor} />
          {avatar.outfitStyle === "tshirt" && <rect x={100 - bodyRx - 10} y="120" width="10" height="20" rx="5" fill={avatar.skinTone} />}
          <circle cx={100 - bodyRx - 5} cy="143" r="6" fill={avatar.skinTone} />
        </g>
        <g transform={waveRaise ? "rotate(-138 128 106)" : undefined}>
          <rect x={100 + bodyRx - 1} y="102" width="12" height={avatar.outfitStyle === "tshirt" ? "20" : "38"} rx="6" fill={avatar.outfitColor} />
          {avatar.outfitStyle === "tshirt" && <rect x={100 + bodyRx} y="120" width="10" height="20" rx="5" fill={avatar.skinTone} />}
          <circle cx={100 + bodyRx + 5} cy="143" r="6" fill={avatar.skinTone} />
        </g>

        <rect x={100 - bodyRx} y="96" width={bodyRx * 2} height="56" rx="18" fill={avatar.outfitColor} />
        <rect x="93" y="84" width="14" height="16" rx="6" fill={avatar.skinTone} />
        <ellipse cx="73" cy="66" rx="4.5" ry="6.5" fill={avatar.skinTone} />
        <ellipse cx="127" cy="66" rx="4.5" ry="6.5" fill={avatar.skinTone} />
        <path d="M75 62 Q75 35 100 35 Q125 35 125 62 L123 76 Q119 90 100 92 Q81 90 77 76 Z" fill={avatar.skinTone} />

        {/* ViewX Sclera + Iris + Catchlight + Dynamic Lip Ribbon */}
        <ellipse cx="90" cy="63" rx="5.2" ry="4.4" fill="#fffbf2" />
        <ellipse cx="110" cy="63" rx="5.2" ry="4.4" fill="#fffbf2" />
        <ellipse cx="90.5" cy="63" rx="2.9" ry="3.6" fill="#181d30" />
        <ellipse cx="110.5" cy="63" rx="2.9" ry="3.6" fill="#181d30" />
        <circle cx="89.5" cy="61.6" r="1.1" fill="#ffffff" />
        <circle cx="109.5" cy="61.6" r="1.1" fill="#ffffff" />
        <path d="M84 56 Q90 53 96 56" stroke={avatar.hairColor} strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <path d="M104 56 Q110 53 116 56" stroke={avatar.hairColor} strokeWidth="2.2" fill="none" strokeLinecap="round" />
        {speaking ? (
          <ellipse cx="100" cy="76" rx="5.5" ry="4.2" fill="#582422" />
        ) : (
          <path d="M93 75 Q100 81 107 75" stroke="#582422" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        )}

        {avatar.hairStyle === "short" && <path d="M74 58 C74 33, 126 33, 126 58 C118 46, 86 45, 74 58 Z" fill={avatar.hairColor} />}
        {avatar.hairStyle === "bob" && <path d="M72 64 C72 33, 128 33, 128 64 L123 52 L77 52 Z" fill={avatar.hairColor} />}
        {avatar.hairStyle === "bun" && (
          <g>
            <circle cx="100" cy="27" r="11" fill={avatar.hairColor} />
            <rect x="91" y="34" width="18" height="4" rx="2" fill={avatar.accentColor} />
            <path d="M74 58 C74 35, 126 35, 126 58 C116 46, 84 46, 74 58 Z" fill={avatar.hairColor} />
          </g>
        )}
        {avatar.hairStyle === "spiky" && (
          <path d="M74 58 L78 38 L88 45 L94 27 L102 41 L110 28 L116 44 L124 37 L126 58 C114 48, 86 48, 74 58 Z" fill={avatar.hairColor} />
        )}
        {avatar.hairStyle === "wave" && <path d="M72 60 C72 32, 128 32, 128 60 C115 45, 88 43, 72 60 Z" fill={avatar.hairColor} />}
      </svg>

      <div className="mt-1 flex items-center gap-2">
        <span className="sr-only">{displayName}</span>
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

export interface ActiveAvatarSpeech {
  readonly rhythm: SpeechRhythm;
  readonly startedAtMs: number;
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
  readonly motion?: AvatarMotionSettings;
  readonly activeSpeech?: ActiveAvatarSpeech | null;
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
  motion = DEFAULT_AVATAR_MOTION,
  activeSpeech = null,
  isZh,
  compact = false,
  className,
}: Avatar3dStageProps) {
  const hostRef = React.useRef<HTMLDivElement>(null);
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
  const motionRef = React.useRef<AvatarMotionSettings>(motion);
  motionRef.current = motion;
  const activeSpeechRef = React.useRef<ActiveAvatarSpeech | null>(activeSpeech);
  activeSpeechRef.current = activeSpeech;

  const [autoRotate, setAutoRotate] = React.useState(false);
  const autoRotateRef = React.useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const userInteractingRef = React.useRef(false);
  const keyboardPitchRef = React.useRef(0);

  const [webglFailed, setWebglFailed] = React.useState(false);
  const [retryNonce, setRetryNonce] = React.useState(0);

  const triggerEmoteWave = React.useCallback(() => {
    onPoseChange(poseRef.current === "wave" ? "celebrate" : "wave");
  }, [onPoseChange]);

  const resetStageCamera = React.useCallback(() => {
    keyboardPitchRef.current = 0;
    if (avatarHolderRef.current) {
      avatarHolderRef.current.rotation.y = 0;
    }
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (cam && ctrl) {
      const cfg = CAMERA_FRAMING[cameraView];
      transitionRef.current = {
        pos: new THREE.Vector3(...cfg.pos),
        target: new THREE.Vector3(...cfg.target),
      };
    }
  }, [cameraView]);

  // Initialize Three.js WebGL2 Studio Stage (transparent alpha over ViewX editorial scenery)
  React.useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    if (!hasWebglSupport()) {
      setWebglFailed(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      setWebglFailed(true);
      return;
    }

    setWebglFailed(false);
    const rig = LIGHTING_RIGS[lighting];
    const scene = new THREE.Scene();

    const initialFrame = CAMERA_FRAMING[cameraView];
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(...initialFrame.pos);
    cameraRef.current = camera;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.className =
      "block h-full w-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.setAttribute(
      "aria-label",
      isZh
        ? "3D Avatar 旋转舞台：可拖动旋转，也可使用左右方向键旋转、Home 键复位"
        : "3D Avatar stage: drag or use Left/Right Arrow keys to rotate, Home key to reset",
    );
    container.innerHTML = "";
    container.appendChild(canvas);

    // ViewX-style keyboard accessibility directly on the 3D canvas
    const onCanvasKeyDown = (e: KeyboardEvent) => {
      const holder = avatarHolderRef.current;
      if (!holder) return;
      if (e.key === "ArrowRight") {
        holder.rotation.y += 0.28;
      } else if (e.key === "ArrowLeft") {
        holder.rotation.y -= 0.28;
      } else if (e.key === "ArrowUp") {
        keyboardPitchRef.current = Math.max(-0.22, keyboardPitchRef.current - 0.08);
      } else if (e.key === "ArrowDown") {
        keyboardPitchRef.current = Math.min(0.22, keyboardPitchRef.current + 0.08);
      } else if (e.key === "Home") {
        holder.rotation.y = 0;
        keyboardPitchRef.current = 0;
        const cfg = CAMERA_FRAMING[cameraView];
        transitionRef.current = {
          pos: new THREE.Vector3(...cfg.pos),
          target: new THREE.Vector3(...cfg.target),
        };
      } else {
        return;
      }
      e.preventDefault();
    };
    const onCanvasDblClick = () => {
      if (avatarHolderRef.current) avatarHolderRef.current.rotation.y = 0;
      keyboardPitchRef.current = 0;
    };
    canvas.addEventListener("keydown", onCanvasKeyDown);
    canvas.addEventListener("dblclick", onCanvasDblClick);

    // Two-Tier Architectural Turntable Pedestal
    const pedestalGroup = new THREE.Group();
    const basePlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.82, 0.08, 40),
      new THREE.MeshStandardMaterial({ color: rig.pedestalBase, roughness: 0.45, metalness: 0.12 }),
    );
    basePlinth.position.y = -0.05;
    pedestalBaseRef.current = basePlinth;

    const topPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.7, 0.04, 40),
      new THREE.MeshStandardMaterial({ color: rig.pedestalTop, roughness: 0.35, metalness: 0.06 }),
    );
    topPlinth.position.y = 0.005;
    pedestalTopRef.current = topPlinth;

    const accentRing = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.695, 48),
      new THREE.MeshBasicMaterial({
        color: avatar.accentColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      }),
    );
    accentRing.rotation.x = -Math.PI / 2;
    accentRing.position.y = 0.028;
    pedestalRingRef.current = accentRing;

    pedestalGroup.add(basePlinth, topPlinth, accentRing);
    scene.add(pedestalGroup);

    // Minimalist Studio Stool for Seated Pose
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

    // ViewX 3-Point Editorial Lighting Rig (Key at (-3,5,4), Rim at (3,4,-3), Hemisphere)
    const hemi = new THREE.HemisphereLight(rig.hemiSky, rig.hemiGround, rig.hemiIntensity);
    const key = new THREE.DirectionalLight(rig.keyColor, rig.keyIntensity);
    key.position.set(-3, 5, 4);
    const rim = new THREE.DirectionalLight(rig.rimColor, rig.rimIntensity);
    rim.position.set(3, 4, -3);
    scene.add(hemi, key, rim);
    lightsRef.current = { hemi, key, rim };

    const avatarHolder = new THREE.Group();
    scene.add(avatarHolder);
    avatarHolderRef.current = avatarHolder;

    const controls = new OrbitControls(camera, canvas);
    controlsRef.current = controls;
    controls.target.set(...initialFrame.target);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.95;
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

    // ViewX IntersectionObserver power-saving pause when scrolled out of viewport
    let inViewport = true;
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([entry]) => {
            if (entry) inViewport = entry.isIntersecting;
          })
        : null;
    io?.observe(container);

    const reducedMotion =
      typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    let rafId = 0;
    let lastTime = performance.now();
    let lastRenderMs = 0;
    let smoothedMouth = 0;
    const startTime = lastTime;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (!inViewport || (typeof document !== "undefined" && document.hidden)) return;

      const speech = activeSpeechRef.current;
      const minFrameMs = userInteractingRef.current || speech || transitionRef.current ? 16 : 33;
      if (now - lastRenderMs < minFrameMs) return;
      lastRenderMs = now;

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      // ViewX envelope-smoothed lip-sync + gaze + nod signals
      const speechSignals = speech
        ? sampleSpeechFrame(speech.rhythm, (now - speech.startedAtMs) / 1000)
        : null;
      const targetMouth = speechSignals ? speechSignals.mouth : 0;
      smoothedMouth += (targetMouth - smoothedMouth) * (targetMouth > smoothedMouth ? 0.88 : 0.62);
      if (smoothedMouth < 0.008) smoothedMouth = 0;

      const currentAvatar = avatarHolder.children[0];
      if (currentAvatar) {
        applyAvatarStudioPose(currentAvatar, poseRef.current, elapsed, {
          reducedMotion,
          motion: motionRef.current,
          mouth: smoothedMouth,
          userPitch: keyboardPitchRef.current,
          speechSignals,
        });
      }
      if (stoolGroupRef.current) {
        stoolGroupRef.current.visible = poseRef.current === "seated";
      }

      if (!reducedMotion && autoRotateRef.current && !userInteractingRef.current && !speech) {
        avatarHolder.rotation.y += dt * 0.45;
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
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      io?.disconnect();
      canvas.removeEventListener("keydown", onCanvasKeyDown);
      canvas.removeEventListener("dblclick", onCanvasDblClick);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      controls.removeEventListener("start", onStartInteract);
      controls.removeEventListener("end", onEndInteract);
      controls.dispose();
      disposeViewxSafe(scene);
      renderer.dispose();
      cameraRef.current = null;
      controlsRef.current = null;
      avatarHolderRef.current = null;
      stoolGroupRef.current = null;
      lightsRef.current = null;
      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryNonce, isZh]);

  // Rebuild ViewX-sculpted 3D avatar mesh whenever draft config or displayName changes
  React.useEffect(() => {
    const holder = avatarHolderRef.current;
    if (!holder) return;
    while (holder.children.length > 0) {
      const prev = holder.children[0]!;
      holder.remove(prev);
      disposeViewxSafe(prev);
    }
    const mesh = buildCustomizableAvatar(avatar, {
      name: displayName || (isZh ? "我" : "Me"),
      hideNameplate: true,
      showEmoteBubble: true,
    });
    applyAvatarStudioPose(mesh, poseRef.current, 0, { motion: motionRef.current });
    holder.add(mesh);

    if (pedestalRingRef.current) {
      const mat = pedestalRingRef.current.material as THREE.MeshBasicMaterial;
      mat.color.set(avatar.accentColor);
    }
  }, [avatar, displayName, isZh, retryNonce]);

  // Update lighting palette in-place
  React.useEffect(() => {
    const rig = LIGHTING_RIGS[lighting];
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
    { id: "daylight", zh: "插画柔光", en: "Editorial Daylight", Icon: Sun },
    { id: "warm_sunset", zh: "暖暮工坊", en: "Warm Sunset", Icon: Sunset },
    { id: "neon_cyber", zh: "赛博霓虹", en: "Cyber Neon", Icon: Moon },
  ];

  const cameraItems: readonly { id: AvatarStudioCameraView; zh: string; en: string }[] = [
    { id: "portrait", zh: "肖像馆", en: "Portrait" },
    { id: "studio_45", zh: "45°", en: "45°" },
    { id: "full", zh: "全身", en: "Full" },
  ];

  return (
    <div className="flex flex-col gap-1.5">
      <div
        data-testid="avatar-live-preview"
        data-speaking={activeSpeech ? "true" : "false"}
        className={cn(
          "relative isolate flex flex-col overflow-hidden rounded-card border border-border shadow-sm",
          compact ? "h-72" : "h-80 md:h-96",
          className,
        )}
      >
        {/* ViewX Editorial Geometric SVG Scenery Backdrop */}
        <ViewxSceneryBackdrop lighting={lighting} accentColor={avatar.accentColor} />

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
              aria-label={isZh ? "重置正面视角" : "Reset front view"}
              title={isZh ? "重置正面视角 (Home)" : "Reset front view (Home)"}
              onClick={resetStageCamera}
              className="inline-flex h-6 w-6 items-center justify-center rounded-pill border border-border/70 bg-background/85 text-muted-foreground shadow-sm backdrop-blur-md transition-all duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw aria-hidden className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Live Retina Nameplate Pill — positioned cleanly below top controls */}
        <div
          data-testid="avatar-3d-stage-nameplate"
          className="pointer-events-none absolute inset-x-3 top-10 z-10 flex justify-center"
        >
          <span className="max-w-full truncate rounded-pill border border-border/60 bg-inverse/85 px-3 py-0.5 text-11 font-medium text-inverse-foreground shadow-sm backdrop-blur-md">
            {activeSpeech ? "🔊 " : ""}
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
            speaking={Boolean(activeSpeech)}
            isZh={isZh}
            onRetryWebgl={() => setRetryNonce((n) => n + 1)}
          />
        ) : (
          <div ref={hostRef} data-testid="avatar-3d-webgl-canvas" className="relative z-[1] h-full w-full flex-1" />
        )}

        {/* Single Centered Bottom Pose Bar */}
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

      {/* Camera Framing Sub-bar (Portrait Gallery / 45° Studio / Full Spatial) */}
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
