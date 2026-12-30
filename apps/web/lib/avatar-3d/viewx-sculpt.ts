import * as THREE from "three";

/**
 * ViewX 3D Portrait Sculpting Primitives (adapted & typed from viewx.us/avatar/{curves,sculpt,hair}.js).
 *
 * Architectural principles reused from ViewX:
 * 1. Author silhouettes in 2D editorial portrait space (y-down, pivot at neck y=151) and convert
 *    to Y-up meter coordinates only at the mesh vertex boundary (`VIEWX_UNIT = 0.00365`).
 * 2. Loft convex face/neck contours into smooth superellipsoids (`solid`, power=2.45) and expose
 *    `front(x, y)` so eyes, brows, blush, lips, and collars project onto the exact 3D skin curvature.
 * 3. Sculpt hairstyles as continuous smooth-normaled 3D volumes via Signed Distance Fields + Surface Nets
 *    (`buildSurfaceNetsHair`), cached by hairstyle ID so runtime rebuilds are O(1).
 * 4. Render with ViewX's half-lit editorial matte shader (`color * 0.48 + emissive * 0.52, roughness 0.92`)
 *    so skin and fabric palettes remain luminous and readable at all 360° angles without harsh CG shadows.
 */

export const VIEWX_UNIT = 0.00365;
export const VIEWX_PIVOT_Y = 151;

export interface ContourPath extends Array<THREE.Vector2> {
  closed?: boolean;
}

export type PortraitLayer =
  | { readonly color: string; readonly d: string; readonly width?: number; readonly alpha?: number }
  | {
      readonly color: string;
      readonly x: number;
      readonly y: number;
      readonly rx: number;
      readonly ry: number;
      readonly width?: number;
      readonly alpha?: number;
    };

export const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** Converts portrait coordinates (x, y-down relative to neck pivot y=151, z-depth) to local Y-up meters. */
export function viewxPoint(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x * VIEWX_UNIT, (VIEWX_PIVOT_Y - y) * VIEWX_UNIT, z * VIEWX_UNIT);
}

function sampleSvgArc(
  points: ContourPath,
  rxIn: number,
  ryIn: number,
  rotation: number,
  large: number,
  sweep: number,
  end: THREE.Vector2,
): void {
  if (rotation !== 0) {
    points.push(end);
    return;
  }
  const start = points[points.length - 1];
  if (!start || start.equals(end)) return;
  if (!rxIn || !ryIn) {
    points.push(end);
    return;
  }
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  const dx = (start.x - end.x) / (2 * rx);
  const dy = (start.y - end.y) / (2 * ry);
  const lengthSq = dx * dx + dy * dy;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / lengthSq - 1));
  const cx = (start.x + end.x) / 2 + rx * k * dy;
  const cy = (start.y + end.y) / 2 - ry * k * dx;
  const scale = Math.sqrt(Math.max(1, lengthSq));
  rx *= scale;
  ry *= scale;
  const angle = (p: THREE.Vector2) => Math.atan2((p.y - cy) / ry, (p.x - cx) / rx);
  const from = angle(start);
  let span = angle(end) - from;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  const steps = Math.ceil((Math.abs(span) * 20) / Math.PI);
  for (let i = 1; i < steps; i++) {
    const t = from + (span * i) / steps;
    points.push(new THREE.Vector2(cx + rx * Math.cos(t), cy + ry * Math.sin(t)));
  }
  points.push(end);
}

/** Parses SVG path strings (M, L, H, h, V, Q, C, A, a, Z) without requiring a browser DOM. */
export function parseContours(d: string): ContourPath[] {
  const tokens = d.match(/[A-Za-z]|[-+]?(?:\d*\.)?\d+(?:[eE][-+]?\d+)?/g) ?? [];
  const result: ContourPath[] = [];
  let i = 0;
  let points: ContourPath | undefined;

  const num = (): number => {
    const n = Number(tokens[i++]);
    if (!Number.isFinite(n)) throw new Error("Invalid ViewX contour coordinate");
    return n;
  };
  const pair = (): THREE.Vector2 => new THREE.Vector2(num(), num());

  while (i < tokens.length) {
    const cmd = tokens[i++];
    const start = points?.[points.length - 1];
    switch (cmd) {
      case "M": {
        points = [pair()] as ContourPath;
        points.closed = false;
        result.push(points);
        break;
      }
      case "L":
        points?.push(pair());
        break;
      case "H":
        if (start) points?.push(new THREE.Vector2(num(), start.y));
        break;
      case "h":
        if (start) points?.push(new THREE.Vector2(start.x + num(), start.y));
        break;
      case "V":
        if (start) points?.push(new THREE.Vector2(start.x, num()));
        break;
      case "Q":
        if (start) {
          points?.push(...new THREE.QuadraticBezierCurve(start, pair(), pair()).getPoints(14).slice(1));
        }
        break;
      case "C":
        if (start) {
          points?.push(...new THREE.CubicBezierCurve(start, pair(), pair(), pair()).getPoints(18).slice(1));
        }
        break;
      case "A":
      case "a": {
        const rx = num();
        const ry = num();
        const rot = num();
        const large = num();
        const sweep = num();
        const end = pair();
        if (cmd === "a" && start) end.add(start);
        if (points) sampleSvgArc(points, rx, ry, rot, large, sweep, end);
        break;
      }
      case "Z":
        if (points) points.closed = true;
        break;
      default:
        throw new Error(`Unsupported contour command: ${String(cmd)}`);
    }
  }

  for (const path of result) {
    const last = path[path.length - 1];
    if (path.length > 1 && last && path[0]!.equals(last)) {
      path.pop();
      path.closed = true;
    }
  }
  return result;
}

export function extractOutlines(layer: PortraitLayer): ContourPath[] {
  if ("d" in layer) return parseContours(layer.d);
  const pts = new THREE.EllipseCurve(layer.x, layer.y, layer.rx, layer.ry)
    .getPoints(36)
    .slice(0, -1) as ContourPath;
  pts.closed = true;
  return [pts];
}

export function buildIndexedGeometry(positions: number[], indices: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

export interface ConvexSection {
  readonly span: (y: number) => [centerX: number, halfWidth: number];
  readonly top: number;
  readonly bottom: number;
}

export function buildConvexSection(layer: PortraitLayer): ConvexSection {
  const edge = extractOutlines(layer)[0]!;
  const ys = edge.map((p) => p.y);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const count = Math.max(1, Math.ceil(bottom - top));
  const rows: [number, number][] = Array.from({ length: count + 1 }, (_, idx) => {
    const y = THREE.MathUtils.lerp(top, bottom, idx / count);
    const hits: number[] = [];
    edge.forEach((a, k) => {
      const b = edge[(k + 1) % edge.length]!;
      if (y < Math.min(a.y, b.y) - 1e-6 || y > Math.max(a.y, b.y) + 1e-6) return;
      if (a.y === b.y) hits.push(a.x, b.x);
      else hits.push(THREE.MathUtils.lerp(a.x, b.x, (y - a.y) / (b.y - a.y)));
    });
    const l = hits.length ? Math.min(...hits) : 0;
    const r = hits.length ? Math.max(...hits) : 1;
    return [(l + r) / 2, Math.max(0.01, (r - l) / 2)];
  });

  const span = (y: number): [number, number] => {
    const t = clamp01((y - top) / Math.max(1e-4, bottom - top)) * count;
    const idx = Math.min(count - 1, Math.floor(t));
    const a = rows[idx]!;
    const b = rows[idx + 1]!;
    return [
      THREE.MathUtils.lerp(a[0], b[0], t - idx),
      THREE.MathUtils.lerp(a[1], b[1], t - idx),
    ];
  };
  return { span, top, bottom };
}

export interface LoftedSolid {
  readonly front: (x: number, y: number) => number;
  readonly shape: THREE.BufferGeometry;
}

/** Lofts a 2D convex silhouette into a smooth 3D superellipsoid with surface query `front(x, y)`. */
export function buildLoftedSolid(
  sec: ConvexSection,
  depthFn: (y: number, rx: number) => number,
  centerFn: (y: number) => number = () => 0,
  power = 2.4,
  sides = 64,
): LoftedSolid {
  const profile = (n: number): number => Math.pow(clamp01(1 - Math.pow(Math.abs(n), power)), 1 / power);

  const front = (x: number, y: number): number => {
    const [cx, rx] = sec.span(y);
    return centerFn(y) + depthFn(y, rx) * profile((x - cx) / Math.max(0.01, rx));
  };

  const steps = Math.max(8, Math.ceil((sec.bottom - sec.top) / 2.4));
  const xyz: number[] = [];
  const idx: number[] = [];

  for (let j = 0; j <= steps; j++) {
    const y = THREE.MathUtils.lerp(sec.top, sec.bottom, j / steps);
    const [cx, rx] = sec.span(y);
    for (let i = 0; i < sides; i++) {
      const t = (i * 2 * Math.PI) / sides;
      const n = Math.sin(t);
      const z = centerFn(y) + Math.sign(Math.cos(t)) * depthFn(y, rx) * profile(n);
      const pt = viewxPoint(cx + rx * n, y, z);
      xyz.push(pt.x, pt.y, pt.z);

      const a = j * sides + i;
      const b = j * sides + ((i + 1) % sides);
      if (j > 0) {
        idx.push(a, b, b - sides, a, b - sides, a - sides);
      }
      if (i > 0 && i < sides - 1) {
        if (j === 0) idx.push(0, i, i + 1);
        if (j === steps) idx.push(j * sides, b, a);
      }
    }
  }

  return { front, shape: buildIndexedGeometry(xyz, idx) };
}

/** Tessellates a closed 2D outline onto a curved 3D depth field `front(x, y)` without external textures. */
export function buildProjectedSurface(
  edge: ContourPath,
  front: (x: number, y: number) => number,
  step = 3.2,
): THREE.BufferGeometry {
  const xyz: number[] = [];
  const idx: number[] = [];
  const lookup = new Map<string, number>();

  const vertex = (x: number, y: number): number => {
    const key = `${Math.round(x * 1e3)},${Math.round(y * 1e3)}`;
    const existing = lookup.get(key);
    if (existing !== undefined) return existing;
    const id = xyz.length / 3;
    const pt = viewxPoint(x, y, front(x, y));
    xyz.push(pt.x, pt.y, pt.z);
    lookup.set(key, id);
    return id;
  };

  const lines: { min: number; max: number; at: (y: number) => number }[] = [];
  const rows = [...new Set(edge.map((p) => p.y))].sort((a, b) => a - b);
  edge.forEach((a, i) => {
    const b = edge[(i + 1) % edge.length]!;
    if (a.y !== b.y) {
      lines.push({
        min: Math.min(a.y, b.y),
        max: Math.max(a.y, b.y),
        at: (y: number) => a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y),
      });
    }
  });

  const quad = (a: number, b: number, c: number, d: number) => {
    if (a !== b && b !== c && c !== a) idx.push(a, b, c);
    if (a !== c && c !== d && d !== a) idx.push(a, c, d);
  };

  for (let i = 1; i < rows.length; i++) {
    const low = rows[i - 1]!;
    const high = rows[i]!;
    if (high - low < 1e-5) continue;
    const mid = (low + high) / 2;
    const hits = lines.filter((l) => l.min < mid && l.max > mid).sort((a, b) => a.at(mid) - b.at(mid));
    const n = Math.max(1, Math.ceil((high - low) / step));
    for (let k = 0; k + 1 < hits.length; k += 2) {
      const l = hits[k]!;
      const r = hits[k + 1]!;
      for (let j = 0; j < n; j++) {
        const y0 = THREE.MathUtils.lerp(low, high, j / n);
        const y1 = THREE.MathUtils.lerp(low, high, (j + 1) / n);
        const a = l.at(y0);
        const b = r.at(y0);
        const c = l.at(y1);
        const d = r.at(y1);
        const cols = Math.max(1, Math.ceil(Math.max(b - a, d - c) / step));
        let u = vertex(a, y0);
        let v = vertex(c, y1);
        for (let m = 1; m <= cols; m++) {
          const u1 = vertex(THREE.MathUtils.lerp(a, b, m / cols), y0);
          const v1 = vertex(THREE.MathUtils.lerp(c, d, m / cols), y1);
          quad(u, v, v1, u1);
          u = u1;
          v = v1;
        }
      }
    }
  }
  return buildIndexedGeometry(xyz, idx);
}

// ─── ViewX SDF + Surface Nets Continuous 3D Hair Sculptor ───────────────────

function signedPolygonDistance(edge: ContourPath, x: number, y: number): number {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = edge.length - 1; i < edge.length; j = i++) {
    const a = edge[j]!;
    const b = edge[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (a.y > y !== b.y > y && x < a.x + (dx * (y - a.y)) / dy) inside = !inside;
    const t = clamp01(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1));
    const vx = x - a.x - dx * t;
    const vy = y - a.y - dy * t;
    best = Math.min(best, vx * vx + vy * vy);
  }
  return (inside ? 1 : -1) * Math.sqrt(best);
}

function smoothMaxBlend(a: number, b: number, r: number): number {
  const h = Math.max(r - Math.abs(a - b), 0);
  return Math.max(a, b) + (h * h) / (4 * r);
}

function surfaceNetsContourMesh(
  field: Float32Array,
  nx: number,
  ny: number,
  nz: number,
  at: (gx: number, gy: number, gz: number) => THREE.Vector3,
): THREE.BufferGeometry {
  const xyz: number[] = [];
  const indices: number[] = [];
  const ids = new Int32Array(field.length);
  const step = [1, nx, nx * ny] as const;
  const corners: number[] = [];
  for (let i = 0; i < 8; i++) corners.push((i & 1) + ((i >> 1) & 1) * nx + ((i >> 2) & 1) * nx * ny);
  const edges: [number, 0 | 1 | 2][] = [];
  for (let i = 0; i < 8; i++) {
    for (const axis of [0, 1, 2] as const) {
      if (!(i & (1 << axis))) edges.push([i, axis]);
    }
  }

  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) {
      for (let x = 0; x < nx - 1; x++) {
        const k = (z * ny + y) * nx + x;
        const inside = field[k]! > 0;
        let c = 1;
        while (c < 8 && field[k + corners[c]!]! > 0 === inside) c++;
        if (c === 8) continue;

        const sum: [number, number, number] = [0, 0, 0];
        let n = 0;
        for (const [ci, axis] of edges) {
          const a = k + corners[ci]!;
          const b = a + step[axis];
          const va = field[a]!;
          const vb = field[b]!;
          if (va > 0 === vb > 0) continue;
          sum[0] += ci & 1;
          sum[1] += (ci >> 1) & 1;
          sum[2] += ci >> 2;
          sum[axis] += va / (va - vb);
          n++;
        }
        const v = (ids[k] = xyz.length / 3);
        const pt = at(x + sum[0] / n, y + sum[1] / n, z + sum[2] / n);
        xyz.push(pt.x, pt.y, pt.z);

        for (const axis of [0, 1, 2] as const) {
          if (field[k + step[axis]]! > 0 === inside) continue;
          const u = step[((axis + 1) % 3) as 0 | 1 | 2];
          const w = step[((axis + 2) % 3) as 0 | 1 | 2];
          const a = ids[k - u]!;
          const b = ids[k - u - w]!;
          const d = ids[k - w]!;
          if (inside) indices.push(v, d, b, v, b, a);
          else indices.push(v, a, b, v, b, d);
        }
      }
    }
  }
  return buildIndexedGeometry(xyz, indices);
}

/** ViewX front/back hair silhouettes mapped directly to WorkspaceX's 5 sculpted non-bald hairStyles. */
const VIEWX_HAIR_SILHOUETTES: Record<
  "short" | "bob" | "bun" | "spiky" | "wave",
  { readonly back: string; readonly front: string; readonly isLong: boolean; readonly hasBun: boolean; readonly tipFlare: boolean }
> = {
  short: {
    back: "M-55 106C-68 41 -25 23 14 29Q67 34 54 111Z",
    front: "M-51 113Q-70 70 -45 48C-27 27 11 28 32 42Q62 45 51 107L47 100Q47 71 26 64Q5 61 -10 64Q-35 63 -38 79L-44 111Z",
    isLong: false,
    hasBun: false,
    tipFlare: false,
  },
  spiky: {
    back: "M-59 116Q-78 104 -63 82Q-83 48 -53 45Q-42 13 -22 23Q-3 2 15 21Q53 9 50 37Q83 36 62 73Q78 105 50 113Z",
    front: "M-52 110Q-63 97 -58 72Q-72 59 -52 46Q-51 29 -27 30Q-16 13 -1 25Q21 12 29 30Q55 23 53 49Q68 61 55 77L49 107L44 81Q32 80 31 66Q17 84 6 73Q-11 87 -22 70Q-43 76 -42 95L-47 111Z",
    isLong: false,
    hasBun: false,
    tipFlare: false,
  },
  bob: {
    back: "M-74 166Q-78 24 -8 24Q56 20 63 102L72 158Z",
    front: "M-58 118Q-73 44 -15 30Q63 18 57 116L46 132L42 79L17 81L12 68L12 82L-22 81L-19 71L-26 81L-39 81Q-47 95 -42 135Q-53 128 -58 118Z",
    isLong: true,
    hasBun: false,
    tipFlare: false,
  },
  bun: {
    back: "M-56 112Q-63 70 -39 51A22 22 0 1 1 2 42Q66 34 54 109L35 147L-38 139Z",
    front: "M-52 109C-76 60 -43 30 2 32Q70 28 51 106L48 90Q32 75 26 51Q14 71 -19 75Q-44 85 -42 115Q-49 102 -44 93Q-52 98 -52 109Z",
    isLong: false,
    hasBun: true,
    tipFlare: false,
  },
  wave: {
    back: "M-86 190C-54 152 -102 20 0 21Q72 17 62 109Q57 165 92 173Q79 201 9 208Z",
    front: "M-56 111Q-65 46 -23 33Q-7 21 13 27Q66 25 56 101L64 155Q65 174 50 189L46 178Q60 148 44 88Q21 79 19 54Q-4 94 -40 94C-49 137 -31 160 -54 194L-62 190Z",
    isLong: true,
    hasBun: false,
    tipFlare: true,
  },
};

const HAIR_GEOMETRY_CACHE = new Map<string, THREE.BufferGeometry>();

export function getCachedViewxHairGeometry(
  style: "short" | "bob" | "bun" | "spiky" | "wave",
): THREE.BufferGeometry {
  const cached = HAIR_GEOMETRY_CACHE.get(style);
  if (cached) return cached;

  const spec = VIEWX_HAIR_SILHOUETTES[style];
  const fringe = parseContours(spec.front)[0]!;
  const rear = parseContours(spec.back)[0]!;
  const stepSize = 3.2;
  const nx = Math.ceil(205 / stepSize) + 1;
  const ny = Math.ceil((spec.isLong ? 225 : 178) / stepSize) + 1;
  const nz = Math.ceil(158 / stepSize) + 1;
  const field = new Float32Array(nx * ny * nz);
  const X = (i: number) => stepSize * i - 102.5;
  const Y = (j: number) => stepSize * j - 6;
  const Z = (k: number) => stepSize * k - 80;

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = X(i);
      const y = Y(j);
      const df = signedPolygonDistance(fringe, x, y);
      const db = Math.min(signedPolygonDistance(rear, x, y), spec.hasBun ? y - 43 : Infinity);
      const hood = 1 - Math.pow(x / 67, 2) - Math.pow((y - 96) / 82, 2);
      const fore = 8 + 55 * Math.sqrt(Math.max(0, hood));
      const ends = clamp01((y - 98) / 55);
      const rearDepth =
        11 + Math.sqrt(Math.max(0, 54 * 54 * hood) + Math.pow(spec.isLong ? 43 : 23, 2) * ends * ends);
      const side = clamp01((Math.abs(x) - 26) / 29);
      const top = clamp01((82 - y) / 48);
      const start = fore * (1 - Math.max(side, top)) * 0.56 - 8;
      const tip = spec.tipFlare ? clamp01((y - 98) / 34) : 0;
      const drop = spec.isLong ? ends * 19 : 0;
      const cap = 1 - Math.pow(x / 51, 2) - Math.pow((y - 94) / 59, 2);
      const crown = 1 - Math.pow(x / 54, 2) - Math.pow((y - 75) / 44, 2);

      for (let k = 0; k < nz; k++) {
        const z = Z(k);
        const fringeEnd = fore + tip * 19;
        const round = top * Math.pow((z - 17) / 13, 2);
        const frontVol = -smoothMaxBlend(-df + round, Math.max(z - fringeEnd, start - z), 9);
        const behindVol = -smoothMaxBlend(-db + Math.pow((z + 21) / 16, 2), Math.max(-rearDepth - z, z - 5 + drop), 13);
        const nape = smoothMaxBlend(
          26 * (cap - Math.pow((z + 16) / 48, 2)),
          24 * (crown - Math.pow((z + 11) / 51, 2)),
          4,
        );
        let volume = smoothMaxBlend(smoothMaxBlend(frontVol, behindVol, 6), nape, 7);
        if (spec.hasBun) {
          volume = smoothMaxBlend(volume, 23 - Math.hypot(x, y - 28, z + 34), 6);
        }
        field[(k * ny + j) * nx + i] = volume;
      }
    }
  }

  const geo = surfaceNetsContourMesh(field, nx, ny, nz, (gx, gy, gz) => viewxPoint(X(gx), Y(gy), Z(gz)));
  geo.userData.sharedCached = true;
  HAIR_GEOMETRY_CACHE.set(style, geo);
  return geo;
}

/**
 * ViewX's signature half-lit editorial matte shader:
 * `color = tint * 0.48` + `emissive = tint * 0.52` + `roughness = 0.92`
 * keeps skin tones, hair, and fabrics luminous and readable in 360° shadows.
 */
export function createViewxEditorialMaterial(
  color: THREE.ColorRepresentation,
  opts?: { flat?: boolean; roughness?: number; metalness?: number; opacity?: number },
): THREE.Material {
  const tint = new THREE.Color(color);
  const transparent = opts?.opacity !== undefined && opts.opacity < 1;
  if (opts?.flat) {
    return new THREE.MeshBasicMaterial({
      color: tint,
      side: THREE.DoubleSide,
      transparent,
      opacity: opts?.opacity ?? 1,
    });
  }
  return new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide,
    color: tint.clone().multiplyScalar(0.48),
    emissive: tint,
    emissiveIntensity: 0.52,
    roughness: opts?.roughness ?? 0.92,
    metalness: opts?.metalness ?? 0.02,
    transparent,
    opacity: opts?.opacity ?? 1,
  });
}

/** Safely disposes an Object3D tree without destroying cached template geometries. */
export function disposeViewxSafe(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.sharedCached) {
      mesh.geometry.dispose();
    }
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
