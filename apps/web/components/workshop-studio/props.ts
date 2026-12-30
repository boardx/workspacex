// Local space is in metres. The footprint is centred on the origin, facing +Z.
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const { PI, cos, sin } = Math;
const up = new THREE.Vector3(0, 1, 0);
const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const radial = (angle: number, radius: number, y: number) => point(sin(angle) * radius, y, cos(angle) * radius);

const finishes = {
  matte: { roughness: 0.88 },
  ceramic: { roughness: 0.38 },
  metal: { roughness: 0.44, metalness: 0.32 },
  foliage: { roughness: 0.76, side: THREE.DoubleSide },
  screen: {},
};

type Finish = keyof typeof finishes;
type Vector = THREE.Vector3;

// Tint before batching. All parts are indexed and carry the same attributes,
// including the curved leaves. The scene owns the resulting meshes and materials.
class Model {
  private readonly batches = new Map<Finish, THREE.BufferGeometry[]>();

  add(geometry: THREE.BufferGeometry, color: number, finish: Finish = "matte") {
    const tint = new THREE.Color(color);
    const count = geometry.getAttribute("position").count;
    const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    geometry.setAttribute("color", colors);
    const batch = this.batches.get(finish);
    if (batch) batch.push(geometry);
    else this.batches.set(finish, [geometry]);
    return geometry;
  }

  rod(from: Vector, to: Vector, base: number, tip: number, color: number, sides = 8) {
    const axis = to.clone().sub(from);
    const centre = from.clone().lerp(to, 0.5);
    const cylinder = new THREE.CylinderGeometry(tip, base, axis.length(), sides);
    cylinder.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
    this.add(cylinder.translate(centre.x, centre.y, centre.z), color);
  }

  box(w: number, h: number, d: number, r: number, color: number, finish: Finish = "matte") {
    const geometry = r ? mergeVertices(new RoundedBoxGeometry(w, h, d, 1, r)) : new THREE.BoxGeometry(w, h, d);
    return this.add(geometry, color, finish);
  }

  // Smooth superellipsoids give the cushions a slight crown all the way
  // across their faces. Preserve the smooth normal at each duplicated seam.
  cushion(w: number, h: number, d: number, color: number, roundness = 0.36) {
    const geometry = new THREE.SphereGeometry(1, 24, 14);
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const n = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      position.setXYZ(
        i,
        (power(x, roundness) * w) / 2,
        (power(y, roundness) * h) / 2,
        (power(z, roundness) * d) / 2,
      );
      n.set(power(x, 2 - roundness) / w, power(y, 2 - roundness) / h, power(z, 2 - roundness) / d).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
    return this.add(geometry, color);
  }

  finish(name: string) {
    const group = new THREE.Group();
    group.name = name;
    for (const [finish, parts] of this.batches) {
      const geometry = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      const options = { vertexColors: true, ...finishes[finish] };
      const material =
        finish === "screen"
          ? new THREE.MeshBasicMaterial({ vertexColors: true })
          : new THREE.MeshStandardMaterial(options);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name + "-" + finish;
      mesh.castShadow = mesh.receiveShadow = finish !== "screen";
      group.add(mesh);
    }
    return group;
  }
}

function power(value: number, exponent: number) {
  return Math.abs(value) < 1e-6 ? 0 : Math.sign(value) * Math.abs(value) ** exponent;
}

function lathe(profile: [number, number][], sides = 28) {
  return new THREE.LatheGeometry(
    profile.map(([radius, y]) => new THREE.Vector2(radius, y)),
    sides,
  );
}

function taperedLeg(model: Model, base: Vector, top: Vector, size: number) {
  const ankle = base.clone().lerp(top, 0.045);
  model.rod(base, ankle, size * 0.67, size * 0.69, 0x634736, 10);
  model.rod(ankle, top, size * 0.72, size, 0xc08d5e, 10);
}

export function makeChair(): THREE.Group {
  const model = new Model();
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      taperedLeg(model, point(x * 0.209, 0.0037, z * 0.211), point(x * 0.155, 0.377, z * 0.147), 0.025);
    }
    model.rod(point(x * 0.165, 0.362, -0.145), point(x * 0.16, 0.565, -0.198), 0.017, 0.015, 0xb98655);
  }
  model.cushion(0.45, 0.046, 0.425, 0xae7a4d).translate(0, 0.363, 0.008);
  model.cushion(0.518, 0.101, 0.504, 0xf6ecd9, 0.49).translate(0, 0.4095, 0.028);
  // Wrap the shoulders of the upholstered back around the sitter.
  const back = model.cushion(0.54, 0.384, 0.094, 0xf0e3cd, 0.55);
  const p = back.getAttribute("position"),
    n = back.getAttribute("normal");
  const normal = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      wrap = (x / 0.27) ** 2;
    p.setXYZ(i, x, p.getY(i) - 0.054 * wrap, p.getZ(i) + 0.135 * wrap);
    normal
      .set(n.getX(i) + ((0.108 * n.getY(i) - 0.27 * n.getZ(i)) * x) / 0.27 ** 2, n.getY(i), n.getZ(i))
      .normalize();
    n.setXYZ(i, normal.x, normal.y, normal.z);
  }
  back.rotateX(-0.14).translate(0, 0.65, -0.219);
  return model.finish("chair");
}

export function makeSofa(): THREE.Group {
  const model = new Model();
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      taperedLeg(model, point(x * 1.11, 0.0078, z * 0.34), point(x * 1.073, 0.174, z * 0.32), 0.043);
    }
  }
  model.box(2.34, 0.056, 0.807, 0.021, 0x9f704b).translate(0, 0.158, 0);
  model.cushion(2.5, 0.165, 0.916, 0x819987, 0.27).translate(0, 0.236, 0);
  model.cushion(2.45, 0.656, 0.192, 0x8da591, 0.32).translate(0, 0.565, -0.374);
  for (const side of [-1, 1]) {
    model.cushion(0.24, 0.463, 0.921, 0x99b29c, 0.39).translate(1.14 * side, 0.428, -0.003);
    model.cushion(1.012, 0.177, 0.762, 0xaac0aa, 0.32).translate(0.507 * side, 0.3715, 0.089);
    model
      .cushion(1.028, 0.553, 0.249, 0xa3bca6, 0.38)
      .rotateX(-0.157)
      .translate(0.516 * side, 0.659, -0.221);
  }
  model
    .cushion(0.423, 0.426, 0.166, 0xd58061, 0.56)
    .rotateZ(0.23)
    .rotateY(-0.19)
    .rotateX(-0.244)
    .translate(-0.784, 0.64, 0.044);
  model
    .cushion(0.453, 0.382, 0.171, 0xf4deb8, 0.54)
    .rotateZ(-0.188)
    .rotateY(0.217)
    .rotateX(-0.249)
    .translate(0.767, 0.623, 0.023);
  return model.finish("sofa");
}

export function makeLaptop(): THREE.Group {
  const model = new Model();
  model.box(0.38, 0.013, 0.248, 0.006, 0xb6bdbe, "metal").translate(0, 0.0065, 0);
  model.box(0.3, 0.001, 0.112, 0, 0x666e72).translate(0, 0.0133, -0.042);
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 14; col++) {
      model.box(0.0186, 0.002, 0.018, 0, 0x30363b).translate((col - 6.5) * 0.021, 0.014, row * 0.021 - 0.084);
    }
  }
  model.box(0.119, 0.0015, 0.078, 0, 0x969fa3, "metal").translate(0, 0.013, 0.065);
  model.rod(point(-0.153, 0.014, -0.113), point(0.153, 0.014, -0.113), 0.006, 0.006, 0x505862);
  const tilt = (g: THREE.BufferGeometry) => g.rotateX(-0.21).translate(0, 0.013, -0.113);
  tilt(model.box(0.38, 0.227, 0.009, 0.004, 0x7a8488, "metal").translate(0, 0.114, 0));
  const pixel = (x: number, y: number, w: number, h: number, color: number, layer = 2) => {
    tilt(model.add(new THREE.PlaneGeometry(w, h), color, "screen").translate(x, y, 0.005 + layer * 0.0006));
  };
  pixel(0, 0.114, 0.376, 0.223, 0x20262b, 0);
  pixel(0, 0.114, 0.356, 0.201, 0xe8eee9, 1);
  pixel(-0.151, 0.114, 0.054, 0.201, 0x20534d);
  pixel(-0.055, 0.189, 0.095, 0.009, 0x395758);
  pixel(0.036, 0.189, 0.064, 0.009, 0xa6bdb7);
  [0.042, 0.074, 0.059, 0.091, 0.084, 0.113, 0.122].forEach((height, i) => {
    pixel(i * 0.04 - 0.092, 0.038 + height / 2, 0.025, height, i === 4 ? 0xdb7952 : 0x4a9181);
  });
  return model.finish("laptop");
}

export function makeMug(color: number): THREE.Group {
  const model = new Model();
  model.add(
    lathe([
      [0, 0],
      [0.031, 0],
      [0.037, 0.003],
      [0.041, 0.009],
      [0.044, 0.026],
      [0.045, 0.086],
      [0.044, 0.088],
      [0.041, 0.088],
      [0.04, 0.086],
      [0.039, 0.064],
    ]),
    color,
    "ceramic",
  );
  model.add(
    new THREE.TorusGeometry(0.025, 0.0057, 8, 15, PI).rotateZ(-PI / 2).translate(0.043, 0.046, 0),
    color,
    "ceramic",
  );
  model.add(new THREE.CircleGeometry(0.041, 28).rotateX(-PI / 2).translate(0, 0.076, 0), 0x482816, "ceramic");
  model.add(
    new THREE.RingGeometry(0.0365, 0.04, 28).rotateX(-PI / 2).translate(0, 0.0762, 0),
    0xb77d46,
    "ceramic",
  );
  return model.finish("mug");
}

type PlantKind = "tree" | "leaf" | "trailing";
const lobeProfile = [0.42, 0.84, 0.97, 1, 0.985, 0.89];

function planter(model: Model, width: number, height: number, color: number) {
  model.add(
    lathe([
      [0, 0],
      [0.68, 0],
      [0.7, 0.022],
      [0.82, 0.05],
      [0.9, 0.124],
      [0.94, 0.28],
      [1, 0.953],
      [0.994, 0.985],
      [0.971, 1],
      [0.918, 1],
      [0.889, 0.974],
      [0.877, 0.83],
    ]).scale(width / 2, height, width / 2),
    color,
    "ceramic",
  );
  model.add(
    new THREE.CircleGeometry(width * 0.444, 28).rotateX(-PI / 2).translate(0, height * 0.9, 0),
    0x624835,
  );
}

// Profile each blade around a bowed, folded midrib. More segments are only
// needed on the larger, split leaves of the floor plant.
function blade(
  model: Model,
  start: Vector,
  angle: number,
  reach: number,
  rise: number,
  width: number,
  bow: number,
  color: number,
  kind: PlantKind,
) {
  const split = kind === "leaf";
  const steps = split ? 28 : kind === "tree" ? 3 : 6;
  const sides = split ? [-1, -0.02, 0, 0.02, 1] : [-1, 0, 1];
  const g = new THREE.PlaneGeometry(1, 1, sides.length - 1, steps);
  const p = g.getAttribute("position");
  const c = model.add(g, color, "foliage").getAttribute("color");
  for (let row = 0; row <= steps; row++) {
    const t = row / steps;
    const arc = sin(t * PI);
    const profile = Math.max(0.006, arc ** (kind === "tree" ? 0.8 : 0.56));
    const broad = kind === "tree" ? 1 : 1.26 - t * 0.77;
    const tilt = 0.28 + sin(angle * 3.5 + t * 2) * 0.46;
    sides.forEach((side, column) => {
      const i = row * sides.length + column;
      const margin = split && Math.abs(side) === 1;
      const lobe = (row + (side === 1 ? 1 : 0)) % 6;
      const cut = margin && row > 4 && row < 20 ? (lobeProfile[lobe] ?? 1) : 1;
      const offset = side * width * 0.5 * profile * broad * cut;
      const forward = reach * t + (margin ? Math.abs(offset) * (t - 0.25) * 0.64 : 0);
      p.setXYZ(
        i,
        start.x + sin(angle) * forward + cos(angle) * offset,
        start.y + rise * t + bow * arc + tilt * offset - Math.abs(offset) * 0.28,
        start.z + cos(angle) * forward - sin(angle) * offset,
      );
      const light = (0.66 + t * 0.42) * (side === 0 ? (split ? 2.2 : 1.17) : 0.93);
      c.setXYZ(i, c.getX(i) * light, c.getY(i) * light, c.getZ(i) * light);
    });
  }
  g.computeVertexNormals();
}

function oliveTree(model: Model) {
  planter(model, 0.407, 0.374, 0xf0e6d6);
  const trunk = new THREE.CatmullRomCurve3([
    point(0, 0.325, 0),
    point(0.018, 0.578, 0.009),
    point(-0.021, 0.855, -0.021),
    point(0.032, 1.18, 0.007),
    point(0.016, 1.403, -0.013),
    point(-0.012, 1.587, 0.028),
  ]);
  for (let i = 0; i < 12; i++) {
    model.rod(
      trunk.getPoint(i / 12),
      trunk.getPoint((i + 1) / 12),
      0.026 - 0.00168 * i,
      0.026 - 0.00168 * (i + 1),
      0x806142,
    );
  }
  // Phyllotaxis keeps the crown open without randomizing on every remount.
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const angle = i * 2.4 + 1.2;
    const root = trunk.getPoint(0.24 + 0.676 * t);
    const extent = 0.365 + sin(t * PI) * 0.095 - t ** 3 * 0.305;
    const elbow = root.clone().add(radial(angle - 0.15, extent * 0.46, 0.114));
    const end = radial(angle, extent, root.y + 0.23 - t * 0.056);
    model.rod(root, elbow, 0.012 - t * 0.005, 0.007, 0x8c6944, 6);
    model.rod(elbow, end, 0.007, 0.0036, 0x8c6944, 6);
    for (let j = 0; j < 4; j++) {
      const origin = elbow.clone().lerp(end, 0.19 + j * 0.26);
      const direction = angle + 1.02 * (j % 2 ? 1 : -1) + j * 0.28;
      const tip = origin.clone().add(radial(direction, 0.098, 0.082 + 0.052 * sin(i + j * 4)));
      model.rod(origin, tip, 0.0035, 0.0013, 0x84683e, 5);
      for (let k = 0; k < 9; k++) {
        const azimuth = direction + k * 2.4;
        const start = origin.clone().lerp(tip, 0.17 + 0.102 * k);
        const green = sin(i * 15 + j * 7 + k * 9);
        const color = green < -0.5 ? 0x4a6c42 : green > 0.58 ? 0x94a761 : 0x6f8b4b;
        blade(
          model,
          start,
          azimuth,
          0.082 + 0.022 * sin(k * 5 + i),
          0.013 + 0.049 * green,
          0.034 + green * 0.006,
          0.014,
          color,
          "tree",
        );
      }
    }
  }
}

function broadLeaves(model: Model) {
  planter(model, 0.276, 0.239, 0xe8dcc7);
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const a = i * 2.4 + 0.32;
    const base = radial(a, 0.04 * (1 - t), 0.21);
    const crown = radial(a, 0.144 - 0.089 * t, 0.404 + t * 0.26);
    const joint = base.clone().lerp(crown, 0.59);
    joint.y += 0.036;
    model.rod(base, joint, 0.006, 0.0043, 0x537138, 6);
    model.rod(joint, crown, 0.0043, 0.0037, 0x627d47, 6);
    const color = i % 3 === 0 ? 0x326543 : i % 3 === 1 ? 0x4a8550 : 0x729755;
    blade(
      model,
      crown,
      a,
      0.173 + 0.056 * t,
      -0.116 + t ** 2 * 0.24,
      0.18 + sin(a) * 0.035,
      0.085,
      color,
      "leaf",
    );
  }
}

function trailingVines(model: Model) {
  planter(model, 0.165, 0.137, 0xd18967);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const top = radial(a, 0.019, 0.124);
    const end = radial(a, 0.058, 0.176 + 0.024 * cos(a * 3));
    model.rod(top, end, 0.0024, 0.0018, 0x63834c, 5);
    blade(model, end, a, 0.072, 0.042 * sin(i * 4), 0.064, 0.035, i % 2 ? 0x8ba44a : 0x518257, "trailing");
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.034;
    const drop = 0.423 - Math.abs(i) * 0.118 + sin(i * 3.8) * 0.076;
    const vine = new THREE.CatmullRomCurve3([
      point(0, 0.123, 0.024),
      point(x * 0.8, 0.163, 0.076),
      point(x, 0.105, 0.126),
      point(x + 0.017, 0.039 - drop * 0.46, 0.134),
      point(x - 0.011, -drop, 0.132),
    ]);
    const steps = Math.ceil((0.14 + drop) / 0.041);
    model.add(new THREE.TubeGeometry(vine, steps + 3, 0.0018, 4, false), 0x6e8c46);
    for (let j = 0; j <= steps; j++) {
      const a = (j % 2 ? 1 : -1) * (0.94 + 0.5 * sin(j * 5 + i));
      blade(
        model,
        vine.getPointAt(0.09 + (0.91 * j) / steps),
        a,
        0.046,
        -0.056,
        0.052,
        0.009,
        j % 3 === 0 ? 0x8caa4e : 0x49804b,
        "trailing",
      );
    }
  }
}

export function makePlant(kind: PlantKind): THREE.Group {
  const model = new Model();
  if (kind === "tree") oliveTree(model);
  else if (kind === "leaf") broadLeaves(model);
  else trailingVines(model);
  return model.finish(kind);
}
