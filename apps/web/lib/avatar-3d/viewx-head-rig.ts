import * as THREE from "three";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import {
  VIEWX_PIVOT_Y,
  VIEWX_UNIT,
  buildConvexSection,
  buildIndexedGeometry,
  buildLoftedSolid,
  buildProjectedSurface,
  clamp01,
  createViewxEditorialMaterial,
  extractOutlines,
  getCachedViewxHairGeometry,
  viewxPoint,
  type ContourPath,
  type PortraitLayer,
} from "./viewx-sculpt";

/**
 * ViewX Sculpted 3D Head & Dynamic Facial Expression Rig (`buildViewxSculptedHead`).
 *
 * Replaces primitive SphereGeometry peg-heads with ViewX's lofted Bezier jaw contour,
 * Surface Nets continuous 3D hairstyles, surface-projected eyebrows/blush/nose,
 * gaze-sliding 3D irises + catchlights, and dynamic deforming 3D lip ribbons (`speak(mouth, smile)`).
 */

const FACE_CONTOURS: Record<AvatarConfig["archetype"], string> = {
  slim: "M-48 97Q-49 43 1 42Q50 42 50 97L47 126Q44 145 17 166Q8 172 -2 167Q-35 147 -41 130Z",
  standard: "M-50 100Q-50 43 0 42Q51 44 51 99L49 130Q46 151 18 165Q8 170 -4 166Q-36 155 -45 135Z",
  athletic: "M-51 97Q-51 44 1 43Q52 44 52 96V129Q51 146 26 162Q18 167 9 167L-3 166Q-39 151 -45 138Z",
};

const NECK_CONTOUR = "M-24 140H25L29 182Q24 198 1 198Q-24 198 -28 181Z";
const CHIN_SHADOW_CONTOUR = "M-24 144L24 144L27 175Q3 181 -25 155Z";

export interface ViewxFaceExpressionInput {
  readonly blink: number;
  readonly gazeX: number;
  readonly mouth: number;
  readonly smile: number;
}

export type ViewxFaceUpdater = (expr: ViewxFaceExpressionInput) => void;

const SHARED_SPHERE_GEO = (() => {
  const g = new THREE.SphereGeometry(1, 24, 16);
  g.userData.sharedCached = true;
  return g;
})();

function darkerShadeHex(hex: string, factor: number): string {
  const c = new THREE.Color(hex).multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

export function buildViewxSculptedHead(
  avatar: AvatarConfig,
  opts?: { isAi?: boolean },
): { headGroup: THREE.Group; updateFace: ViewxFaceUpdater } {
  const isAi = Boolean(opts?.isAi);
  const skinColor = isAi ? "#e0f2fe" : avatar.skinTone;
  const shadowSkin = darkerShadeHex(skinColor, 0.74);
  const hairColor = isAi ? "#0284c7" : avatar.hairColor;
  const inkColor = isAi ? "#0369a1" : "#181d30";
  const paperWhite = "#fffbf2";
  const accentHex = isAi ? "#38bdf8" : avatar.accentColor;

  const headGroup = new THREE.Group();
  headGroup.name = "headGroup";

  const matCache = new Map<string, THREE.Material>();
  const getMat = (color: string, flat = false, opacity = 1): THREE.Material => {
    const key = `${color}|${flat}|${opacity}`;
    const hit = matCache.get(key);
    if (hit) return hit;
    const created = createViewxEditorialMaterial(color, { flat, opacity });
    matCache.set(key, created);
    return created;
  };

  const addMesh = (
    parent: THREE.Object3D,
    name: string,
    geo: THREE.BufferGeometry,
    color: string,
    flat = false,
    opacity = 1,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, getMat(color, flat, opacity));
    m.name = name;
    parent.add(m);
    return m;
  };

  const addOval = (
    parent: THREE.Object3D,
    name: string,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    flat = false,
  ): THREE.Mesh => {
    const m = addMesh(parent, name, SHARED_SPHERE_GEO, color, flat);
    m.position.copy(viewxPoint(x, y, z));
    m.scale.set(w * VIEWX_UNIT, h * VIEWX_UNIT, d * VIEWX_UNIT);
    return m;
  };

  const addTube = (
    parent: THREE.Object3D,
    name: string,
    color: string,
    points: THREE.Vector3[],
    radiusUnits: number,
    closed = false,
    flat = false,
  ): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(points, closed);
    const geo = new THREE.TubeGeometry(
      curve,
      Math.max(12, points.length * 2),
      radiusUnits * VIEWX_UNIT,
      8,
      closed,
    );
    const line = addMesh(parent, name, geo, color, flat);
    if (!closed && points.length >= 2) {
      for (const endPt of [points[0]!, points[points.length - 1]!]) {
        const cap = addMesh(parent, `${name}Cap`, SHARED_SPHERE_GEO, color, flat);
        cap.position.copy(endPt);
        cap.scale.setScalar(radiusUnits * VIEWX_UNIT);
      }
    }
    return line;
  };

  const addDetailLayer = (
    parent: THREE.Object3D,
    name: string,
    layer: PortraitLayer,
    zAt: (x: number, y: number) => number,
    flat = true,
  ): THREE.Mesh[] => {
    return extractOutlines(layer).map((edge: ContourPath) => {
      if (!layer.width) {
        return addMesh(
          parent,
          name,
          buildProjectedSurface(edge, zAt, 2.6),
          layer.color,
          flat,
          layer.alpha ?? 1,
        );
      }
      const radius = layer.width / 2;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < edge.length; i++) {
        const prev = edge[i - 1];
        const cur = edge[i]!;
        if (prev) {
          const steps = Math.ceil(prev.distanceTo(cur) / 3);
          for (let j = 1; j < steps; j++) {
            const lerped = prev.clone().lerp(cur, j / steps);
            pts.push(viewxPoint(lerped.x, lerped.y, zAt(lerped.x, lerped.y)));
          }
        }
        pts.push(viewxPoint(cur.x, cur.y, zAt(cur.x, cur.y)));
      }
      return addTube(parent, name, layer.color, pts, radius, Boolean(edge.closed), flat);
    });
  };

  // 1. Lofted Organic Throat / Neck + Sculpted Chin Shadow
  const throatSolid = buildLoftedSolid(
    buildConvexSection({ color: skinColor, d: NECK_CONTOUR }),
    (_y, r) => 0.92 * r,
    (y) => 2 - 12 * clamp01((180 - y) / 35),
    2.2,
    36,
  );
  addMesh(headGroup, "Neck", throatSolid.shape, skinColor);
  addDetailLayer(
    headGroup,
    "ChinShadow",
    { color: shadowSkin, d: CHIN_SHADOW_CONTOUR, alpha: 0.45 },
    (x, y) => throatSolid.front(x, y) + 0.8,
    false,
  );

  // 2. Lofted Organic Bezier Face Sculpture (`power = 2.45`)
  const jawSec = buildConvexSection({ color: skinColor, d: FACE_CONTOURS[avatar.archetype] });
  const faceSolid = buildLoftedSolid(
    jawSec,
    (_y, r) => r * 1.02,
    (y) => 14 * Math.pow(clamp01((y - 116) / 50), 2),
    2.45,
    64,
  );
  addMesh(headGroup, "Face", faceSolid.shape, skinColor);
  const skinAt = faceSolid.front;
  const aboveSkin = (offset: number) => (x: number, y: number) => skinAt(x, y) + offset;

  // 3. Sculpted Left & Right Ears (+ Gold Accent Hoop Earrings on Wave / Bun)
  addOval(headGroup, "EarLeft", skinColor, -49, 112, 3, 13, 15, 10.5);
  addOval(headGroup, "EarRight", skinColor, 50, 112, 3, 13, 15, 10.5);
  if (!isAi && (avatar.hairStyle === "wave" || avatar.hairStyle === "bun") && avatar.accessory !== "headphones") {
    for (const earX of [-53, 54]) {
      const hoopOutline = extractOutlines({
        color: accentHex,
        x: earX,
        y: 126,
        rx: 6.5,
        ry: 9.5,
      })[0]!;
      const hoopPts = hoopOutline.map(({ x, y }) => viewxPoint(x, y, 11 + 0.16 * (y - 124)));
      addTube(headGroup, "EarringHoop", accentHex, hoopPts, 1.9, true, false);
    }
  }

  // 4. Continuous Surface-Nets 3D Hair Sculpture (+ Accent Bun Tie)
  if (!isAi && avatar.hairStyle !== "bald") {
    const hairGeo = getCachedViewxHairGeometry(avatar.hairStyle);
    addMesh(headGroup, "Hair", hairGeo, hairColor);
    if (avatar.hairStyle === "bun") {
      const tieRing = new THREE.Mesh(
        new THREE.TorusGeometry(19 * VIEWX_UNIT, 3.2 * VIEWX_UNIT, 10, 24),
        getMat(accentHex, false),
      );
      tieRing.position.copy(viewxPoint(0, 38, -32));
      tieRing.rotation.x = Math.PI / 2 - 0.35;
      tieRing.name = "BunAccentTie";
      headGroup.add(tieRing);
    }
  }

  // 5. Warm Editorial Cheek Blush & Surface-Fitted Eyebrows
  if (!isAi) {
    addDetailLayer(
      headGroup,
      "CheekLeft",
      { color: "#f2786d", x: -27, y: 121, rx: 8.2, ry: 6.8, alpha: 0.34 },
      aboveSkin(0.72),
      true,
    );
    addDetailLayer(
      headGroup,
      "CheekRight",
      { color: "#f2786d", x: 32, y: 121, rx: 8.2, ry: 6.8, alpha: 0.34 },
      aboveSkin(0.72),
      true,
    );
  }
  const browTint = avatar.hairStyle === "bald" ? "#334155" : hairColor;
  addDetailLayer(
    headGroup,
    "Brows",
    { color: browTint, d: "M-31 85Q-20 78 -8 84M14 84Q26 78 37 85", width: 4.1 },
    aboveSkin(1.05),
    false,
  );

  // 6. Surface-Sliding Gaze Eyes (White Sclera + Sliding Iris + Specular Glint + Upper Lash Lid)
  // Maintain backwards-compatible `eyelids` marker child for tests inspecting blink visibility
  const eyelidsMarker = new THREE.Group();
  eyelidsMarker.name = "eyelids";
  eyelidsMarker.visible = false;
  headGroup.add(eyelidsMarker);

  const eyeUpdaters = ([-19, 25] as const).map((ex, idx) => {
    const eyeY = 104;
    const pivotPt = viewxPoint(ex, eyeY, skinAt(ex, eyeY));
    const pivot = new THREE.Group();
    pivot.name = idx === 0 ? "EyeLeft" : "EyeRight";
    pivot.position.copy(pivotPt);
    headGroup.add(pivot);

    const toPivotLocal = (px: number, py: number, pz: number): THREE.Vector3 =>
      viewxPoint(px, py, pz).sub(pivotPt);

    // Sclera white almond shape
    const whiteEdge = extractOutlines({
      color: paperWhite,
      d: `M${ex - 12} ${eyeY + 1}Q${ex} ${eyeY - 14} ${ex + 12} ${eyeY}Q${ex + 2} ${eyeY + 10} ${ex - 12} ${eyeY + 1}Z`,
    })[0]!;
    const whiteGeo = buildProjectedSurface(whiteEdge, (x, y) => skinAt(x, y) + 1.2, 2.2);
    whiteGeo.translate(-pivotPt.x, -pivotPt.y, -pivotPt.z);
    addMesh(pivot, "Sclera", whiteGeo, paperWhite, true);

    // Iris projected disc whose vertices shift horizontally along the curved eyeball with `gazeX`
    const irisLayer: PortraitLayer = { color: inkColor, x: ex + 1, y: eyeY - 0.5, rx: 5.2, ry: 6.7 };
    const irisEdge = extractOutlines(irisLayer)[0]!;
    const irisGeo = buildProjectedSurface(irisEdge, (x, y) => skinAt(x, y) + 2.05, 1.8);
    irisGeo.translate(-pivotPt.x, -pivotPt.y, -pivotPt.z);
    const irisMesh = addMesh(pivot, "Iris", irisGeo, inkColor, true);

    // Crisp white catchlight glint
    const glint = addMesh(pivot, "Glint", SHARED_SPHERE_GEO, "#ffffff", true);
    glint.scale.set(1.35 * VIEWX_UNIT, 1.35 * VIEWX_UNIT, 0.8 * VIEWX_UNIT);
    glint.position.copy(toPivotLocal(ex - 1.2, eyeY - 3.6, skinAt(ex - 1.2, eyeY - 3.6) + 3.0));

    // Upper lash line tube
    const lidCurve = extractOutlines({
      color: inkColor,
      d: `M${ex - 12.5} ${eyeY + 1}Q${ex} ${eyeY - 14.5} ${ex + 12.5} ${eyeY}`,
      width: 2.6,
    })[0]!;
    const lidPts = lidCurve.map((pt) => toPivotLocal(pt.x, pt.y, skinAt(pt.x, pt.y) + 1.9));
    addTube(pivot, "UpperLid", inkColor, lidPts, 1.3, false, true);

    const posAttr = irisMesh.geometry.attributes.position as THREE.BufferAttribute;
    const restArray = Float32Array.from(posAttr.array);
    let lastGaze = Number.NaN;

    return (blink: number, gazeX: number) => {
      pivot.scale.y = Math.max(0.04, 1 - 0.96 * clamp01(blink));
      if (Math.abs(gazeX - lastGaze) < 0.004) return;
      const offsetUnits = THREE.MathUtils.clamp(gazeX, -1, 1) * 3.0;
      for (let n = 0; n < posAttr.count; n++) {
        const worldX = (restArray[n * 3]! + pivotPt.x) / VIEWX_UNIT + offsetUnits;
        const worldY = VIEWX_PIVOT_Y - (restArray[n * 3 + 1]! + pivotPt.y) / VIEWX_UNIT;
        const nextPt = toPivotLocal(worldX, worldY, skinAt(worldX, worldY) + 2.05);
        posAttr.setXYZ(n, nextPt.x, nextPt.y, nextPt.z);
      }
      posAttr.needsUpdate = true;
      const gx = ex - 1.2 + offsetUnits;
      const gy = eyeY - 3.6;
      glint.position.copy(toPivotLocal(gx, gy, skinAt(gx, gy) + 3.0));
      lastGaze = gazeX;
    };
  });

  // 7. Projecting 3D Sculpted Nose Tetrahedron
  const noseOutline = extractOutlines({ color: shadowSkin, d: "M2 99L14 125L1 128Z" })[0]!;
  const noseXYZ = noseOutline.flatMap(({ x, y }, i) =>
    viewxPoint(x, y, skinAt(x, y) + (i === 1 ? 11.5 : 1.0)).toArray(),
  );
  noseXYZ.push(...viewxPoint(7, 120, skinAt(7, 120) - 3.5).toArray());
  addMesh(headGroup, "Nose", buildIndexedGeometry(noseXYZ, [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]), shadowSkin);

  // 8. ViewX Dynamic Deforming 3D Lip Ribbons (`speak(open, smile)`)
  const smileCurve = extractOutlines({ color: inkColor, d: "M-11 138Q3 148 18 137", width: 3.4 })[0]!;
  const midPt = smileCurve[Math.floor(smileCurve.length / 2)]!;
  const midWorld = viewxPoint(midPt.x, midPt.y, 0);

  const mouthGroup = new THREE.Group();
  mouthGroup.name = "Mouth";
  mouthGroup.position.copy(midWorld);
  headGroup.add(mouthGroup);

  const ribbonIdx: number[] = [];
  for (let i = 0; i < smileCurve.length - 1; i++) {
    const a = i * 2;
    ribbonIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  const makeRibbonAttr = (name: string, color: string): THREE.BufferAttribute => {
    const geo = buildIndexedGeometry(new Array(smileCurve.length * 6).fill(0), ribbonIdx);
    const m = addMesh(mouthGroup, name, geo, color, true);
    return m.geometry.attributes.position as THREE.BufferAttribute;
  };
  const lipsAttr = makeRibbonAttr("SmileRibbon", "#582422");
  const lowerLipAttr = makeRibbonAttr("LowerLipAccent", shadowSkin);

  let lastOpen = Number.NaN;
  let lastSmile = Number.NaN;
  const updateMouth = (openIn: number, smileIn: number) => {
    const open = clamp01(openIn);
    const smile = clamp01(smileIn);
    if (Math.abs(open - lastOpen) < 0.003 && Math.abs(smile - lastSmile) < 0.003) return;
    smileCurve.forEach(({ x, y }, i) => {
      const u = i / Math.max(1, smileCurve.length - 1);
      const arch = Math.sin(Math.PI * u);
      const dx = x + (u - 0.5) * smile * 5.2;
      const center = y - 3.6 * (1 - arch) * smile;
      const half = 1.7 * Math.sqrt(Math.min(1, arch * 7));
      const top = center - half - arch * open * 3.2;
      const bottom = center + half + arch * open * 8.4;

      const writePair = (attr: THREE.BufferAttribute, k: 0 | 1, dy: number, zOff: number) => {
        const pt = viewxPoint(dx, dy, skinAt(dx, dy) + zOff).sub(midWorld);
        attr.setXYZ(2 * i + k, pt.x, pt.y, pt.z);
      };
      writePair(lipsAttr, 0, top, 2.3);
      writePair(lipsAttr, 1, bottom, 2.3);
      writePair(lowerLipAttr, 0, bottom - 0.25, 1.6);
      writePair(lowerLipAttr, 1, bottom + arch * 1.9, 1.6);
    });
    lipsAttr.needsUpdate = true;
    lowerLipAttr.needsUpdate = true;
    lastOpen = open;
    lastSmile = smile;
  };
  updateMouth(0, 0.3);

  // 9. Surface-Fitted 3D Accessories (ViewX Curved Bezier Glasses, Studio Headset, Hat, AI Spatial Visor)
  if (avatar.accessory === "glasses") {
    const lensZ = (x: number) => 61 - 0.005 * x * x;
    addDetailLayer(
      headGroup,
      "GlassesFrames",
      {
        color: "#1e293b",
        d: "M-38 104a18 18 0 1 0 36 0a18 18 0 1 0 -36 0M8 104a18 18 0 1 0 36 0a18 18 0 1 0 -36 0M-2 102Q3 99 8 102M-38 102L-50 101M44 102L52 102",
        width: 3.6,
      },
      (x) => lensZ(x),
      false,
    );
    for (const [tx, ty] of [
      [-50, 101],
      [52, 102],
    ] as const) {
      const side = Math.sign(tx);
      addTube(
        headGroup,
        "GlassesTemple",
        "#1e293b",
        [
          viewxPoint(tx, ty, lensZ(tx)),
          viewxPoint(side * 54, 100, 26),
          viewxPoint(side * 53, 100, 4),
          viewxPoint(side * 52, 106, -6),
        ],
        1.6,
        false,
        false,
      );
    }
  } else if (avatar.accessory === "vr_visor") {
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205, 0.205, 0.088, 28, 1, false, -0.96, 1.92),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.14, metalness: 0.7 }),
    );
    shield.position.copy(viewxPoint(2, 104, 8));
    const glowBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.21, 0.022, 28, 1, false, -0.78, 1.56),
      new THREE.MeshStandardMaterial({
        color: accentHex,
        emissive: accentHex,
        emissiveIntensity: 0.85,
        roughness: 0.2,
      }),
    );
    glowBar.position.copy(viewxPoint(2, 103, 8));
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.194, 0.015, 8, 26),
      getMat("#334155", false),
    );
    strap.position.copy(viewxPoint(0, 104, 2));
    strap.rotation.x = Math.PI / 2;
    headGroup.add(shield, glowBar, strap);
  } else if (avatar.accessory === "headphones") {
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(0.228, 0.021, 10, 28, Math.PI),
      getMat("#1e293b", false),
    );
    arch.position.copy(viewxPoint(0, 104, 2));
    headGroup.add(arch);
    for (const s of [-1, 1] as const) {
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.045, 20),
        getMat("#1e293b", false),
      );
      cup.rotation.z = Math.PI / 2;
      cup.position.copy(viewxPoint(s * 60, 111, 4));
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.046, 0.009, 8, 20),
        getMat(accentHex, false),
      );
      ring.rotation.y = Math.PI / 2;
      ring.position.copy(viewxPoint(s * 66, 111, 4));
      headGroup.add(cup, ring);
    }
    addTube(
      headGroup,
      "MicBoom",
      "#334155",
      [viewxPoint(-58, 120, 10), viewxPoint(-46, 134, 34), viewxPoint(-24, 140, 56)],
      2.0,
      false,
      false,
    );
    addOval(headGroup, "MicTip", accentHex, -23, 140, 57, 4.2, 4.2, 4.2);
  } else if (avatar.accessory === "hat") {
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.285, 0.295, 0.022, 28),
      getMat(avatar.outfitColor, false),
    );
    brim.position.copy(viewxPoint(0, 48, 2));
    brim.rotation.x = -0.07;
    const ribbon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.204, 0.21, 0.036, 26),
      getMat(accentHex, false),
    );
    ribbon.position.copy(viewxPoint(0, 40, 0));
    ribbon.rotation.x = -0.07;
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.178, 0.202, 0.125, 26),
      getMat(avatar.outfitColor, false),
    );
    crown.position.copy(viewxPoint(0, 22, -2));
    crown.rotation.x = -0.07;
    headGroup.add(brim, ribbon, crown);
  }

  const updateFace: ViewxFaceUpdater = ({ blink, gazeX, mouth, smile }) => {
    eyelidsMarker.visible = blink > 0.35;
    for (const moveEye of eyeUpdaters) {
      moveEye(blink, gazeX);
    }
    updateMouth(mouth, smile);
  };

  headGroup.userData.updateViewxFace = updateFace;
  return { headGroup, updateFace };
}
