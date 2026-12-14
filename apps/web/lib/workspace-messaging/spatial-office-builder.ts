"use client";

import * as THREE from "three";
import { loadSand3dGlb, exportSpatialOfficeGlb } from "./sand3d-glb-io";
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
    case "ai_pedestal":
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
  return group;
}

/**
 * Builds a richly customizable 3D Avatar respecting user-configured
 * archetype, skin tone, hair style/color, outfit style/colors, and accessories.
 */
export function buildCustomizableAvatar(
  avatar: AvatarConfig,
  options: { name: string; speaking?: boolean; handRaised?: boolean; inProximity?: boolean; isAi?: boolean },
): THREE.Group {
  const root = new THREE.Group();
  const scaleX = avatar.archetype === "slim" ? 0.88 : avatar.archetype === "athletic" ? 1.12 : 1;

  const part = (geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number, emissive?: number) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: options.isAi ? 0.25 : 0.65,
      emissive: emissive ?? 0x000000,
      emissiveIntensity: emissive ? 0.45 : 0,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    root.add(m);
    return m;
  };

  // Articulated Legs (tagged for game-style walk swing & seated pose)
  const leftLeg = part(new THREE.CapsuleGeometry(0.085, 0.35, 4, 10), 0x262c3a, -0.11, 0.32, 0);
  leftLeg.name = "leftLeg";
  const rightLeg = part(new THREE.CapsuleGeometry(0.085, 0.35, 4, 10), 0x262c3a, 0.11, 0.32, 0);
  rightLeg.name = "rightLeg";

  // Torso (outfit)
  const torso = part(new THREE.CapsuleGeometry(0.22 * scaleX, 0.34, 6, 14), options.isAi ? "#0ea5e9" : avatar.outfitColor, 0, 0.92, 0, options.isAi ? 0x0284c7 : undefined);
  torso.scale.set(1, 1, 0.86);
  torso.name = "torso";

  // Accent collar / tie / hood detail
  part(new THREE.TorusGeometry(0.14 * scaleX, 0.035, 8, 18), avatar.accentColor, 0, 1.18, 0.02);

  // Articulated Arms
  const leftArm = part(new THREE.CapsuleGeometry(0.065, 0.28, 4, 10), options.isAi ? "#38bdf8" : avatar.outfitColor, -0.29 * scaleX, 0.92, 0);
  leftArm.name = "leftArm";
  const rightArm = part(new THREE.CapsuleGeometry(0.065, 0.28, 4, 10), options.isAi ? "#38bdf8" : avatar.outfitColor, 0.29 * scaleX, options.handRaised ? 1.32 : 0.92, 0.05);
  rightArm.name = "rightArm";
  if (options.handRaised) rightArm.rotation.z = -0.35;

  // Soft ground shadow disc for grounded 3D realism
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.34, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.025, 0);
  root.add(shadow);

  // Animated 3D Voice Sound-Wave Ripple Ring (pulses in render loop when speaking)
  const voiceRipple = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 0.56, 36),
    new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: options.speaking ? 0.85 : 0 }),
  );
  voiceRipple.name = "voiceRipple";
  voiceRipple.rotation.x = -Math.PI / 2;
  voiceRipple.position.set(0, 0.045, 0);
  root.add(voiceRipple);

  // Head
  part(new THREE.SphereGeometry(0.185, 22, 16), options.isAi ? "#e0f2fe" : avatar.skinTone, 0, 1.44, 0.02);

  // Hair styles
  if (!options.isAi && avatar.hairStyle !== "bald") {
    if (avatar.hairStyle === "bun") {
      part(new THREE.SphereGeometry(0.19, 18, 12, 0, Math.PI * 2, 0, 1.25), avatar.hairColor, 0, 1.47, 0.01);
      part(new THREE.SphereGeometry(0.085, 14, 10), avatar.hairColor, 0, 1.67, -0.06);
    } else if (avatar.hairStyle === "spiky") {
      part(new THREE.ConeGeometry(0.16, 0.2, 8), avatar.hairColor, 0, 1.63, 0.02);
    } else if (avatar.hairStyle === "bob" || avatar.hairStyle === "wave") {
      part(new THREE.SphereGeometry(0.205, 18, 14, 0, Math.PI * 2, 0, 1.75), avatar.hairColor, 0, 1.45, -0.01);
    } else {
      part(new THREE.SphereGeometry(0.192, 18, 12, 0, Math.PI * 2, 0, 1.18), avatar.hairColor, 0, 1.47, 0.015);
    }
  }

  // Accessories
  if (avatar.accessory === "glasses") {
    part(new THREE.BoxGeometry(0.26, 0.055, 0.04), 0x111827, 0, 1.45, 0.18);
  } else if (avatar.accessory === "vr_visor") {
    part(new THREE.BoxGeometry(0.3, 0.09, 0.08), 0x0ea5e9, 0, 1.46, 0.17, 0x0284c7);
  } else if (avatar.accessory === "headphones") {
    part(new THREE.TorusGeometry(0.21, 0.024, 8, 18, Math.PI), 0x1e293b, 0, 1.47, 0.02);
    part(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12), avatar.accentColor, -0.2, 1.44, 0.02);
    part(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12), avatar.accentColor, 0.2, 1.44, 0.02);
  } else if (avatar.accessory === "hat") {
    part(new THREE.CylinderGeometry(0.21, 0.21, 0.04, 16), avatar.accentColor, 0, 1.6, 0.02);
    part(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 16), avatar.accentColor, 0, 1.68, 0.02);
  }

  // Speaking or Proximity Social Ring on floor
  if (options.speaking || options.inProximity) {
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
  const canvas = document.createElement("canvas");
  canvas.width = 280;
  canvas.height = 68;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = options.isAi
      ? "rgba(2, 132, 199, 0.9)"
      : options.speaking
        ? "rgba(16, 185, 129, 0.92)"
        : "rgba(15, 23, 42, 0.82)";
    ctx.beginPath();
    ctx.roundRect(8, 10, 264, 48, 24);
    ctx.fill();
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const prefix = options.handRaised ? "✋ " : options.speaking ? "🔊 " : "";
    const titleSuffix = avatar.badgeTitle ? ` · ${avatar.badgeTitle}` : "";
    ctx.fillText(`${prefix}${options.name}${titleSuffix}`.slice(0, 18), 140, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.name = "avatar-nameplate";
  sprite.scale.set(1.85, 0.45, 1);
  sprite.position.set(0, 1.98, 0);
  root.add(sprite);

  return root;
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

/**
 * Builds high-detail Steelcase architectural elements (ergonomic task chairs,
 * glass curtain wall partitions with mullions, vertical acoustic timber slats,
 * and recessed ceiling beams) so every 3D space feels like an authentic, serious workplace.
 */
export function buildSteelcaseArchitecture(scene: THREE.Scene, tpl: SpatialTemplateSpec): { seatPoints: { x: number; z: number; ry: number }[] } {
  const { width: W, depth: D, height: H } = tpl.dimensions;
  const seatPoints: { x: number; z: number; ry: number }[] = [];

  // Vertical Acoustic Wood Slat Feature Wall (left wall)
  const slatMat = new THREE.MeshStandardMaterial({ color: tpl.palette.wood, roughness: 0.6 });
  const slatCount = Math.min(18, Math.floor(D * 1.4));
  for (let i = 0; i < slatCount; i++) {
    const z = -D / 2 + 0.9 + i * 0.55;
    if (z > D / 2 - 0.8) break;
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.06, H * 0.78, 0.14), slatMat);
    slat.position.set(-W / 2 + 0.14, H * 0.44, z);
    scene.add(slat);
  }

  // Architectural Glass Partition & Mullions (right perimeter accent)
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

  // Overhead Architectural Timber Beams & Warm Light Strips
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

  // Multi-part Ergonomic Steelcase Task Chairs around the central table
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
    // Pedestal base & stem
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.05, 16), frameMat);
    base.position.y = 0.03;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.42, 10), frameMat);
    stem.position.y = 0.24;
    // Contoured seat cushion
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.48), seatMat);
    cushion.position.y = 0.48;
    // Ergonomic lumbar backrest
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.54, 0.07), seatMat);
    back.position.set(0, 0.78, -0.22);
    back.rotation.x = -0.1;
    // Dual armrests
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.32), frameMat);
    armL.position.set(-0.27, 0.62, -0.02);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.32), frameMat);
    armR.position.set(0.27, 0.62, -0.02);
    chair.add(base, stem, cushion, back, armL, armR);
    scene.add(chair);
  }

  return { seatPoints };
}


