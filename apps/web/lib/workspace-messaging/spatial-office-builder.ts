"use client";

import * as THREE from "three";
import { loadSand3dGlb, exportSpatialOfficeGlb } from "./sand3d-glb-io";
import type { AvatarStudioPose } from "./avatar-3d-catalog";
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
 * Builds a richly sculpted, articulated 3D Avatar respecting user-configured
 * archetype, skin tone, facial features, 6 sculpted hairstyles, 4 tailored outfit
 * styles, outfit/accent colors, 5 detailed 3D accessories, nameplate, and emote.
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
  },
): THREE.Group {
  const root = new THREE.Group();
  const scaleX = avatar.archetype === "slim" ? 0.88 : avatar.archetype === "athletic" ? 1.13 : 1;
  const outfitPrimary = options.isAi ? "#0ea5e9" : avatar.outfitColor;
  const accentHex = options.isAi ? "#38bdf8" : avatar.accentColor;
  const skinHex = options.isAi ? "#e0f2fe" : avatar.skinTone;
  const trouserColor = options.isAi ? 0x0f172a : 0x262e3d;

  const makeMesh = (
    geo: THREE.BufferGeometry,
    color: THREE.ColorRepresentation,
    opts?: { roughness?: number; metalness?: number; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; transparent?: boolean; opacity?: number },
  ) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: opts?.roughness ?? (options.isAi ? 0.28 : 0.62),
      metalness: opts?.metalness ?? 0.06,
      emissive: opts?.emissive ?? 0x000000,
      emissiveIntensity: opts?.emissiveIntensity ?? (opts?.emissive ? 0.45 : 0),
      transparent: opts?.transparent ?? false,
      opacity: opts?.opacity ?? 1,
    });
    return new THREE.Mesh(geo, mat);
  };

  const addPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    color: THREE.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    opts?: Parameters<typeof makeMesh>[2],
  ) => {
    const m = makeMesh(geo, color, opts);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // Soft ground contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.36 * scaleX, 28),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2 }),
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

  // Pelvis / hip anchor so seated & walking leg swings connect seamlessly
  const pelvis = addPart(root, new THREE.CapsuleGeometry(0.165 * scaleX, 0.08, 5, 12), trouserColor, 0, 0.62, 0, { roughness: 0.75 });
  pelvis.scale.set(1.08, 0.85, 0.88);
  pelvis.name = "pelvis";

  // Articulated Hip-Pivoted Legs + Two-Tone Sculpted Sneakers
  const buildLeg = (side: -1 | 1, name: "leftLeg" | "rightLeg") => {
    const legGroup = new THREE.Group();
    legGroup.name = name;
    legGroup.position.set(side * 0.112 * scaleX, 0.58, 0);
    legGroup.userData.restY = 0.58;

    // Thigh + tapered lower trouser leg
    addPart(legGroup, new THREE.CapsuleGeometry(0.084, 0.21, 5, 12), trouserColor, 0, -0.15, 0, { roughness: 0.76 });
    addPart(legGroup, new THREE.CapsuleGeometry(0.072, 0.2, 5, 12), trouserColor, 0, -0.36, 0, { roughness: 0.76 });

    // Sculpted sneaker: warm ivory sole + charcoal upper + accent tongue tab
    const shoeUpper = addPart(legGroup, new THREE.SphereGeometry(0.088, 14, 10), 0x1e293b, 0, -0.5, 0.032, { roughness: 0.55 });
    shoeUpper.scale.set(0.95, 0.62, 1.48);
    const sole = addPart(legGroup, new THREE.CylinderGeometry(0.086, 0.09, 0.034, 16), 0xf8fafc, 0, -0.545, 0.032, { roughness: 0.45 });
    sole.scale.set(0.95, 1, 1.48);
    const accentTab = addPart(legGroup, new THREE.BoxGeometry(0.055, 0.024, 0.045), accentHex, 0, -0.472, 0.078, { roughness: 0.4 });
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
    options.isAi ? { emissive: 0x0284c7, emissiveIntensity: 0.4 } : { roughness: 0.62 },
  );
  mainTorso.scale.set(1, 1, 0.84);

  const darkerOutfit = shadeHexColor(outfitPrimary, 0.78);
  const lighterOutfit = shadeHexColor(outfitPrimary, 1.14);

  if (avatar.outfitStyle === "blazer") {
    // Crisp centered white dress-shirt V-bib + tailored symmetric lapels + two buttons + accent pocket square
    const shirtBib = addPart(torsoGroup, new THREE.CylinderGeometry(0.088 * scaleX, 0.02, 0.24, 16), 0xf8fafc, 0, 0.14, 0.112, { roughness: 0.45 });
    shirtBib.scale.set(1, 1, 0.72);

    for (const s of [-1, 1] as const) {
      const lapel = addPart(torsoGroup, new THREE.CapsuleGeometry(0.028 * scaleX, 0.21, 5, 10), darkerOutfit, s * 0.074 * scaleX, 0.115, 0.158, { roughness: 0.52 });
      lapel.rotation.z = -s * 0.26;
      lapel.scale.set(1.15, 1, 0.55);
    }
    addPart(torsoGroup, new THREE.SphereGeometry(0.015, 10, 8), darkerOutfit, 0, -0.02, 0.184, { metalness: 0.35, roughness: 0.35 });
    addPart(torsoGroup, new THREE.SphereGeometry(0.015, 10, 8), darkerOutfit, 0, -0.09, 0.182, { metalness: 0.35, roughness: 0.35 });
    // Accent pocket square on chest
    const pocketSq = addPart(torsoGroup, new THREE.BoxGeometry(0.052 * scaleX, 0.03, 0.02), accentHex, 0.108 * scaleX, 0.105, 0.17, { roughness: 0.4 });
    pocketSq.rotation.z = 0.1;
  } else if (avatar.outfitStyle === "hoodie") {
    // Draped 3D back hood + snug neck collar ring + twin drawstrings + front kangaroo pocket
    const hoodBack = addPart(torsoGroup, new THREE.SphereGeometry(0.165 * scaleX, 16, 12), darkerOutfit, 0, 0.27, -0.085, { roughness: 0.72 });
    hoodBack.scale.set(1.06, 0.74, 0.9);
    const hoodCollar = addPart(torsoGroup, new THREE.TorusGeometry(0.105 * scaleX, 0.032, 10, 22), lighterOutfit, 0, 0.275, 0.012, { roughness: 0.7 });
    hoodCollar.rotation.x = Math.PI / 2 + 0.08;

    for (const s of [-1, 1] as const) {
      addPart(torsoGroup, new THREE.CapsuleGeometry(0.01, 0.125, 4, 8), accentHex, s * 0.048, 0.155, 0.176, { roughness: 0.4 });
      addPart(torsoGroup, new THREE.SphereGeometry(0.014, 8, 8), 0xf8fafc, s * 0.048, 0.084, 0.178, { roughness: 0.3 });
    }
    const pocket = addPart(torsoGroup, new THREE.CapsuleGeometry(0.055, 0.13 * scaleX, 6, 12), darkerOutfit, 0, -0.085, 0.162, { roughness: 0.74 });
    pocket.rotation.z = Math.PI / 2;
    pocket.scale.set(1, 1, 0.55);
  } else if (avatar.outfitStyle === "sweater") {
    // Snug ribbed mock-neck collar around neck base + ribbed accent waist hem + subtle knit chest band
    const crewCollar = addPart(torsoGroup, new THREE.TorusGeometry(0.094 * scaleX, 0.028, 10, 22), accentHex, 0, 0.285, 0.014, { roughness: 0.76 });
    crewCollar.rotation.x = Math.PI / 2 + 0.05;
    const waistHem = addPart(torsoGroup, new THREE.CylinderGeometry(0.204 * scaleX, 0.192 * scaleX, 0.052, 22), accentHex, 0, -0.185, 0, { roughness: 0.78 });
    waistHem.scale.set(1, 1, 0.85);
    const chestBand = addPart(torsoGroup, new THREE.CylinderGeometry(0.223 * scaleX, 0.223 * scaleX, 0.038, 22), lighterOutfit, 0, 0.055, 0, { roughness: 0.76 });
    chestBand.scale.set(1, 1, 0.85);
  } else {
    // T-shirt: snug ringer crew collar + geometric chest emblem in accentColor
    const ringer = addPart(torsoGroup, new THREE.TorusGeometry(0.092 * scaleX, 0.022, 10, 22), accentHex, 0, 0.282, 0.015, { roughness: 0.58 });
    ringer.rotation.x = Math.PI / 2 + 0.06;
    addPart(torsoGroup, new THREE.CircleGeometry(0.036, 18), accentHex, 0.092 * scaleX, 0.11, 0.185, { roughness: 0.45 });
  }

  // Articulated Shoulder-Pivoted Arms + Seamless Deltoid Cap + Clean Cuffs + Hands
  const isShortSleeve = avatar.outfitStyle === "tshirt" && !options.isAi;
  const buildArm = (side: -1 | 1, name: "leftArm" | "rightArm") => {
    const armGroup = new THREE.Group();
    armGroup.name = name;
    armGroup.position.set(side * 0.238 * scaleX, 1.145, 0.008);
    armGroup.userData.restX = side * 0.238 * scaleX;
    armGroup.userData.restY = 1.145;

    // Rounded shoulder deltoid cap bridging torso & upper arm seamlessly
    addPart(armGroup, new THREE.SphereGeometry(0.072, 14, 12), outfitPrimary, -side * 0.012, -0.015, 0, { roughness: 0.62 });

    if (isShortSleeve) {
      addPart(armGroup, new THREE.CapsuleGeometry(0.066, 0.1, 6, 12), outfitPrimary, 0, -0.075, 0, { roughness: 0.62 });
      const cuffRing = addPart(armGroup, new THREE.TorusGeometry(0.062, 0.011, 8, 16), accentHex, 0, -0.135, 0, { roughness: 0.55 });
      cuffRing.rotation.x = Math.PI / 2;
      addPart(armGroup, new THREE.CapsuleGeometry(0.052, 0.15, 6, 12), skinHex, 0, -0.225, 0.008, { roughness: 0.58 });
    } else {
      addPart(armGroup, new THREE.CapsuleGeometry(0.063, 0.21, 6, 12), outfitPrimary, 0, -0.145, 0.006, { roughness: 0.64 });
      const cuffColor = avatar.outfitStyle === "blazer" ? 0xf8fafc : accentHex;
      const cuff = addPart(armGroup, new THREE.CylinderGeometry(0.054, 0.052, 0.036, 16), cuffColor, 0, -0.288, 0.008, { roughness: 0.48 });
      cuff.scale.set(1, 1, 0.95);
    }

    // Sculpted palm + subtle thumb
    const hand = addPart(armGroup, new THREE.SphereGeometry(0.055, 14, 10), skinHex, 0, -0.342, 0.016, { roughness: 0.56 });
    hand.scale.set(0.92, 1.08, 0.85);
    addPart(armGroup, new THREE.SphereGeometry(0.021, 10, 8), skinHex, -side * 0.036, -0.328, 0.038, { roughness: 0.56 });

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

  // Articulated Neck-Pivoted Head Group (Face + Hair + Accessories move naturally together!)
  const headGroup = new THREE.Group();
  headGroup.name = "headGroup";
  headGroup.position.set(0, 1.23, 0.015);
  headGroup.userData.restY = 1.23;
  root.add(headGroup);

  // Sculpted neck
  addPart(headGroup, new THREE.CylinderGeometry(0.068, 0.078, 0.12, 16), skinHex, 0, 0.045, 0, { roughness: 0.58 });

  // Head contour (slightly taller organic oval, smoothhighlight when bald)
  const headRoughness = avatar.hairStyle === "bald" ? 0.42 : 0.54;
  const headMesh = addPart(headGroup, new THREE.SphereGeometry(0.188, 26, 20), skinHex, 0, 0.215, 0.01, { roughness: headRoughness });
  headMesh.scale.set(0.98, 1.05, 0.96);

  // Left & Right Ears
  for (const s of [-1, 1] as const) {
    const ear = addPart(headGroup, new THREE.SphereGeometry(0.036, 12, 10), skinHex, s * 0.184, 0.205, 0.005, { roughness: 0.58 });
    ear.scale.set(0.55, 1.12, 0.75);
  }

  // Expressive 3D Facial Features (Eyes + Catchlights + Eyelids + Eyebrows + Nose + Smile + Blush)
  const eyeColor = options.isAi ? 0x0284c7 : 0x18181b;
  const eyelidsGroup = new THREE.Group();
  eyelidsGroup.name = "eyelids";
  eyelidsGroup.position.set(0, 0.226, 0.172);
  eyelidsGroup.scale.set(1, 0.01, 1);
  eyelidsGroup.visible = false;
  headGroup.add(eyelidsGroup);

  for (const s of [-1, 1] as const) {
    const eye = addPart(
      headGroup,
      new THREE.SphereGeometry(0.022, 14, 12),
      eyeColor,
      s * 0.066,
      0.222,
      0.174,
      options.isAi ? { emissive: 0x38bdf8, emissiveIntensity: 0.75, roughness: 0.15 } : { roughness: 0.18 },
    );
    eye.scale.set(0.92, 1.16, 0.6);

    // Specular white catchlight dot — brings 3D eyes to life immediately
    const glint = new THREE.Mesh(
      new THREE.SphereGeometry(0.0075, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    glint.position.set(s * 0.066 + 0.007, 0.231, 0.188);
    headGroup.add(glint);

    // Eyelid cap for natural periodic blink animation
    const lid = addPart(eyelidsGroup, new THREE.SphereGeometry(0.025, 10, 8), skinHex, s * 0.066, 0, 0.004, { roughness: 0.54 });
    lid.scale.set(1.05, 1.1, 0.55);

    if (!options.isAi) {
      const browColor = avatar.hairStyle === "bald" ? "#3f3f46" : avatar.hairColor;
      const brow = addPart(headGroup, new THREE.CapsuleGeometry(0.0085, 0.036, 4, 8), browColor, s * 0.067, 0.266, 0.172, { roughness: 0.65 });
      brow.rotation.z = Math.PI / 2 - s * 0.09;
      brow.rotation.y = -s * 0.22;

      // Subtle warm cheek blush
      const blush = new THREE.Mesh(
        new THREE.CircleGeometry(0.024, 14),
        new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.18 }),
      );
      blush.position.set(s * 0.102, 0.186, 0.168);
      blush.rotation.y = s * 0.36;
      headGroup.add(blush);
    }
  }

  // Sculpted nose tip
  const noseShade = shadeHexColor(skinHex, 0.93);
  const nose = addPart(headGroup, new THREE.SphereGeometry(0.019, 10, 8), noseShade, 0, 0.198, 0.192, { roughness: 0.56 });
  nose.scale.set(0.85, 1.05, 0.95);

  // Friendly 3D smile arc
  const smileColor = options.isAi ? 0x38bdf8 : shadeHexColor(skinHex, 0.62);
  const smile = addPart(headGroup, new THREE.TorusGeometry(0.032, 0.0055, 8, 18, Math.PI * 0.78), smileColor, 0, 0.168, 0.176, { roughness: 0.5 });
  smile.rotation.z = Math.PI * 1.11;
  smile.rotation.x = 0.15;

  // 6 Distinct Sculpted 3D Hairstyles
  if (!options.isAi && avatar.hairStyle !== "bald") {
    const hairMatOpts = { roughness: 0.56, metalness: 0.08 };
    if (avatar.hairStyle === "short") {
      // Crown cap + side-parted textured front fringe + clean back nape
      const cap = addPart(headGroup, new THREE.SphereGeometry(0.196, 22, 16, 0, Math.PI * 2, 0, 1.32), avatar.hairColor, 0, 0.232, 0.002, hairMatOpts);
      cap.scale.set(1, 1.04, 0.98);
      const fringe = addPart(headGroup, new THREE.CapsuleGeometry(0.044, 0.16, 6, 12), avatar.hairColor, 0.025, 0.355, 0.128, hairMatOpts);
      fringe.rotation.z = Math.PI / 2 - 0.18;
      fringe.rotation.x = 0.28;
      for (const s of [-1, 1] as const) {
        const sideburn = addPart(headGroup, new THREE.CapsuleGeometry(0.024, 0.075, 4, 8), avatar.hairColor, s * 0.174, 0.235, 0.045, hairMatOpts);
        sideburn.rotation.x = 0.15;
      }
    } else if (avatar.hairStyle === "bob") {
      // Rounded crown + chin-length framing side panels + soft curved fringe + back bob volume
      const crown = addPart(headGroup, new THREE.SphereGeometry(0.204, 22, 16, 0, Math.PI * 2, 0, 1.52), avatar.hairColor, 0, 0.232, -0.004, hairMatOpts);
      crown.scale.set(1.03, 1.04, 1);
      const bangs = addPart(headGroup, new THREE.CapsuleGeometry(0.036, 0.17, 6, 12), avatar.hairColor, 0, 0.342, 0.138, hairMatOpts);
      bangs.rotation.z = Math.PI / 2;
      bangs.rotation.x = 0.22;
      for (const s of [-1, 1] as const) {
        const panel = addPart(headGroup, new THREE.CapsuleGeometry(0.054, 0.185, 6, 12), avatar.hairColor, s * 0.162, 0.175, 0.032, hairMatOpts);
        panel.rotation.z = -s * 0.08;
        panel.scale.set(0.76, 1, 1.15);
      }
      const backBob = addPart(headGroup, new THREE.SphereGeometry(0.185, 18, 12), avatar.hairColor, 0, 0.155, -0.065, hairMatOpts);
      backBob.scale.set(1.08, 0.85, 0.82);
    } else if (avatar.hairStyle === "bun") {
      // Sleek pulled-back crown + sculpted high topknot bun + accent hair tie + side wisps
      addPart(headGroup, new THREE.SphereGeometry(0.196, 22, 16, 0, Math.PI * 2, 0, 1.35), avatar.hairColor, 0, 0.23, 0, hairMatOpts);
      const bunTie = addPart(headGroup, new THREE.TorusGeometry(0.056, 0.016, 8, 18), accentHex, 0, 0.415, -0.055, { roughness: 0.45 });
      bunTie.rotation.x = Math.PI / 2 - 0.28;
      addPart(headGroup, new THREE.SphereGeometry(0.088, 18, 14), avatar.hairColor, 0, 0.468, -0.072, hairMatOpts);
      for (const s of [-1, 1] as const) {
        const wisp = addPart(headGroup, new THREE.CapsuleGeometry(0.022, 0.08, 4, 8), avatar.hairColor, s * 0.155, 0.27, 0.095, hairMatOpts);
        wisp.rotation.z = s * 0.35;
      }
    } else if (avatar.hairStyle === "spiky") {
      // Base fade cap + 6 multi-angled sculpted tufts fanning dynamically across the crown
      addPart(headGroup, new THREE.SphereGeometry(0.193, 20, 14, 0, Math.PI * 2, 0, 1.24), avatar.hairColor, 0, 0.23, 0, hairMatOpts);
      const tufts = [
        { x: 0, y: 0.43, z: 0.07, rx: 0.35, rz: 0, h: 0.15 },
        { x: -0.068, y: 0.415, z: 0.05, rx: 0.28, rz: 0.38, h: 0.14 },
        { x: 0.068, y: 0.415, z: 0.05, rx: 0.28, rz: -0.38, h: 0.14 },
        { x: 0, y: 0.435, z: -0.02, rx: -0.1, rz: 0.06, h: 0.155 },
        { x: -0.088, y: 0.39, z: -0.03, rx: -0.15, rz: 0.55, h: 0.13 },
        { x: 0.088, y: 0.39, z: -0.03, rx: -0.15, rz: -0.55, h: 0.13 },
      ];
      for (const t of tufts) {
        const spike = addPart(headGroup, new THREE.ConeGeometry(0.054, t.h, 7), avatar.hairColor, t.x, t.y, t.z, hairMatOpts);
        spike.rotation.set(t.rx, 0, t.rz);
      }
    } else if (avatar.hairStyle === "wave") {
      // Voluminous side-parted crown + cascading wavy locks over shoulders & down the back
      const crown = addPart(headGroup, new THREE.SphereGeometry(0.206, 22, 16, 0, Math.PI * 2, 0, 1.5), avatar.hairColor, 0, 0.235, -0.005, hairMatOpts);
      crown.scale.set(1.05, 1.05, 1.02);
      const sweep = addPart(headGroup, new THREE.CapsuleGeometry(0.05, 0.17, 6, 12), avatar.hairColor, -0.035, 0.348, 0.13, hairMatOpts);
      sweep.rotation.z = Math.PI / 2 + 0.24;
      sweep.rotation.x = 0.22;

      // Flowing back cascade
      for (const yOff of [0.16, 0.06, -0.04]) {
        const waveBack = addPart(headGroup, new THREE.SphereGeometry(0.165, 16, 12), avatar.hairColor, 0, yOff, -0.085, hairMatOpts);
        waveBack.scale.set(1.16, 0.65, 0.72);
      }
      // Left & right shoulder-draping wavy locks
      for (const s of [-1, 1] as const) {
        addPart(headGroup, new THREE.SphereGeometry(0.072, 12, 10), avatar.hairColor, s * 0.168, 0.17, 0.032, hairMatOpts);
        addPart(headGroup, new THREE.SphereGeometry(0.066, 12, 10), avatar.hairColor, s * 0.175, 0.075, 0.052, hairMatOpts);
        addPart(headGroup, new THREE.SphereGeometry(0.056, 12, 10), avatar.hairColor, s * 0.162, -0.01, 0.072, hairMatOpts);
      }
    }
  }

  // 5 Detailed 3D Accessories
  if (avatar.accessory === "glasses") {
    const frameColor = 0x1e293b;
    for (const s of [-1, 1] as const) {
      const rim = addPart(headGroup, new THREE.TorusGeometry(0.048, 0.0085, 8, 20), frameColor, s * 0.068, 0.224, 0.184, { metalness: 0.55, roughness: 0.28 });
      rim.scale.set(1.12, 0.92, 1);
      addPart(headGroup, new THREE.CircleGeometry(0.044, 16), 0xbae6fd, s * 0.068, 0.224, 0.183, {
        transparent: true,
        opacity: 0.22,
        roughness: 0.1,
      });
      const temple = addPart(headGroup, new THREE.BoxGeometry(0.01, 0.012, 0.15), frameColor, s * 0.128, 0.228, 0.105, { metalness: 0.5, roughness: 0.3 });
      temple.rotation.y = s * 0.14;
    }
    addPart(headGroup, new THREE.BoxGeometry(0.036, 0.01, 0.012), frameColor, 0, 0.228, 0.186, { metalness: 0.55, roughness: 0.28 });
  } else if (avatar.accessory === "vr_visor") {
    // Sleek spatial-computing wraparound glass shield + accent emissive bar + side strap
    const shield = addPart(
      headGroup,
      new THREE.CylinderGeometry(0.198, 0.198, 0.088, 24, 1, false, -0.95, 1.9),
      0x0f172a,
      0,
      0.228,
      0.018,
      { roughness: 0.12, metalness: 0.72 },
    );
    shield.scale.set(1.01, 1, 1.03);
    addPart(
      headGroup,
      new THREE.CylinderGeometry(0.203, 0.203, 0.022, 24, 1, false, -0.78, 1.56),
      accentHex,
      0,
      0.232,
      0.02,
      { emissive: accentHex, emissiveIntensity: 0.75, roughness: 0.18 },
    );
    const strap = addPart(headGroup, new THREE.TorusGeometry(0.19, 0.016, 8, 24), 0x334155, 0, 0.228, 0.005, { roughness: 0.65 });
    strap.rotation.x = Math.PI / 2;
  } else if (avatar.accessory === "headphones") {
    // Padded headband arch + cushioned earcups with accent outer ring + studio mic boom
    addPart(headGroup, new THREE.TorusGeometry(0.212, 0.02, 10, 24, Math.PI), 0x1e293b, 0, 0.235, 0.008, { roughness: 0.45, metalness: 0.35 });
    for (const s of [-1, 1] as const) {
      const cup = addPart(headGroup, new THREE.CylinderGeometry(0.058, 0.058, 0.044, 18), 0x1e293b, s * 0.206, 0.212, 0.01, { roughness: 0.4, metalness: 0.3 });
      cup.rotation.z = Math.PI / 2;
      const ring = addPart(headGroup, new THREE.TorusGeometry(0.044, 0.009, 8, 18), accentHex, s * 0.228, 0.212, 0.01, { roughness: 0.35 });
      ring.rotation.y = Math.PI / 2;
    }
    const boom = addPart(headGroup, new THREE.CapsuleGeometry(0.007, 0.11, 4, 8), 0x334155, -0.17, 0.165, 0.095, { metalness: 0.5, roughness: 0.3 });
    boom.rotation.x = Math.PI / 3;
    boom.rotation.z = -0.35;
    addPart(headGroup, new THREE.SphereGeometry(0.014, 10, 8), accentHex, -0.13, 0.145, 0.155, { roughness: 0.5 });
  } else if (avatar.accessory === "hat") {
    // Sculpted studio brimmed hat / cap with outfit crown & accent ribbon band
    const brim = addPart(headGroup, new THREE.CylinderGeometry(0.265, 0.275, 0.022, 24), outfitPrimary, 0, 0.355, 0.015, { roughness: 0.62 });
    brim.rotation.x = -0.08;
    const ribbon = addPart(headGroup, new THREE.CylinderGeometry(0.188, 0.194, 0.036, 22), accentHex, 0, 0.38, 0.008, { roughness: 0.48 });
    ribbon.rotation.x = -0.08;
    const crown = addPart(headGroup, new THREE.CylinderGeometry(0.162, 0.186, 0.125, 22), outfitPrimary, 0, 0.44, 0.002, { roughness: 0.62 });
    crown.rotation.x = -0.08;
  }

  // Optional floating 3D emote bubble for Studio preview (positioned beside shoulder away from top HUD)
  if (options.showEmoteBubble && avatar.favoriteEmote) {
    const emoteBubble = makeStudioEmoteSprite(avatar.favoriteEmote);
    emoteBubble.position.set(0.35, 1.48, 0.16);
    root.add(emoteBubble);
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
    sprite.position.set(0, 1.84, 0);
    root.add(sprite);
  }

  return root;
}

/**
 * Animates an articulated avatar built by `buildCustomizableAvatar` across
 * the 4 Studio & Huddle poses (`idle`, `wave`, `seated`, `celebrate`),
 * including subtle chest breathing, periodic eye blinking, and floating emote bobbing.
 */
export function applyAvatarStudioPose(
  avatarRoot: THREE.Object3D,
  pose: AvatarStudioPose,
  elapsedSec: number,
  opts?: { reducedMotion?: boolean; handRaised?: boolean },
): void {
  const t = opts?.reducedMotion ? 0 : elapsedSec;
  const breathe = Math.sin(t * 2.1) * 0.012;

  const leftLeg = avatarRoot.getObjectByName("leftLeg");
  const rightLeg = avatarRoot.getObjectByName("rightLeg");
  const leftArm = avatarRoot.getObjectByName("leftArm");
  const rightArm = avatarRoot.getObjectByName("rightArm");
  const torso = avatarRoot.getObjectByName("torso");
  const pelvis = avatarRoot.getObjectByName("pelvis");
  const headGroup = avatarRoot.getObjectByName("headGroup");
  const eyelids = avatarRoot.getObjectByName("eyelids");
  const emoteBubble = avatarRoot.getObjectByName("studio-emote-bubble");

  // Periodic natural eye blink every ~3.8s
  if (eyelids) {
    const cycle = t % 3.8;
    const blinking = !opts?.reducedMotion && cycle > 3.62 && cycle < 3.78;
    eyelids.visible = blinking;
    eyelids.scale.set(1, blinking ? 1 : 0.01, 1);
  }

  if (emoteBubble) {
    emoteBubble.position.y = (pose === "seated" ? 1.32 : 1.48) + Math.sin(t * 3.2) * 0.03;
  }

  if (pose === "seated") {
    const drop = -0.17;
    if (pelvis) pelvis.position.y = 0.62 + drop;
    if (torso) torso.position.y = 0.91 + drop + breathe * 0.5;
    if (headGroup) {
      headGroup.position.y = 1.23 + drop + breathe * 0.6;
      headGroup.rotation.set(0.04, Math.sin(t * 0.9) * 0.05, 0);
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
      leftArm.position.y = 1.13 + drop;
      leftArm.rotation.set(-0.52, 0, -0.12);
    }
    if (rightArm) {
      rightArm.position.y = 1.13 + drop;
      if (opts?.handRaised) {
        rightArm.rotation.set(-0.22, 0, 2.65);
      } else {
        rightArm.rotation.set(-0.52, 0, 0.12);
      }
    }
    return;
  }

  // Standing base offsets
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
      headGroup.position.y = 1.23 + breathe;
      headGroup.rotation.set(-0.04, 0.08, -0.07 + Math.sin(t * 4.5) * 0.03);
    }
    if (leftArm) {
      leftArm.position.y = 1.13 + breathe;
      leftArm.rotation.set(0.06, 0, -0.12);
    }
    if (rightArm) {
      rightArm.position.y = 1.13 + breathe;
      rightArm.rotation.set(-0.25, 0, 2.48 + Math.sin(t * 6.8) * 0.28);
    }
  } else if (pose === "celebrate") {
    if (headGroup) {
      headGroup.position.y = 1.23 + breathe + bounce;
      headGroup.rotation.set(-0.08, Math.sin(t * 5.2) * 0.1, 0);
    }
    if (leftArm) {
      leftArm.position.y = 1.13 + breathe + bounce;
      leftArm.rotation.set(-0.2, 0, -2.52 - Math.sin(t * 6.5) * 0.18);
    }
    if (rightArm) {
      rightArm.position.y = 1.13 + breathe + bounce;
      rightArm.rotation.set(-0.2, 0, 2.52 + Math.sin(t * 6.5) * 0.18);
    }
  } else {
    // Idle natural breathing & subtle look-around
    if (headGroup) {
      headGroup.position.y = 1.23 + breathe;
      headGroup.rotation.set(Math.sin(t * 1.1) * 0.025, Math.sin(t * 0.75) * 0.06, 0);
    }
    if (leftArm) {
      leftArm.position.y = 1.13 + breathe;
      leftArm.rotation.set(Math.sin(t * 1.6) * 0.03, 0, -0.09);
    }
    if (rightArm) {
      rightArm.position.y = 1.13 + breathe;
      if (opts?.handRaised) {
        rightArm.rotation.set(-0.22, 0, 2.65);
      } else {
        rightArm.rotation.set(-Math.sin(t * 1.6) * 0.03, 0, 0.09);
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
