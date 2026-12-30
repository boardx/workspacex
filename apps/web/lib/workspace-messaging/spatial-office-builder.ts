"use client";

import * as THREE from "three";
import { loadSand3dGlb, exportSpatialOfficeGlb } from "./sand3d-glb-io";
import type { AvatarStudioPose } from "./avatar-3d-catalog";
import { buildViewxSculptedHead, type ViewxFaceUpdater } from "@/lib/avatar-3d/viewx-head-rig";
import { createViewxEditorialMaterial } from "@/lib/avatar-3d/viewx-sculpt";
import {
  DEFAULT_AVATAR_MOTION,
  computeViewxHeadPose,
  type AvatarMotionSettings,
  type SpeechFrameSignals,
} from "@/lib/avatar-3d/viewx-speech-motion";
import type {
  AvatarConfig,
  SpatialMonitorConfig,
  SpatialOfficeConfig,
  SpatialPropPlacement,
  SpatialTemplateSpec,
} from "@repo/contracts/workspace-spatial-3d";

export { exportSpatialOfficeGlb };

export function buildProceduralProp(prop: SpatialPropPlacement): THREE.Group {
  const group = new THREE.Group();
  group.name = prop.label;
  group.position.set(prop.x, prop.y, prop.z);
  group.rotation.y = THREE.MathUtils.degToRad(prop.yawDeg);
  group.scale.setScalar(prop.scale);
  group.userData = { propId: prop.propId, kind: prop.kind, label: prop.label };

  if (prop.kind === "sand3d_glb") {
    void loadSand3dGlb(prop.sand3dAssetId ?? "sand3d-bracket").then((model) => {
      group.add(model);
    });
    return group;
  }

  const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, roughness = 0.65) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness }));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  switch (prop.kind) {
    case "plant":
      add(new THREE.CylinderGeometry(0.28, 0.22, 0.46, 14), 0xc97b54, 0, 0.23, 0);
      add(new THREE.CylinderGeometry(0.05, 0.06, 0.75, 8), 0x5c4033, 0, 0.75, 0);
      add(new THREE.DodecahedronGeometry(0.45, 1), 0x2f7d4a, 0, 1.25, 0, 0.8);
      add(new THREE.DodecahedronGeometry(0.32, 1), 0x3fa35d, 0.22, 1.5, 0.12, 0.8);
      break;
    case "standing_desk":
      add(new THREE.BoxGeometry(1.5, 0.07, 0.75), 0xb88b61, 0, 1.05, 0);
      add(new THREE.BoxGeometry(0.08, 1.05, 0.08), 0x334155, -0.62, 0.52, 0);
      add(new THREE.BoxGeometry(0.08, 1.05, 0.08), 0x334155, 0.62, 0.52, 0);
      break;
    case "acoustic_screen":
      add(new THREE.BoxGeometry(1.9, 1.65, 0.09), 0x64748b, 0, 0.9, 0, 0.9);
      add(new THREE.BoxGeometry(0.08, 0.14, 0.45), 0x1e293b, -0.7, 0.07, 0);
      add(new THREE.BoxGeometry(0.08, 0.14, 0.45), 0x1e293b, 0.7, 0.07, 0);
      break;
    case "sofa":
      add(new THREE.BoxGeometry(2.1, 0.42, 0.88), 0x6b7f7b, 0, 0.26, 0, 0.85);
      add(new THREE.BoxGeometry(2.1, 0.55, 0.2), 0x556965, 0, 0.65, -0.34, 0.85);
      add(new THREE.BoxGeometry(0.2, 0.36, 0.88), 0x556965, -0.95, 0.52, 0, 0.85);
      add(new THREE.BoxGeometry(0.2, 0.36, 0.88), 0x556965, 0.95, 0.52, 0, 0.85);
      break;
    case "coffee_bar":
      add(new THREE.BoxGeometry(2.0, 0.98, 0.75), 0x3b2f2a, 0, 0.49, 0);
      add(new THREE.BoxGeometry(2.1, 0.08, 0.84), 0xc4956a, 0, 1.01, 0);
      add(new THREE.BoxGeometry(0.42, 0.38, 0.32), 0x94a3b8, -0.45, 1.24, 0, 0.3);
      add(new THREE.CylinderGeometry(0.07, 0.06, 0.12, 12), 0xf8fafc, 0.35, 1.11, 0.1);
      break;
    case "ai_pedestal": {
      add(new THREE.CylinderGeometry(0.32, 0.42, 1.0, 20), 0x1e293b, 0, 0.5, 0, 0.35);
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 1),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.7, roughness: 0.2 }),
      );
      orb.position.set(0, 1.42, 0);
      orb.userData.spin = true;
      group.add(orb);
      break;
    }
  }
  return group;
}

function shadeHexColor(hex: THREE.ColorRepresentation, factor: number): THREE.Color {
  const c = new THREE.Color(hex);
  c.multiplyScalar(factor);
  return c;
}

function makeStudioEmoteSprite(emoji: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
    ctx.beginPath();
    ctx.arc(64, 64, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
    ctx.stroke();
    ctx.font = "56px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji || "👋", 64, 67);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.name = "studio-emote-bubble";
  sprite.scale.set(0.27, 0.27, 1);
  return sprite;
}

/**
 * Builds a ViewX-sculpted, articulated 3D Avatar shared across `/profile`,
 * `SpatialOfficeView`, `SpatialMeetingScene`, and binary `.glb` exports.
 *
 * Combines ViewX's lofted Bezier head, Surface Nets continuous 3D hairstyles,
 * dynamic lip-ribbon & gaze-sliding eyes, and half-lit editorial matte shader
 * with WorkspaceX's articulated full-body spatial limbs & tailored outfits.
 */
export function buildCustomizableAvatar(
  avatar: AvatarConfig,
  options: {
    name: string;
    speaking?: boolean;
    handRaised?: boolean;
    inProximity?: boolean;
    isAi?: boolean;
    hideNameplate?: boolean;
    showEmoteBubble?: boolean;
    omitGroundRings?: boolean;
  },
): THREE.Group {
  const root = new THREE.Group();
  root.userData.speaking = Boolean(options.speaking);
  const scaleX = avatar.archetype === "slim" ? 0.88 : avatar.archetype === "athletic" ? 1.13 : 1;
  const outfitPrimary = options.isAi ? "#0ea5e9" : avatar.outfitColor;
  const accentHex = options.isAi ? "#38bdf8" : avatar.accentColor;
  const skinHex = options.isAi ? "#e0f2fe" : avatar.skinTone;
  const trouserColor = options.isAi ? "#0f172a" : "#242c3d";

  const matCache = new Map<string, THREE.Material>();
  const getEditorialMat = (color: THREE.ColorRepresentation, flat = false): THREE.Material => {
    const hex = `#${new THREE.Color(color).getHexString()}`;
    const key = `${hex}|${flat}`;
    const hit = matCache.get(key);
    if (hit) return hit;
    const mat = createViewxEditorialMaterial(hex, { flat, roughness: 0.9 });
    matCache.set(key, mat);
    return mat;
  };

  const addPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    color: THREE.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    flat = false,
  ) => {
    const m = new THREE.Mesh(geo, getEditorialMat(color, flat));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  if (!options.omitGroundRings) {
    // Soft ground contact shadow disc
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.36 * scaleX, 28),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 }),
    );
    shadow.name = "groundShadow";
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.022, 0);
    root.add(shadow);

    // Animated 3D Voice Sound-Wave Ripple Ring
    const voiceRipple = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.56, 36),
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: options.speaking ? 0.85 : 0,
      }),
    );
    voiceRipple.name = "voiceRipple";
    voiceRipple.rotation.x = -Math.PI / 2;
    voiceRipple.position.set(0, 0.045, 0);
    root.add(voiceRipple);
  }

  // Pelvis / hip anchor
  const pelvis = addPart(root, new THREE.CapsuleGeometry(0.165 * scaleX, 0.08, 5, 12), trouserColor, 0, 0.62, 0);
  pelvis.scale.set(1.08, 0.85, 0.88);
  pelvis.name = "pelvis";

  // Articulated Hip-Pivoted Legs + Two-Tone Sculpted Sneakers
  const buildLeg = (side: -1 | 1, name: "leftLeg" | "rightLeg") => {
    const legGroup = new THREE.Group();
    legGroup.name = name;
    legGroup.position.set(side * 0.112 * scaleX, 0.58, 0);
    legGroup.userData.restY = 0.58;

    addPart(legGroup, new THREE.CapsuleGeometry(0.084, 0.21, 5, 12), trouserColor, 0, -0.15, 0);
    addPart(legGroup, new THREE.CapsuleGeometry(0.072, 0.2, 5, 12), trouserColor, 0, -0.36, 0);

    const shoeUpper = addPart(legGroup, new THREE.SphereGeometry(0.088, 14, 10), "#1e293b", 0, -0.5, 0.032);
    shoeUpper.scale.set(0.95, 0.62, 1.48);
    const sole = addPart(legGroup, new THREE.CylinderGeometry(0.086, 0.09, 0.034, 16), "#fffbf2", 0, -0.545, 0.032);
    sole.scale.set(0.95, 1, 1.48);
    const accentTab = addPart(legGroup, new THREE.BoxGeometry(0.055, 0.024, 0.045), accentHex, 0, -0.472, 0.078);
    accentTab.rotation.x = 0.32;

    root.add(legGroup);
    return legGroup;
  };
  buildLeg(-1, "leftLeg");
  buildLeg(1, "rightLeg");

  // Tailored Torso Group differentiated by 4 outfitStyle geometries
  const torsoGroup = new THREE.Group();
  torsoGroup.name = "torso";
  torsoGroup.position.set(0, 0.91, 0);
  torsoGroup.userData.restY = 0.91;
  root.add(torsoGroup);

  const mainTorso = addPart(
    torsoGroup,
    new THREE.CapsuleGeometry(0.22 * scaleX, 0.33, 8, 18),
    outfitPrimary,
    0,
    0,
    0,
  );
  mainTorso.scale.set(1, 1, 0.84);

  const darkerOutfit = shadeHexColor(outfitPrimary, 0.76);
  const lighterOutfit = shadeHexColor(outfitPrimary, 1.15);

  if (avatar.outfitStyle === "blazer") {
    const shirtBib = addPart(
      torsoGroup,
      new THREE.CylinderGeometry(0.088 * scaleX, 0.02, 0.24, 16),
      "#fffbf2",
      0,
      0.14,
      0.112,
    );
    shirtBib.scale.set(1, 1, 0.72);

    for (const s of [-1, 1] as const) {
      const lapel = addPart(
        torsoGroup,
        new THREE.CapsuleGeometry(0.028 * scaleX, 0.21, 5, 10),
        darkerOutfit,
        s * 0.074 * scaleX,
        0.115,
        0.158,
      );
      lapel.rotation.z = -s * 0.26;
      lapel.scale.set(1.15, 1, 0.55);
    }
    addPart(torsoGroup, new THREE.SphereGeometry(0.015, 10, 8), darkerOutfit, 0, -0.02, 0.184);
    addPart(torsoGroup, new THREE.SphereGeometry(0.015, 10, 8), darkerOutfit, 0, -0.09, 0.182);
    const pocketSq = addPart(
      torsoGroup,
      new THREE.BoxGeometry(0.052 * scaleX, 0.03, 0.02),
      accentHex,
      0.108 * scaleX,
      0.105,
      0.17,
    );
    pocketSq.rotation.z = 0.1;
  } else if (avatar.outfitStyle === "hoodie") {
    const hoodBack = addPart(
      torsoGroup,
      new THREE.SphereGeometry(0.165 * scaleX, 16, 12),
      darkerOutfit,
      0,
      0.27,
      -0.085,
    );
    hoodBack.scale.set(1.06, 0.74, 0.9);
    const hoodCollar = addPart(
      torsoGroup,
      new THREE.TorusGeometry(0.105 * scaleX, 0.032, 10, 22),
      lighterOutfit,
      0,
      0.275,
      0.012,
    );
    hoodCollar.rotation.x = Math.PI / 2 + 0.08;

    for (const s of [-1, 1] as const) {
      addPart(torsoGroup, new THREE.CapsuleGeometry(0.01, 0.125, 4, 8), accentHex, s * 0.048, 0.155, 0.176);
      addPart(torsoGroup, new THREE.SphereGeometry(0.014, 8, 8), "#fffbf2", s * 0.048, 0.084, 0.178);
    }
    const pocket = addPart(
      torsoGroup,
      new THREE.CapsuleGeometry(0.055, 0.13 * scaleX, 6, 12),
      darkerOutfit,
      0,
      -0.085,
      0.162,
    );
    pocket.rotation.z = Math.PI / 2;
    pocket.scale.set(1, 1, 0.55);
  } else if (avatar.outfitStyle === "sweater") {
    const crewCollar = addPart(
      torsoGroup,
      new THREE.TorusGeometry(0.094 * scaleX, 0.028, 10, 22),
      accentHex,
      0,
      0.285,
      0.014,
    );
    crewCollar.rotation.x = Math.PI / 2 + 0.05;
    const waistHem = addPart(
      torsoGroup,
      new THREE.CylinderGeometry(0.204 * scaleX, 0.192 * scaleX, 0.052, 22),
      accentHex,
      0,
      -0.185,
      0,
    );
    waistHem.scale.set(1, 1, 0.85);
    const chestBand = addPart(
      torsoGroup,
      new THREE.CylinderGeometry(0.223 * scaleX, 0.223 * scaleX, 0.038, 22),
      lighterOutfit,
      0,
      0.055,
      0,
    );
    chestBand.scale.set(1, 1, 0.85);
  } else {
    const ringer = addPart(
      torsoGroup,
      new THREE.TorusGeometry(0.092 * scaleX, 0.022, 10, 22),
      accentHex,
      0,
      0.282,
      0.015,
    );
    ringer.rotation.x = Math.PI / 2 + 0.06;
    addPart(torsoGroup, new THREE.CircleGeometry(0.036, 18), accentHex, 0.092 * scaleX, 0.11, 0.185, true);
  }

  // Articulated Shoulder-Pivoted Arms + Seamless Deltoid Cap + Clean Cuffs + Hands
  const isShortSleeve = avatar.outfitStyle === "tshirt" && !options.isAi;
  const buildArm = (side: -1 | 1, name: "leftArm" | "rightArm") => {
    const armGroup = new THREE.Group();
    armGroup.name = name;
    armGroup.position.set(side * 0.238 * scaleX, 1.145, 0.008);
    armGroup.userData.restX = side * 0.238 * scaleX;
    armGroup.userData.restY = 1.145;

    addPart(armGroup, new THREE.SphereGeometry(0.072, 14, 12), outfitPrimary, -side * 0.012, -0.015, 0);

    if (isShortSleeve) {
      addPart(armGroup, new THREE.CapsuleGeometry(0.066, 0.1, 6, 12), outfitPrimary, 0, -0.075, 0);
      const cuffRing = addPart(armGroup, new THREE.TorusGeometry(0.062, 0.011, 8, 16), accentHex, 0, -0.135, 0);
      cuffRing.rotation.x = Math.PI / 2;
      addPart(armGroup, new THREE.CapsuleGeometry(0.052, 0.15, 6, 12), skinHex, 0, -0.225, 0.008);
    } else {
      addPart(armGroup, new THREE.CapsuleGeometry(0.063, 0.21, 6, 12), outfitPrimary, 0, -0.145, 0.006);
      const cuffColor = avatar.outfitStyle === "blazer" ? "#fffbf2" : accentHex;
      const cuff = addPart(armGroup, new THREE.CylinderGeometry(0.054, 0.052, 0.036, 16), cuffColor, 0, -0.288, 0.008);
      cuff.scale.set(1, 1, 0.95);
    }

    const hand = addPart(armGroup, new THREE.SphereGeometry(0.055, 14, 10), skinHex, 0, -0.342, 0.016);
    hand.scale.set(0.92, 1.08, 0.85);
    addPart(armGroup, new THREE.SphereGeometry(0.021, 10, 8), skinHex, -side * 0.036, -0.328, 0.038);

    armGroup.rotation.z = side * 0.11;
    root.add(armGroup);
    return armGroup;
  };
  buildArm(-1, "leftArm");
  const rightArm = buildArm(1, "rightArm");
  if (options.handRaised) {
    rightArm.rotation.z = 2.65;
    rightArm.rotation.x = -0.22;
  }

  // ViewX Lofted Head + Surface Nets SDF Hair + Gaze-Sliding Irises + Dynamic Lip Ribbons
  const { headGroup } = buildViewxSculptedHead(avatar, { isAi: options.isAi });
  headGroup.position.set(0, 1.265, 0.012);
  headGroup.userData.restY = 1.265;
  root.add(headGroup);

  // Optional floating 3D emote bubble for Studio preview
  if (options.showEmoteBubble && avatar.favoriteEmote) {
    const emoteBubble = makeStudioEmoteSprite(avatar.favoriteEmote);
    emoteBubble.position.set(0.35, 1.48, 0.16);
    root.add(emoteBubble);
  }

  // Speaking or Proximity Social Ring on floor
  if (!options.omitGroundRings && (options.speaking || options.inProximity)) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.54, 32),
      new THREE.MeshBasicMaterial({
        color: options.speaking ? 0x10b981 : 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.04, 0);
    root.add(ring);
  }

  // Floating Nameplate
  if (!options.hideNameplate) {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 72;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = options.isAi
        ? "rgba(2, 132, 199, 0.9)"
        : options.speaking
          ? "rgba(16, 185, 129, 0.92)"
          : "rgba(15, 23, 42, 0.84)";
      ctx.beginPath();
      ctx.roundRect(8, 10, 304, 52, 26);
      ctx.fill();
      ctx.font = "600 22px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const prefix = options.handRaised ? "✋ " : options.speaking ? "🔊 " : "";
      const titleSuffix = avatar.badgeTitle ? ` · ${avatar.badgeTitle}` : "";
      ctx.fillText(`${prefix}${options.name}${titleSuffix}`.slice(0, 22), 160, 36);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true }));
    sprite.name = "avatar-nameplate";
    sprite.scale.set(0.98, 0.22, 1);
    sprite.position.set(0, 1.88, 0);
    root.add(sprite);
  }

  return root;
}

/**
 * Animates an articulated ViewX-sculpted avatar across Studio & Huddle poses
 * (`idle`, `wave`, `seated`, `celebrate`), driving ViewX lip-sync ribbons,
 * gaze-sliding irises, periodic blinking, and tunable motion multipliers.
 */
export function applyAvatarStudioPose(
  avatarRoot: THREE.Object3D,
  pose: AvatarStudioPose,
  elapsedSec: number,
  opts?: {
    reducedMotion?: boolean;
    handRaised?: boolean;
    motion?: AvatarMotionSettings;
    mouth?: number;
    userPitch?: number;
    speechSignals?: SpeechFrameSignals | null;
  },
): void {
  const t = opts?.reducedMotion ? 0 : elapsedSec;
  const motion = opts?.motion ?? DEFAULT_AVATAR_MOTION;
  const breathe = Math.sin(t * 2.0) * 0.011;

  const leftLeg = avatarRoot.getObjectByName("leftLeg");
  const rightLeg = avatarRoot.getObjectByName("rightLeg");
  const leftArm = avatarRoot.getObjectByName("leftArm");
  const rightArm = avatarRoot.getObjectByName("rightArm");
  const torso = avatarRoot.getObjectByName("torso");
  const pelvis = avatarRoot.getObjectByName("pelvis");
  const headGroup = avatarRoot.getObjectByName("headGroup");
  const emoteBubble = avatarRoot.getObjectByName("studio-emote-bubble");

  // Compute ViewX facial expression & head cadence (auto-cadence when avatar is speaking in huddle)
  const roomSpeakingMouth =
    opts?.mouth !== undefined
      ? opts.mouth
      : avatarRoot.userData?.speaking && !opts?.reducedMotion
        ? 0.42 * Math.pow(Math.max(0, Math.sin(t * 9.5)), 1.4)
        : 0;

  const headPose = computeViewxHeadPose(
    {
      time: t,
      seed: 0.23,
      mouth: roomSpeakingMouth,
      userPitch: opts?.userPitch ?? 0,
      signals: opts?.speechSignals ?? null,
    },
    motion,
  );

  const updateFace = headGroup?.userData?.updateViewxFace as ViewxFaceUpdater | undefined;
  if (updateFace) {
    const poseSmileBoost = pose === "celebrate" || pose === "wave" ? 0.62 : headPose.smile;
    updateFace({
      blink: opts?.reducedMotion ? 0 : headPose.blink,
      gazeX: opts?.reducedMotion ? 0 : headPose.gazeX,
      mouth: headPose.mouth,
      smile: Math.max(headPose.smile, poseSmileBoost),
    });
  }

  if (emoteBubble) {
    emoteBubble.position.y = (pose === "seated" ? 1.32 : 1.48) + Math.sin(t * 3.2) * 0.03;
  }

  const headBaseY = 1.265;

  if (pose === "seated") {
    const drop = -0.17;
    if (pelvis) pelvis.position.y = 0.62 + drop;
    if (torso) torso.position.y = 0.91 + drop + breathe * 0.5;
    if (headGroup) {
      headGroup.position.y = headBaseY + drop + breathe * 0.6;
      headGroup.rotation.set(0.03 + headPose.pitch, headPose.yaw, headPose.roll, "YXZ");
    }
    if (leftLeg) {
      leftLeg.position.y = 0.58 + drop;
      leftLeg.rotation.set(-1.12, 0, 0);
    }
    if (rightLeg) {
      rightLeg.position.y = 0.58 + drop;
      rightLeg.rotation.set(-1.12, 0, 0);
    }
    if (leftArm) {
      leftArm.position.y = 1.145 + drop;
      leftArm.rotation.set(-0.52, 0, -0.12);
    }
    if (rightArm) {
      rightArm.position.y = 1.145 + drop;
      if (opts?.handRaised) {
        rightArm.rotation.set(-0.22, 0, 2.65);
      } else {
        rightArm.rotation.set(-0.52, 0, 0.12);
      }
    }
    return;
  }

  const bounce = pose === "celebrate" ? Math.abs(Math.sin(t * 5.2)) * 0.055 : 0;
  if (pelvis) pelvis.position.y = 0.62 + bounce;
  if (torso) torso.position.y = 0.91 + breathe + bounce;
  if (leftLeg) {
    leftLeg.position.y = 0.58 + bounce;
    leftLeg.rotation.set(0, 0, 0);
  }
  if (rightLeg) {
    rightLeg.position.y = 0.58 + bounce;
    rightLeg.rotation.set(0, 0, 0);
  }

  if (pose === "wave") {
    if (headGroup) {
      headGroup.position.y = headBaseY + breathe;
      headGroup.rotation.set(-0.03 + headPose.pitch, 0.07 + headPose.yaw, -0.06 + Math.sin(t * 4.5) * 0.03, "YXZ");
    }
    if (leftArm) {
      leftArm.position.y = 1.145 + breathe;
      leftArm.rotation.set(0.06, 0, -0.12);
    }
    if (rightArm) {
      rightArm.position.y = 1.145 + breathe;
      rightArm.rotation.set(-0.25, 0, 2.48 + Math.sin(t * 6.8) * 0.28);
    }
  } else if (pose === "celebrate") {
    if (headGroup) {
      headGroup.position.y = headBaseY + breathe + bounce;
      headGroup.rotation.set(-0.06 + headPose.pitch, Math.sin(t * 5.2) * 0.1, headPose.roll, "YXZ");
    }
    if (leftArm) {
      leftArm.position.y = 1.145 + breathe + bounce;
      leftArm.rotation.set(-0.2, 0, -2.52 - Math.sin(t * 6.5) * 0.18);
    }
    if (rightArm) {
      rightArm.position.y = 1.145 + breathe + bounce;
      rightArm.rotation.set(-0.2, 0, 2.52 + Math.sin(t * 6.5) * 0.18);
    }
  } else {
    if (headGroup) {
      headGroup.position.y = headBaseY + breathe;
      headGroup.rotation.set(headPose.pitch, headPose.yaw, headPose.roll, "YXZ");
    }
    if (leftArm) {
      leftArm.position.y = 1.145 + breathe;
      leftArm.rotation.set(Math.sin(t * 1.6) * 0.03, 0, -0.11);
    }
    if (rightArm) {
      rightArm.position.y = 1.145 + breathe;
      if (opts?.handRaised) {
        rightArm.rotation.set(-0.22, 0, 2.65);
      } else {
        rightArm.rotation.set(-Math.sin(t * 1.6) * 0.03, 0, 0.11);
      }
    }
  }
}

/**
 * Computes parametric 3D wall positions for up to 6 configurable monitors
 * inside any of the 20 Steelcase office spaces.
 */
export function computeMonitorTransforms(
  tpl: SpatialTemplateSpec,
  monitors: readonly SpatialMonitorConfig[],
): { monitor: SpatialMonitorConfig; pos: [number, number, number]; ry: number; w: number; h: number }[] {
  const halfW = tpl.dimensions.width / 2;
  const halfD = tpl.dimensions.depth / 2;
  const wallZ = -halfD + 0.24;
  const enabled = monitors.filter((m) => m.enabled);
  const slots: { pos: [number, number, number]; ry: number; w: number; h: number }[] = [
    { pos: [0, 1.9, wallZ], ry: 0, w: Math.min(4.2, tpl.dimensions.width * 0.36), h: 2.05 },
    { pos: [-Math.min(3.5, halfW * 0.56), 1.88, wallZ + 0.28], ry: 0.22, w: 2.55, h: 1.4 },
    { pos: [Math.min(3.5, halfW * 0.56), 1.88, wallZ + 0.28], ry: -0.22, w: 2.55, h: 1.4 },
    { pos: [-halfW + 0.24, 1.85, -0.6], ry: Math.PI / 2, w: 2.8, h: 1.45 },
    { pos: [halfW - 0.24, 1.85, -0.6], ry: -Math.PI / 2, w: 2.8, h: 1.45 },
    { pos: [-halfW + 0.24, 1.85, 2.5], ry: Math.PI / 2, w: 2.5, h: 1.35 },
  ];
  return enabled.slice(0, slots.length).map((monitor, idx) => ({
    monitor,
    ...slots[idx]!,
  }));
}

export function buildSteelcaseArchitecture(
  scene: THREE.Scene,
  tpl: SpatialTemplateSpec,
): { seatPoints: { x: number; z: number; ry: number }[] } {
  const { width: W, depth: D, height: H } = tpl.dimensions;
  const seatPoints: { x: number; z: number; ry: number }[] = [];

  const slatMat = new THREE.MeshStandardMaterial({ color: tpl.palette.wood, roughness: 0.6 });
  const slatCount = Math.min(18, Math.floor(D * 1.4));
  for (let i = 0; i < slatCount; i++) {
    const z = -D / 2 + 0.9 + i * 0.55;
    if (z > D / 2 - 0.8) break;
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.06, H * 0.78, 0.14), slatMat);
    slat.position.set(-W / 2 + 0.14, H * 0.44, z);
    scene.add(slat);
  }

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.16,
    roughness: 0.1,
    metalness: 0.2,
  });
  const mullionMat = new THREE.MeshStandardMaterial({ color: tpl.palette.metal, roughness: 0.35, metalness: 0.6 });
  const glassWall = new THREE.Mesh(new THREE.BoxGeometry(0.06, H * 0.88, D * 0.65), glassMat);
  glassWall.position.set(W / 2 - 0.08, H * 0.44, -D * 0.12);
  scene.add(glassWall);
  for (const offsetZ of [-D * 0.44, -D * 0.12, D * 0.2]) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.09, H * 0.92, 0.09), mullionMat);
    mullion.position.set(W / 2 - 0.08, H * 0.46, offsetZ);
    scene.add(mullion);
  }

  const beamMat = new THREE.MeshStandardMaterial({ color: tpl.palette.wood, roughness: 0.7 });
  const lightStripMat = new THREE.MeshBasicMaterial({ color: 0xfff7ed });
  for (const bz of [-D * 0.25, 0.2, D * 0.28]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.12, 0.18), beamMat);
    beam.position.set(0, H - 0.15, bz);
    scene.add(beam);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.55, 0.03, 0.05), lightStripMat);
    strip.position.set(0, H - 0.22, bz);
    scene.add(strip);
  }

  const tableW = Math.min(4.2, W * 0.34);
  const tableD = Math.min(2.2, D * 0.24);
  const chairCoords = [
    { x: -tableW / 2 - 0.55, z: 0.35, ry: Math.PI / 2 },
    { x: tableW / 2 + 0.55, z: 0.35, ry: -Math.PI / 2 },
    { x: -tableW * 0.26, z: 0.35 + tableD / 2 + 0.55, ry: Math.PI },
    { x: tableW * 0.26, z: 0.35 + tableD / 2 + 0.55, ry: Math.PI },
    { x: -tableW * 0.26, z: 0.35 - tableD / 2 - 0.55, ry: 0 },
    { x: tableW * 0.26, z: 0.35 - tableD / 2 - 0.55, ry: 0 },
  ].slice(0, Math.min(6, Math.max(2, tpl.capacity)));

  const seatMat = new THREE.MeshStandardMaterial({ color: tpl.palette.accent, roughness: 0.75 });
  const frameMat = new THREE.MeshStandardMaterial({ color: tpl.palette.metal, roughness: 0.35, metalness: 0.5 });
  for (const c of chairCoords) {
    seatPoints.push(c);
    const chair = new THREE.Group();
    chair.position.set(c.x, 0, c.z);
    chair.rotation.y = c.ry;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.05, 16), frameMat);
    base.position.y = 0.03;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.42, 10), frameMat);
    stem.position.y = 0.24;
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.48), seatMat);
    cushion.position.y = 0.48;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.54, 0.07), seatMat);
    back.position.set(0, 0.78, -0.22);
    back.rotation.x = -0.1;
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.32), frameMat);
    armL.position.set(-0.27, 0.62, -0.02);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.32), frameMat);
    armR.position.set(0.27, 0.62, -0.02);
    chair.add(base, stem, cushion, back, armL, armR);
    scene.add(chair);
  }

  return { seatPoints };
}
