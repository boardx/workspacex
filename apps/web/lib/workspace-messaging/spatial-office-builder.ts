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

  // Legs
  part(new THREE.CapsuleGeometry(0.085, 0.35, 4, 10), 0x262c3a, -0.11, 0.32, 0);
  part(new THREE.CapsuleGeometry(0.085, 0.35, 4, 10), 0x262c3a, 0.11, 0.32, 0);

  // Torso (outfit)
  const torso = part(new THREE.CapsuleGeometry(0.22 * scaleX, 0.34, 6, 14), options.isAi ? "#0ea5e9" : avatar.outfitColor, 0, 0.92, 0, options.isAi ? 0x0284c7 : undefined);
  torso.scale.set(1, 1, 0.86);

  // Accent collar / tie / hood detail
  part(new THREE.TorusGeometry(0.14 * scaleX, 0.035, 8, 18), avatar.accentColor, 0, 1.18, 0.02);

  // Arms
  part(new THREE.CapsuleGeometry(0.065, 0.28, 4, 10), options.isAi ? "#38bdf8" : avatar.outfitColor, -0.29 * scaleX, 0.92, 0);
  const rightArm = part(new THREE.CapsuleGeometry(0.065, 0.28, 4, 10), options.isAi ? "#38bdf8" : avatar.outfitColor, 0.29 * scaleX, options.handRaised ? 1.32 : 0.92, 0.05);
  if (options.handRaised) rightArm.rotation.z = -0.35;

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


