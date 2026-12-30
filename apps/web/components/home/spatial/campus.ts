import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

type Point = [number, number, number];
type Batch = "solid" | "light" | "shade" | "glass";
const pi = Math.PI,
  { sin, cos } = Math;
const ivory = 0xfffaf0,
  chalk = 0xfffefb,
  oak = 0xdfaf79,
  honey = 0xf1cd98,
  teak = 0xa87248;
const ink = 0x333e42,
  coral = 0xf27452,
  blush = 0xffb18e,
  amber = 0xf6b739;
const pine = 0x17585a,
  jade = 0x42a296,
  mint = 0x9bdacb,
  sea = 0x3674a3;
const up = new T.Vector3(0, 1, 0);

// A single architectural model in metres. Bake local poses and colour into
// geometry so hundreds of individual objects can share four draw calls.
export function makeCampus(): T.Group {
  const campus = new T.Group();
  campus.name = "WorkSpaceX";
  const batches: Record<Batch, T.BufferGeometry[]> = { solid: [], light: [], shade: [], glass: [] };
  let frame = new T.Matrix4();
  function at(x: number, y: number, z: number, yaw: number, build: () => void) {
    const previous = frame;
    frame = frame.clone().multiply(new T.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
    build();
    frame = previous;
  }
  function place(g: T.BufferGeometry, color: number, x: number, y: number, z: number, batch: Batch = "solid") {
    g.translate(x, y, z).applyMatrix4(frame);
    const count = g.getAttribute("position").count,
      tint = new T.Color(color);
    const rgb = new Float32Array(3 * count);
    for (let i = 0; i < count; i++) tint.toArray(rgb, i * 3);
    g.setAttribute("color", new T.BufferAttribute(rgb, 3));
    batches[batch].push(g);
  }
  // Index repeated upholstered and chamfered parts only once per build.
  const templates = new Map<string, T.BufferGeometry>();
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: number,
    r = 0,
    batch: Batch = "solid",
  ) {
    if (!r) {
      place(new T.BoxGeometry(w, h, d), c, x, y, z, batch);
      return;
    }
    const key = [w, h, d, r].join("/");
    let shape = templates.get(key);
    if (!shape) {
      shape = mergeVertices(new RoundedBoxGeometry(w, h, d, 1, r));
      templates.set(key, shape);
    }
    place(shape.clone(), c, x, y, z, batch);
  }
  function oval(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: number,
    roll = 0,
    batch: Batch = "solid",
  ) {
    place(new T.SphereGeometry(1, 12, 8).scale(w, h, d).rotateZ(roll), c, x, y, z, batch);
  }
  function cyl(x: number, y: number, z: number, r: number, h: number, c: number, base = r) {
    place(new T.CylinderGeometry(r, base, h, r > 0.2 ? 36 : 14), c, x, y, z);
  }
  function rod(a: Point, b: Point, r: number, color: number, soft = false) {
    const axis = new T.Vector3(...b).sub(new T.Vector3(...a));
    const g = soft ? new T.CapsuleGeometry(r, axis.length(), 2, 8) : new T.CylinderGeometry(r, r, axis.length(), 8);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, axis.normalize()));
    place(g, color, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  }
  function shade(x: number, z: number, w: number, d: number, y = 0.04) {
    place(new T.PlaneGeometry(w, d).rotateX(-pi / 2), 0x513023, x, y, z, "shade");
  }
  function plant(x: number, y: number, z: number, s: number, pot = ivory) {
    at(x, y, z, 0, () => {
      shade(0, 0, s * 1.33, s * 1.25, 0.01);
      cyl(0, 0.19 * s, 0, 0.206 * s, 0.38 * s, pot, 0.164 * s);
      cyl(0, 0.357 * s, 0, 0.212 * s, 0.054 * s, pot);
      cyl(0, 0.385 * s, 0, 0.185 * s, 0.007 * s, 0x5b4935);
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4,
          t = i / 16,
          reach = s * (0.32 - 0.18 * t),
          height = s * (0.55 + 0.72 * t);
        at(0, 0, 0, a, () => {
          rod([0, 0.36 * s, 0], [reach, height, 0], 0.007 * s, 0x5b8146);
          const roll = -0.24 + t * 1.49;
          oval(
            reach + cos(roll) * s * 0.112,
            height + sin(roll) * s * 0.112,
            0,
            0.196 * s,
            0.041 * s,
            0.095 * s,
            i % 3 === 0 ? 0x456e35 : i % 3 === 1 ? 0x77a54c : 0x326c4c,
            roll,
          );
        });
      }
    });
  }
  function chair(x: number, z: number, yaw: number, color: number) {
    at(x, 0, z, yaw, () => {
      shade(0, 0, 1.25, 1.14);
      for (const a of [-1, 1])
        for (const b of [-1, 1]) rod([a * 0.226, 0.02, b * 0.218], [a * 0.163, 0.43, b * 0.14], 0.028, teak);
      box(0, 0.448, 0, 0.604, 0.137, 0.541, color, 0.067);
      box(0, 0.706, -0.228, 0.614, 0.472, 0.14, color, 0.069);
    });
  }
  function person(x: number, z: number, yaw: number, id: number, sitting: boolean, gesture: "talk" | "write" | "read") {
    const top = [coral, pine, 0xffe7b4, 0x59618c, 0xdf8848, 0x459485, ivory][id] ?? sea;
    const skin = [0xeeb381, 0x9f633f, 0xe79c69, 0xbd7850][id % 4] ?? 0xeeb381;
    const hair = id % 3 === 0 ? 0x693921 : 0x2f2525,
      trousers = id % 3 === 2 ? teak : 0x35445a;
    const hip = sitting ? 0.586 : 0.899;
    at(x, 0, z, yaw, () => {
      shade(0, 0.07, 1, 0.74);
      for (const a of [-1, 1]) {
        const leg = a * 0.113,
          foot = sitting ? 0.358 : 0.07 * a;
        const knee: Point = [leg, sitting ? 0.55 : 0.474, foot + 0.03];
        rod([leg, hip, 0], knee, 0.092, trousers, true);
        rod(knee, [leg * 1.13, 0.125, foot], 0.074, trousers, true);
        oval(leg * 1.13, 0.087, foot + 0.045, 0.085, 0.068, 0.151, ivory);
        const elbow: Point = [a * 0.243, hip + 0.18, 0.154];
        const hand: Point =
          a < 0 && gesture === "talk"
            ? [-0.32, hip + 0.5, 0.41]
            : a > 0 && gesture === "write"
              ? [0.247, hip + 0.579, 0.517]
              : gesture === "read"
                ? [a * 0.169, hip + 0.259, 0.421]
                : [a * 0.18, hip + 0.083, 0.274];
        rod([a * 0.17, hip + 0.393, 0.009], elbow, 0.078, top, true);
        rod(elbow, hand, 0.059, top, true);
        oval(hand[0], hand[1], hand[2] + 0.025, 0.064, 0.066, 0.079, skin);
      }
      oval(0, hip + 0.226, 0.026, 0.247, 0.293, 0.165, top);
      cyl(0, hip + 0.475, 0.047, 0.078, 0.164, skin);
      oval(0, hip + 0.665, 0.064, 0.172, 0.205, 0.176, skin);
      oval(0, hip + 0.743, 0.022, 0.185, 0.161, 0.192, hair, -0.12);
      if (id % 2 === 0) {
        oval(0, hip + 0.618, -0.054, 0.182, 0.216, 0.131, hair);
        oval(-0.026, hip + 0.843, -0.101, 0.119, 0.113, 0.119, hair);
      } else oval(-0.079, hip + 0.779, 0.134, 0.121, 0.081, 0.094, hair, 0.34);
      for (const a of [-1, 1]) {
        oval(0.066 * a, hip + 0.655, 0.229, 0.013, 0.019, 0.011, ink);
        oval(0.166 * a, hip + 0.649, 0.046, 0.029, 0.045, 0.033, skin);
      }
      if (gesture === "read") box(0, hip + 0.274, 0.427, 0.323, 0.038, 0.228, ivory, 0.016);
    });
  }
  function laptop(x: number, z: number, a: number) {
    at(x, 0.841, z, a, () => {
      box(0, 0.01, 0, 0.456, 0.025, 0.291, 0x899293, 0.01);
      box(0, 0.025, -0.023, 0.367, 0.006, 0.137, ink);
      box(0, 0.161, -0.132, 0.46, 0.294, 0.023, 0x556269, 0.01);
      box(0, 0.16, -0.118, 0.427, 0.252, 0.006, 0xbbeae1, 0, "light");
      for (let i = 0; i < 5; i++)
        box(-0.154 + i * 0.072, 0.102 + i * 0.011, -0.111, 0.043, 0.069 + i * 0.024, 0.006, i === 2 ? coral : pine);
    });
  }
  function cup(x: number, y: number, z: number, c: number) {
    cyl(x, y + 0.077, z, 0.068, 0.154, c, 0.058);
    cyl(x, y + 0.155, z, 0.057, 0.004, 0x6f4329);
    place(new T.TorusGeometry(0.038, 0.01, 6, 12), c, x + 0.065, y + 0.08, z);
  }
  function books(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const h = 0.263 + 0.127 * (0.5 + sin(i * 7.4 + x) * 0.5);
      box(x + i * 0.098, y + h / 2, z, 0.09, h, 0.243, [ivory, coral, pine, oak, sea, amber][i % 6] ?? mint);
      box(x + i * 0.098, y + h * 0.74, z + 0.122, 0.06, 0.019, 0.006, ivory);
    }
  }
  function screen(x: number, y: number, z: number, w: number, h: number, kind: "notes" | "chart" | "sound") {
    at(x, y, z, 0, () => {
      box(0, 0, 0, w, h, 0.114, kind === "notes" ? oak : ink, 0.053);
      box(0, 0, 0.061, w - 0.115, h - 0.115, 0.015, kind === "sound" ? pine : chalk, 0, "light");
      if (kind === "notes") {
        for (let j = 0; j < 4; j++) {
          const color = [0xffcf44, coral, mint, 0xff90a8][j] ?? amber;
          const cx = (j - 1.5) * w * 0.218;
          box(cx, 0.536, 0.079, 0.485, 0.07, 0.018, color);
          for (let k = 0; k < 6; k++) {
            if ((k * 3 + j) % 8 === 0) continue;
            const left = cx + ((k % 2) - 0.5) * 0.268,
              level = 0.264 - Math.floor(k / 2) * 0.323;
            place(
              new T.BoxGeometry(0.232, 0.226, 0.018).rotateZ(0.13 * sin(j * 6 + k)),
              k === 2 ? 0xffdf83 : color,
              left,
              level,
              0.081,
            );
            box(left, level + 0.018, 0.094, 0.134, 0.014, 0.005, 0xaa8357);
          }
        }
      } else if (kind === "chart") {
        box(-0.97, 0.577, 0.08, 0.84, 0.097, 0.014, pine);
        box(-0.378, 0.577, 0.08, 0.22, 0.097, 0.014, amber);
        for (let i = 0; i < 4; i++) box(-0.469, 0.331 - i * 0.299, 0.076, 1.841, 0.013, 0.008, 0xdadfda);
        [0.24, 0.422, 0.309, 0.62, 0.732, 0.554, 0.827].forEach((v, i) => {
          box(-1.245 + i * 0.25, -0.546 + v / 2, 0.086, 0.158, v, 0.022, i % 3 === 0 ? amber : jade);
        });
        place(new T.RingGeometry(0.246, 0.398, 36), mint, 0.962, 0.037, 0.089, "light");
        place(new T.RingGeometry(0.246, 0.398, 36, 1, 0.24, 3.96), coral, 0.962, 0.037, 0.094, "light");
        box(0.955, -0.518, 0.08, 0.601, 0.059, 0.015, pine);
      } else {
        for (let i = 0; i < 33; i++) {
          const h = 0.074 + 0.794 * Math.abs(sin(i * 3.62) * sin(i / 5));
          box(((i - 16) * w) / 37, 0, 0.082, 0.039, h, 0.022, i % 4 === 0 ? amber : mint, 0, "light");
        }
      }
    });
  }
  function pendant(x: number, z: number, drop: number, r: number, c: number) {
    cyl(x, 3.14 - drop / 2, z, 0.012, drop, teak);
    cyl(x, 3.14 - drop, z, 0.062, 0.14, oak);
    cyl(x, 3.04 - drop, z, r * 0.49, 0.188, c, r);
    oval(x, 2.944 - drop, z, r * 0.884, 0.046, r * 0.884, 0xfff8d9, 0, "light");
  }
  function windowBay(x: number, w: number, c: number) {
    at(x, 0, -2.858, 0, () => {
      const panels = Math.max(2, Math.round(w / 0.76));
      box(0, 1.68, 0, w, 2.59, 0.025, 0xa5e4ec, 0, "glass");
      if (w > 1.1) {
        for (const dx of [-0.161, 0.081]) {
          const stripe = new T.PlaneGeometry(dx < 0 ? 0.057 : 0.226, 2.49);
          stripe.applyMatrix4(new T.Matrix4().makeShear(0, 0, 0.274, 0, 0, 0));
          place(stripe, 0xfffefa, dx, 1.663, 0.017, "glass");
        }
      }
      for (let i = 0; i <= panels; i++) {
        box((i * w) / panels - w / 2, 1.67, 0.049, 0.049, 2.796, 0.071, ivory);
      }
      box(0, 2.406, 0.044, w, 0.045, 0.079, ivory);
      box(0, 0.185, 0, w, 0.37, 0.154, c);
      box(0, 0.388, 0.048, w, 0.068, 0.259, honey);
      for (let i = 0; i < 3; i++) box(0, 2.804 + i * 0.078, 0.056, w, 0.043, 0.063, honey);
    });
  }
  function table(x: number, z: number, w: number, d: number, top: number) {
    shade(x, z, w * 1.39, d * 1.68);
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        shade(x + a * w * 0.415, z + b * d * 0.405, 0.42, 0.39);
        rod([x + a * w * 0.415, 0.024, z + b * d * 0.405], [x + a * w * 0.342, 0.758, z + b * d * 0.323], 0.063, teak);
      }
    box(x, 0.736, z, w - 0.235, 0.102, d - 0.185, oak, 0.046);
    box(x, 0.794, z, w, 0.093, d, top, 0.046);
  }
  function rug(x: number, z: number, w: number, d: number, c: number) {
    box(x, 0.019, z, w, 0.024, d, c, 0.009);
    for (const sign of [-1, 1]) {
      for (let j = 0; j < 3; j++)
        box(x + sign * (w * 0.5 - 0.086 - j * 0.049), 0.032, z, 0.021, 0.002, d - 0.026, ivory);
    }
  }
  function bookshelf(x: number, z: number, w: number, levels: number) {
    const h = levels * 0.498;
    shade(x, z, w * 1.26, 0.938);
    box(x, h / 2, z - 0.199, w, h, 0.054, 0xb78656);
    for (const sign of [-1, 1]) box(x + sign * (w / 2 - 0.029), h / 2, z, 0.06, h, 0.456, oak);
    for (let row = 0; row <= levels; row++) {
      const y = row * 0.498;
      box(x, y + 0.022, z, w + 0.029, 0.057, 0.47, honey, 0.018);
      if (row === levels) break;
      if (row === 0) {
        for (const sign of [-1, 1]) {
          box(x + sign * (w / 4 - 0.011), 0.265, z + 0.202, w / 2 - 0.039, 0.426, 0.054, oak, 0.015);
          box(x + sign * 0.111, 0.366, z + 0.235, 0.106, 0.023, 0.031, teak);
        }
      } else {
        books(x - w * 0.5 + 0.151 + (row % 2 === 0 ? w * 0.495 : 0), y + 0.058, z + 0.025, Math.floor(w * 4.2));
        const stack = x + (row % 2 === 0 ? -1 : 1) * w * 0.239;
        for (let i = 0; i < 3; i++)
          box(stack + 0.02 * cos(i), y + 0.091 + i * 0.072, z, 0.392, 0.067, 0.272, i === 1 ? pine : ivory);
      }
    }
  }
  // White plinth, recessed oak floor and three open bays. Only perimeter
  // glazing uses transparent geometry, keeping the interior clear at an angle.
  shade(0.08, 0.12, 25.6, 8.18, -0.384);
  for (let i = 0; i < 7; i++) shade(-8.31 + i * 2.77, 0.179, 8.45, 8.98, -0.369);
  box(0, -0.173, 0, 20, 0.332, 6, 0xfffcf8, 0.152);
  box(0, -0.014, 0, 19.847, 0.049, 5.907, honey, 0.024);
  for (let row = 0; row < 17; row++) {
    const z = (row - 8) * 0.34;
    box(0, 0, z, 19.781, 0.025, 0.336, [0xf4daba, 0xefd0ab, 0xf6dfbf, 0xf3d7af][row % 4] ?? honey);
    for (let i = 0; i < 5; i++) box(-9.388 + i * 4.101 + (row % 3) * 1.122, 0.013, z, 0.015, 0.001, 0.331, 0xe0bd93);
  }
  for (const sign of [-1, 1]) {
    const x = sign * 9.849;
    box(x, 1.459, -0.826, 0.048, 2.88, 4.045, 0xabe4eb, 0, "glass");
    for (let i = 0; i < 5; i++) box(x, 1.5, -2.829 + i * 1.011, 0.104, 3, 0.085, ivory);
    box(x, 2.991, -0.858, 0.167, 0.121, 4.169, ivory, 0.04);
    box(x, 0.191, -0.846, 0.142, 0.368, 4.159, ivory);
    box(x, 0.414, -0.846, 0.225, 0.068, 4.191, honey);
    box(x, 2.431, -0.846, 0.072, 0.058, 4.156, ivory);
    // Slatted dividers allow the eye to travel between the rooms.
    const div = sign * 3.307;
    box(div, 1.52, -1.715, 0.083, 2.992, 2.233, 0xf6edc7, 0, "glass");
    for (let i = 0; i < 8; i++) box(div, 1.508, -2.806 + i * 0.314, 0.124, 3.01, 0.072, oak, 0.017);
    box(div, 3.016, -1.7, 0.202, 0.105, 2.41, honey, 0.028);
    box(div, 0.146, -1.673, 0.177, 0.276, 2.363, honey);
  }
  box(0, 3.045, -2.851, 19.87, 0.171, 0.235, ivory, 0.055);
  box(0, 2.937, -2.73, 19.75, 0.04, 0.022, 0xffeaca, 0, "light");

  // Design sprint. A warm wall, two runs of notes and a mobile sketchboard.
  at(-6.6, 0, 0, 0, () => {
    box(-0.52, 1.49, -2.827, 4.021, 2.977, 0.142, 0xff9875);
    windowBay(-2.852, 0.657, blush);
    windowBay(2.371, 1.754, blush);
    screen(-0.643, 1.738, -2.67, 3.29, 1.769, "notes");
    box(-0.729, 0.807, -2.541, 3.293, 0.058, 0.232, teak, 0.012);
    for (let i = 0; i < 4; i++) box(0.428 - i * 0.274, 0.855, -2.484, 0.227, 0.033, 0.044, i % 2 ? coral : pine);
    box(-0.632, 0.295, -2.51, 3.69, 0.576, 0.489, oak, 0.049);
    for (let j = 0; j < 5; j++) box(-2.062 + j * 0.718, 0.317, -2.254, 0.699, 0.465, 0.051, blush, 0.017);
    rug(0.009, 0.61, 4.66, 3.62, 0xffc4a0);
    table(0, 0.561, 2.701, 1.391, ivory);
    for (let i = 0; i < 13; i++) {
      const x = -0.881 + (i % 5) * 0.396,
        z = 0.239 + Math.floor(i / 5) * 0.325;
      at(x, 0.849, z, 0.181 * sin(i * 5), () =>
        box(0, 0, 0, 0.29, 0.013, 0.228, [blush, amber, mint, ivory][i % 4] ?? coral),
      );
    }
    cup(1.109, 0.841, 0.931, pine);
    cyl(-1.109, 0.925, 0.449, 0.085, 0.167, coral);
    for (let i = 0; i < 5; i++)
      rod(
        [-1.11, 0.967, 0.454],
        [-1.174 + 0.034 * i, 1.173 + sin(i) * 0.043, 0.454 + 0.056 * cos(i)],
        0.014,
        i % 2 ? pine : amber,
      );
    chair(-0.485, -0.417, -0.12, coral);
    person(-0.482, -0.41, -0.08, 2, true, "talk");
    chair(0.68, 1.615, pi + 0.18, coral);
    person(0.686, 1.608, pi + 0.17, 1, true, "read");
    chair(-1.804, 0.737, 1.32, ivory);
    person(0.701, -2.027, pi + 0.105, 0, false, "write");
    at(2.226, -0.193, -0.677, -0.502, () => {
      for (const a of [-1, 1]) {
        box(a * 0.564, 0.296, 0, 0.069, 0.065, 0.523, teak);
        box(a * 0.564, 1.127, 0, 0.054, 1.687, 0.057, oak);
        for (const b of [-1, 1]) oval(a * 0.564, 0.249, 0.193 * b, 0.052, 0.052, 0.051, ink);
      }
      box(0, 1.494, 0, 1.559, 1.532, 0.089, oak, 0.036);
      box(0, 1.493, 0.048, 1.466, 1.441, 0.02, chalk);
      for (let i = 0; i < 3; i++) {
        box(-0.42 + i * 0.421, 1.952, 0.069, 0.363, 0.163, 0.01, i === 0 ? coral : i === 1 ? amber : jade);
        for (let j = 0; j < 3; j++)
          box(-0.42 + i * 0.421, 1.681 - j * 0.268, 0.068, 0.245, 0.205, 0.012, i === 1 ? blush : 0xffdf72);
      }
    });
    plant(-2.428, 0.018, -1.43, 1.317);
    plant(2.424, 0.023, 1.91, 0.677, coral);
    pendant(-1.667, 0.635, 0.458, 0.337, coral);
    pendant(-0.899, 0.576, 0.198, 0.219, ivory);
  });

  // Project review. A long oak table, a data wall and a sample library.
  box(-0.982, 1.489, -2.847, 4.53, 2.978, 0.15, 0xffdb91);
  windowBay(2.267, 1.987, ivory);
  for (let i = 0; i < 10; i++) box(-3.107 + 0.088 * i, 1.481, -2.756, 0.046, 2.963, 0.067, oak);
  screen(-0.524, 1.809, -2.661, 3.375, 1.762, "chart");
  bookshelf(2.389, -2.298, 1.429, 5);
  plant(2.718, 2.556, -2.244, 0.339, coral);
  bookshelf(-0.597, -2.429, 3.228, 1);
  books(-0.052, 0.561, -2.375, 5);
  plant(-1.818, 0.561, -2.375, 0.356);
  rug(-0.094, 0.51, 5.315, 3.907, 0xfce3ad);
  table(-0.111, 0.449, 3.682, 1.435, honey);
  for (const side of [-1, 1])
    for (const col of [-1, 1]) {
      chair(-0.1 + 1.012 * col, 0.461 + side * 1.109, (side === 1 ? pi : 0) + 0.133 * col * side, ivory);
    }
  person(-1.103, -0.619, 0.246, 5, true, "read");
  person(0.914, -0.636, -0.267, 3, true, "talk");
  person(0.909, 1.553, pi + 0.124, 4, true, "read");
  person(-2.49, -1.538, 0.798, 1, false, "talk");
  laptop(-0.994, 0.086, pi + 0.147);
  laptop(0.88, 0.833, -0.138);
  cup(-1.483, 0.842, 0.573, ivory);
  cup(1.348, 0.841, 0.962, coral);
  plant(-0.053, 0.841, 0.369, 0.364, ivory);
  for (let i = 0; i < 3; i++)
    at(-0.73 + i * 0.38, 0.848, 0.872, -0.046 + i * 0.075, () =>
      box(0, 0, 0, 0.346, 0.012, 0.42, i === 2 ? jade : ivory),
    );
  for (const x of [-1.598, 1.432]) cyl(x, 2.911, 0.472, 0.012, 0.595, teak);
  box(-0.078, 2.587, 0.472, 3.556, 0.115, 0.206, oak, 0.045);
  box(-0.078, 2.529, 0.472, 3.507, 0.039, 0.165, 0xfff7d9, 0.017, "light");
  plant(2.639, 0.018, 1.693, 0.956, ivory);

  // Research lounge. Upholstered booth, broadcast microphones and a pair
  // of low tables. The large fluted wall doubles as the recording backdrop.
  at(6.6, 0, 0, 0, () => {
    box(-0.347, 1.494, -2.839, 4.535, 2.971, 0.167, 0x5bb4aa);
    windowBay(2.588, 1.318, pine);
    windowBay(-2.944, 0.638, pine);
    for (let i = 0; i < 26; i++) box(-2.499 + 0.168 * i, 1.488, -2.737, 0.058, 2.981, 0.08, 0x68bdb1, 0.019);
    screen(-0.368, 1.945, -2.611, 2.739, 1.168, "sound");
    bookshelf(-2.383, -2.25, 1.362, 4);
    plant(-2.677, 2.052, -2.24, 0.405, ivory);
    plant(2.281, 0.019, -1.679, 1.522, ivory);
    place(new T.CylinderGeometry(1, 1, 0.023, 52).scale(2.776, 1, 2.166), 0xaddacf, 0, 0.021, 0.351);
    place(new T.RingGeometry(0.92, 0.933, 56).rotateX(-pi / 2).scale(2.776, 1, 2.166), ivory, 0, 0.034, 0.351);
    shade(-0.403, -1.037, 4.79, 1.932);
    box(-0.397, 0.206, -1.049, 3.482, 0.282, 1.18, pine, 0.132);
    box(-0.397, 0.677, -1.502, 3.489, 1.032, 0.346, 0x1c7678, 0.17);
    for (let i = 0; i < 3; i++) {
      box(-1.353 + i * 0.952, 0.428, -0.914, 0.94, 0.202, 0.863, 0x42a7a3, 0.097);
      box(-1.353 + i * 0.952, 0.829, -1.261, 0.945, 0.741, 0.262, 0x349693, 0.128);
    }
    for (const a of [-1, 1]) box(-0.4 + a * 1.595, 0.529, -1.047, 0.319, 0.624, 1.202, 0x248583, 0.151);
    place(
      mergeVertices(new RoundedBoxGeometry(0.465, 0.452, 0.224, 2, 0.107)).rotateZ(0.212),
      amber,
      -1.603,
      0.764,
      -0.877,
    );
    place(
      mergeVertices(new RoundedBoxGeometry(0.396, 0.474, 0.229, 2, 0.109)).rotateZ(-0.194),
      ivory,
      0.791,
      0.794,
      -0.937,
    );
    person(-0.82, -0.793, 0.291, 6, true, "talk");
    at(1.791, 0, 0.564, -1.925, () => {
      shade(0, 0, 1.539, 1.626);
      cyl(0, 0.177, 0, 0.39, 0.284, teak);
      box(0, 0.404, 0, 1.038, 0.261, 0.996, 0xffb966, 0.129);
      box(0, 0.738, -0.369, 1.031, 0.728, 0.273, 0xf79757, 0.135);
      for (const a of [-1, 1]) box(0.435 * a, 0.576, 0, 0.202, 0.373, 0.889, 0xf9a75e, 0.092);
      person(0, 0.037, 0, 3, true, "read");
    });
    for (const [x, z, r, h] of [
      [-0.343, 0.679, 0.756, 0.526],
      [0.616, 1.297, 0.399, 0.426],
    ] as const) {
      shade(x, z, 2.9 * r, 2.84 * r);
      cyl(x, h / 2, z, r * 0.414, h - 0.031, oak, r * 0.624);
      cyl(x, h, z, r, 0.088, ivory);
    }
    for (const [x, z, a] of [
      [-0.799, 0.393, -2.927],
      [0.187, 0.674, 1.883],
    ] as const) {
      at(x, 0.57, z, a, () => {
        cyl(0, 0.021, 0, 0.128, 0.042, ink);
        rod([0, 0.029, 0], [0, 0.476, 0], 0.024, ink);
        rod([0, 0.476, 0], [0, 0.554, 0.292], 0.023, ink);
        rod([0, 0.537, 0.227], [0, 0.581, 0.351], 0.077, ink, true);
        rod([0, 0.561, 0.298], [0, 0.571, 0.311], 0.081, coral);
      });
    }
    plant(0.601, 0.471, 1.303, 0.283, coral);
    cup(-0.607, 0.571, 0.982, coral);
    box(-0.057, 0.586, 0.947, 0.346, 0.028, 0.438, oak);
    box(-0.057, 0.607, 0.947, 0.333, 0.016, 0.426, ivory);
    cyl(-2.13, 0.248, 1.173, 0.455, 0.421, 0x428e8c);
    cyl(-2.13, 0.465, 1.173, 0.465, 0.064, 0x65b5ae);
    plant(2.689, 0.021, 1.939, 0.639, ivory);
    for (let j = 0; j < 3; j++) {
      const x = 1.302 + j * 0.409,
        z = -0.727 + sin(j * 3.72) * 0.279;
      const low = 2.44 + 0.231 * cos(j * 4.45);
      cyl(x, (3.207 + low) / 2, z, 0.012, 3.207 - low, teak);
      oval(x, low, z, 0.201, 0.201, 0.201, 0xfff6ce, 0, "light");
      cyl(x, low + 0.194, z, 0.071, 0.063, teak);
    }
  });

  // Radial alpha falloff for small contact shadows and a soft floating edge.
  const pixels = new Uint8Array(64 * 64 * 4).fill(255);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const r2 = (Math.hypot(x - 31.5, y - 31.5) / 32) ** 2;
      pixels[4 * (y * 64 + x) + 3] = Math.round(255 * Math.max(0, 1 - r2) ** 2);
    }
  const fade = new T.DataTexture(pixels, 64, 64);
  fade.minFilter = fade.magFilter = T.LinearFilter;
  fade.needsUpdate = true;
  const materials = {
    solid: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.81 }),
    light: new T.MeshBasicMaterial({ vertexColors: true }),
    shade: new T.MeshBasicMaterial({
      vertexColors: true,
      map: fade,
      transparent: true,
      opacity: 0.237,
      depthWrite: false,
    }),
    glass: new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.37, depthWrite: false }),
  };
  materials.shade.addEventListener("dispose", () => fade.dispose());
  for (const template of templates.values()) template.dispose();
  for (const type of ["solid", "light", "shade", "glass"] as const) {
    const merged = mergeGeometries(batches[type]);
    const m = new T.Mesh(merged, materials[type]);
    m.name = "campus-" + type;
    // The contact shadow extends beyond the building. It is never a hit target.
    if (type === "shade") m.raycast = () => {};
    m.castShadow = m.receiveShadow = type === "solid";
    campus.add(m);
    for (const g of batches[type]) g.dispose();
  }
  return campus;
}
