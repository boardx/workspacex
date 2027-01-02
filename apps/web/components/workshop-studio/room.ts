import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { makePlant, makeMug, makeChair, makeLaptop, makeSofa } from "./props";
import { makePerson } from "./people";

type Surface = number | T.Material;
const pine = 0x265044,
  bone = 0xfff9ef,
  iron = 0x46514b,
  rust = 0xe76c3b,
  brass = 0xce9459,
  mustard = 0xfbbd57;
const TAU = Math.PI * 2;
export const spots: [number, number, number][] = [
  [-3.97, 1.77, 1.09],
  [0.45, 2.35, -3.32],
  [0.37, 0.82, 1.45],
  [3.11, 1.98, 0.24],
];
export const station = [0, 1, 2, 3, 3] as const;
function texture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  paint(g);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
export function buildRoom(scene: T.Scene) {
  const fixed = new T.Group(),
    people = new T.Group(),
    cart = new T.Group(),
    traces = new T.Group();
  scene.add(fixed, people, cart, traces);
  let seed = 34129;
  function rand() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const mats = new Map<number, T.MeshStandardMaterial>();
  function material(c: Surface) {
    if (typeof c !== "number") return c;
    if (!mats.has(c)) mats.set(c, new T.MeshStandardMaterial({ color: c, roughness: 0.84 }));
    return mats.get(c)!;
  }
  const oak = new T.MeshStandardMaterial({
    map: texture(512, 256, (g) => {
      g.fillStyle = "#e3ba8b";
      g.fillRect(0, 0, 512, 256);
      for (let i = 0; i < 1200; i++) {
        const x = rand() * 650 - 240,
          y = rand() * 256;
        g.strokeStyle = rand() > 0.4 ? "rgba(120,72,30,.07)" : "rgba(255,252,218,.22)";
        g.lineWidth = 0.2 + rand() * 0.85;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + 92, y + rand() * 3, x + 200 + rand() * 282, y + rand() * 3);
        g.stroke();
      }
    }),
  });
  const basic = (map: T.Texture, opacity = 1) =>
    new T.MeshBasicMaterial({ map, transparent: opacity !== 1, opacity, depthWrite: opacity === 1 });
  const shade = texture(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 1, 64, 64, 64);
    r.addColorStop(0, "#362718");
    r.addColorStop(0.6, "rgba(62,45,21,.36)");
    r.addColorStop(1, "rgba(56,47,19,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
  function place<O extends T.Object3D>(
    o: O,
    x: number,
    y: number,
    z: number,
    angle = 0,
    group: T.Object3D = fixed,
  ) {
    o.position.set(x, y, z);
    o.rotation.y = angle;
    group.add(o);
    return o;
  }
  function mesh(geo: T.BufferGeometry, c: Surface, x: number, y: number, z: number, group: T.Object3D = fixed) {
    const m = place(new T.Mesh(geo, material(c)), x, y, z, 0, group);
    m.castShadow = m.receiveShadow = !(m.material instanceof T.MeshBasicMaterial);
    return m;
  }
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: Surface,
    r = 0,
    parent: T.Object3D = fixed,
  ) {
    return mesh(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d), c, x, y, z, parent);
  }
  function cyl(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    c: Surface,
    parent: T.Object3D = fixed,
    bottom = r,
  ) {
    return mesh(new T.CylinderGeometry(r, bottom, h, 24), c, x, y, z, parent);
  }
  function shadow(
    x: number,
    z: number,
    w: number,
    d: number,
    y = 0.009,
    alpha = 0.22,
    parent: T.Object3D = fixed,
  ) {
    const s = mesh(new T.PlaneGeometry(w, d), basic(shade, alpha), x, y, z, parent);
    s.rotation.x = -Math.PI / 2;
  }
  function art(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    map: T.Texture,
    parent: T.Object3D = fixed,
    brightness = 1,
  ) {
    const a = mesh(new T.PlaneGeometry(w, h), basic(map), x, y, z, parent);
    (a.material as T.MeshBasicMaterial).color.setScalar(brightness);
    return a;
  }
  function leaf(x: number, y: number, z: number, kind: "tree" | "leaf" | "trailing", scale = 1, angle = 0) {
    place(makePlant(kind), x, y, z, angle).scale.setScalar(scale);
    shadow(x, z, scale, scale, y + 0.015);
  }
  function paper(x: number, y: number, z: number, c: number, a: number, w = 0.26) {
    box(x, y, z, w, 0.016, w * 1.29, c, 0.007).rotation.y = a;
  }
  function bookSet(x: number, y: number, z: number, n: number) {
    for (let j = 0; j < n; j++) {
      const c = [0xf2deb4, 0xf7f0e1, 0xcc603e, 0x567d70, 0xd5bfa1, 0x384e4c][Math.floor(rand() * 6)]!;
      const h = 0.24 + rand() * 0.17;
      box(x + 0.092 * j, y + h / 2, z, 0.08, h, 0.23, c, 0.006);
      box(x + 0.092 * j, y + h * 0.75, z + 0.118, 0.065, 0.012, 0.006, bone);
    }
  }
  // The open front and right keep the tabletop and the turning trial in one view.
  box(0, -0.19, 0, 10.5, 0.35, 7.65, 0xe1c6a3, 0.091);
  box(0, -0.042, 0, 10.48, 0.082, 7.62, 0xf1e5d2, 0.041);
  shadow(0, 0, 15.2, 11.5, -0.39, 0.4);
  shadow(0.4, 0.34, 13, 10.6, -0.38, 0.34);
  for (let i = 0; i < 21; i++) {
    const z = (i - 10) * 0.358;
    box(0, -0.011, z, 10.33, 0.026, 0.354, [0xeddcc1, 0xead7bc, 0xeedfc9, 0xe9d6ba][i % 4]!, 0);
    for (const x of [-3.5 + (i % 3) * 1.16, 0.2 + (i % 3) * 1.16, 3.88 + (i % 3) * 1.16])
      if (x < 5.13) box(x, 0.002, z, 0.009, 0.002, 0.354, 0xd5bfa4);
  }
  box(0, 1.57, -3.69, 10.46, 3.14, 0.17, 0xf9f0df, 0.035);
  box(0, 3.16, -3.69, 10.5, 0.066, 0.204, 0xe9d6b7, 0.023);
  box(0, 0.08, -3.59, 10.4, 0.16, 0.032, oak);
  // Daylight and an abstract canopy behind the steel-framed windows.
  const windows = texture(1024, 512, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, "#e1edef");
    grad.addColorStop(0.5, "#fffdf1");
    grad.addColorStop(1, "#edf0d0");
    g.fillStyle = grad;
    g.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 86; i++) {
      const x = rand() * 1024,
        y = rand() * 400 + 290 - 180 * Math.sin(x / 200);
      for (let j = 0; j < 75; j++) {
        g.fillStyle = ["#b0bb83", "#9cb392", "#fbf8d9", "#fbfbf8", "#b4c3a1", "#e4eabe"][
          Math.floor(rand() * 6)
        ]!;
        g.globalAlpha = rand() * 0.6;
        g.beginPath();
        g.arc(x + rand() * 180 - 90, y + rand() * 180 - 90, rand() * 12 + 1, 0, TAU);
        g.fill();
      }
    }
  });
  const view = art(-5.155, 1.85, 0, 7.52, 2.54, windows);
  view.rotation.y = Math.PI / 2;
  box(-5.13, 0.36, 0, 0.15, 0.72, 7.56, 0xe4d2ba);
  for (let i = 0; i <= 6; i++) {
    const z = (i - 3) * 1.24;
    box(-5.09, 1.875, z, 0.105, 2.58, 0.065, iron);
    if (i === 0 || i === 6) box(-5.09, 1.57, z, 0.2, 3.14, 0.15, 0xf3e8d4);
  }
  for (const y of [0.78, 2.52, 3.1]) box(-5.083, y, 0, 0.108, 0.059, 7.51, iron);
  box(-5.1, 3.16, 0, 0.19, 0.067, 7.58, 0xe9d6b7);
  box(-4.91, 0.38, 0, 0.55, 0.73, 7.39, oak, 0.02);
  box(-4.9, 0.77, 0, 0.64, 0.063, 7.4, 0xf9e6c9, 0.014);
  for (let z = -3.14; z < 3.61; z += 0.83) {
    box(-4.628, 0.38, z, 0.014, 0.69, 0.012, 0x876744);
    box(-4.619, 0.66, z - 0.39, 0.015, 0.024, 0.12, 0x685648);
  }
  leaf(-4.89, 0.81, 2.98, "leaf", 0.78);
  leaf(-4.89, 0.81, -1.48, "leaf", 0.88);
  // A library anchors the interview area.
  box(-3.28, 1.5, -3.31, 2.8, 2.98, 0.56, oak, 0.027);
  box(-3.28, 1.81, -3.015, 2.71, 2.15, 0.056, 0xb8895e);
  for (const y of [0.7, 1.24, 1.8, 2.33, 2.9]) box(-3.28, y, -2.86, 2.76, 0.042, 0.4, oak, 0.007);
  for (const x of [-4.64, -3.73, -2.82, -1.92]) {
    box(x, 1.79, -2.86, 0.05, 2.23, 0.4, oak, 0.007);
    box(x, 0.33, -3.022, 0.014, 0.66, 0.024, 0x99714a);
  }
  bookSet(-4.49, 0.73, -2.83, 6);
  bookSet(-3.5, 1.274, -2.83, 6);
  bookSet(-2.7, 0.73, -2.83, 5);
  bookSet(-4.5, 1.84, -2.83, 5);
  bookSet(-2.65, 2.36, -2.83, 6);
  leaf(-3.23, 2.38, -2.85, "trailing", 1.05);
  leaf(-4.13, 1.263, -2.87, "leaf", 0.51);
  for (const [x, y] of [
    [-2.33, 1.4],
    [-3.25, 0.87],
    [-4.15, 2.5],
  ] as const) {
    box(x, y, -2.84, 0.55, 0.264, 0.3, 0xe6dbbc, 0.021);
    box(x, y + 0.057, -2.68, 0.14, 0.04, 0.016, iron, 0.008);
  }
  cyl(-2.38, 2, -2.8, 0.124, 0.37, 0x99b3a6, fixed, 0.18);
  for (const x of [-4.5, -3.2, -2.25]) shadow(x, -2.94, 2, 1.25);
  const sign = texture(1024, 512, (g) => {
    g.fillStyle = "#f5eedf";
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = "#294b3e";
    g.font = "bold 168px Arial,sans-serif";
    g.fillText("Studio 07", 96, 274);
    g.fillStyle = "#996140";
    g.font = "bold 49px Arial,sans-serif";
    g.fillText("D E S I G N    L A B", 110, 383);
  });
  art(3.44, 2.2, -3.593, 2.92, 1.46, sign);
  // Magnetic pin wall. The notes correspond to the recorded workshop stages.
  const pinboard = texture(1136, 616, (g) => {
    g.fillStyle = "#fffdf5";
    g.fillRect(0, 0, 1136, 616);
    for (let i = 0; i < 3; i++) {
      const left = i * 363 + 48;
      g.fillStyle = "#3c5047";
      g.font = "bold 35px Arial";
      g.fillText(["01   Discover", "02   Define", "03   Explore"][i]!, left, 69);
      if (i > 0) {
        g.fillStyle = "#e5ddcc";
        g.fillRect(left - 27, 34, 3, 530);
      }
      for (let j = 0; j < 9; j++) {
        if ([5, 7, 8].includes(j) && rand() > 0.36) continue;
        g.save();
        g.translate(left + 44 + (j % 3) * 105, 154 + Math.floor(j / 3) * 133);
        g.rotate(rand() * 0.17 - 0.08);
        g.fillStyle = "#e2dacc";
        g.fillRect(-43, -44, 90, 95);
        g.fillStyle = ["#ffb389", "#f8d770", "#aed1be", "#f39c7f", "#f6dc86"][Math.floor(rand() * 5)]!;
        g.fillRect(-44, -47, 90, 90);
        g.fillStyle = "#735e4770";
        for (let a = 0; a < 3; a++) g.fillRect(-29, -20 + a * 14, 28 + rand() * 31, 4);
        g.restore();
      }
    }
  });
  box(0.02, 1.867, -3.51, 3.49, 1.95, 0.135, 0xc9b18b, 0.046);
  art(0.02, 1.875, -3.433, 3.4, 1.837, pinboard);
  box(0.02, 0.86, -3.405, 3.45, 0.036, 0.2, iron);
  box(0.14, 0.9, -3.399, 0.24, 0.035, 0.034, rust);
  box(3.33, 0.412, -3.22, 3.22, 0.8, 0.75, oak, 0.025);
  box(3.33, 0.85, -3.22, 3.25, 0.07, 0.77, 0xf1d6ad, 0.021);
  for (let k = 0; k < 52; k++) box(1.77 + k * 0.061, 0.423, -2.835, 0.024, 0.733, 0.036, 0xc79864);
  bookSet(2.53, 0.9, -3.08, 7);
  leaf(4.26, 0.9, -3.15, "trailing", 1.7);
  cyl(3.65, 1.13, -3.08, 0.08, 0.46, 0xf8ebe0, fixed, 0.19);
  leaf(4.68, 0, -2.12, "tree", 1.13);
  leaf(-4.33, 0, -2.04, "tree", 1.09);
  // Soft seating and round coffee table.
  box(-3.204, 0.018, 0.78, 2.86, 0.036, 4.02, 0xe1b18d, 0.018);
  place(makeSofa(), -3.99, 0.04, 0.7, Math.PI / 2);
  shadow(-4, 0.7, 2, 3.71, 0.048, 0.43);
  cyl(-2.89, 0.242, 0.8, 0.26, 0.41, 0xc27c55, fixed, 0.34);
  cyl(-2.89, 0.465, 0.8, 0.534, 0.067, 0xfbe9c9);
  shadow(-2.89, 0.8, 1.58, 1.54, 0.045, 0.34);
  place(makeMug(pine), -3, 0.507, 0.57, 0.5);
  paper(-2.845, 0.512, 0.95, 0xe09459, 0.38);
  cyl(-2.65, 0.253, 1.96, 0.385, 0.435, 0xd2794c);
  cyl(-2.65, 0.471, 1.96, 0.385, 0.054, 0xf09566);
  // Table and upholstered chairs.
  const rug = texture(512, 512, (g) => {
    g.fillStyle = "#84a292";
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "#c6d0bc";
    g.lineWidth = 2;
    g.strokeRect(6, 6, 500, 500);
    for (let i = 0; i < 510; i += 3) {
      g.fillStyle = "rgba(59,76,55,.04)";
      g.fillRect(0, i, 512, 1);
    }
  });
  const carpet = art(0.09, 0.033, 0.75, 3.83, 4.86, rug);
  carpet.rotation.x = -Math.PI / 2;
  shadow(0.02, 0.8, 4.0, 4.95, 0.042, 0.36);
  box(0.08, 0.782, 0.75, 2.53, 0.119, 2.51, oak, 0.059);
  for (const x of [-0.92, 1.08])
    for (const z of [-0.25, 1.74]) {
      cyl(x, 0.405, z, 0.062, 0.71, iron);
      shadow(x, z, 0.54, 0.55, 0.05, 0.31);
    }
  const seats = [
    [-0.42, -0.91, 0],
    [0.67, -0.91, 0],
    [-0.43, 2.38, Math.PI],
    [0.69, 2.38, Math.PI],
    [-1.556, 0.64, Math.PI / 2],
    [1.681, 0.72, -Math.PI / 2],
  ] as const;
  for (const [x, z, a] of seats) {
    place(makeChair(), x, 0.039, z, a + 0.049);
    shadow(x, z, 1.13, 1.13, 0.05, 0.23);
  }
  place(makeLaptop(), -0.424, 0.845, -0.107, Math.PI - 0.16);
  place(makeLaptop(), 0.66, 0.845, 1.617, 0.04);
  place(makeMug(rust), -0.88, 0.85, 0.035);
  place(makeMug(bone), 0.17, 0.85, 1.68);
  paper(-0.42, 0.859, 1.59, 0x518377, 0.16, 0.32);
  paper(-0.43, 0.884, 1.54, bone, 0.08, 0.292);
  for (let i = 0; i < 8; i++)
    paper(
      rand() * 0.56 - 0.55,
      0.855 + i * 0.011,
      rand() * 0.565 + 0.27,
      [mustard, rust, bone][i % 3]!,
      rand() * 0.52,
      0.145,
    );
  for (const x of [0.3, 0.49, 0.68]) paper(x, 0.855, 0.24, 0xf9dd78, 0.1, 0.145);
  box(-0.81, 0.87, 1.4, 0.033, 0.03, 0.29, iron, 0.009).rotation.y = -0.23;
  box(0.78, 0.88, 0.88, 0.65, 0.064, 0.69, bone, 0.012);
  box(0.78, 0.989, 0.57, 0.65, 0.19, 0.045, 0xc89766);
  box(1.088, 0.989, 0.886, 0.045, 0.19, 0.65, 0xc89766);
  box(0.76, 0.955, 0.98, 0.27, 0.092, 0.089, pine, 0.012).rotation.y = 0.4;
  // The rolling board is fixed to a real point on the workshop floor.
  const draw = texture(880, 528, (g) => {
    g.fillStyle = "#fffefa";
    g.fillRect(0, 0, 880, 528);
    g.fillStyle = "#21483c";
    g.font = "bold 47px Arial";
    g.fillText("Board 07", 49, 81);
    g.strokeStyle = "#67716a";
    g.lineWidth = 8;
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(45, 280);
    g.lineTo(321, 280);
    g.lineTo(321, 130);
    g.moveTo(45, 445);
    g.lineTo(495, 445);
    g.lineTo(495, 130);
    g.stroke();
    for (let k = 0; k < 4; k++) {
      g.fillStyle = ["#ffc36d", "#a1c9b1", "#fca17b", "#ffdb7c"][k]!;
      const x = 569 + (k % 2) * 127,
        y = 119 + Math.floor(k / 2) * 147;
      g.fillRect(x, y, 112, 118);
      g.fillStyle = "#63554c70";
      for (let j = 0; j < 3; j++) g.fillRect(x + 18, y + 20 + j * 21, 67 - j * 8, 6);
    }
    g.strokeStyle = "#e16732";
    g.lineWidth = 12;
    g.setLineDash([18, 13]);
    g.beginPath();
    g.moveTo(115, 362);
    g.arcTo(410, 362, 410, 165, 87);
    g.lineTo(410, 170);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(281, 362, 40, 0, TAU);
    g.stroke();
  });
  box(0, 1.345, 0, 2.02, 1.286, 0.098, iron, 0.04, cart);
  art(0, 1.35, 0.052, 1.947, 1.2, draw, cart);
  box(0, 0.69, 0.069, 1.92, 0.046, 0.16, pine, 0.015, cart);
  box(0, 0.265, 0, 1.86, 0.089, 0.108, pine, 0.017, cart);
  for (const x of [-0.865, 0.865]) {
    box(x, 0.505, 0, 0.078, 0.565, 0.08, pine, 0.014, cart);
    box(x, 0.205, 0, 0.135, 0.113, 0.78, pine, 0.027, cart);
    for (const z of [-0.31, 0.31]) cyl(x, 0.112, z, 0.105, 0.082, iron, cart).rotation.z = Math.PI / 2;
  }
  box(1.149, 1.302, 0, 0.061, 0.477, 0.066, rust, 0.03, cart);
  for (const y of [1.09, 1.51]) box(1.076, y, 0, 0.18, 0.062, 0.063, rust, 0.026, cart);
  shadow(0, 0, 2.7, 1.52, 0.037, 0.2, cart);
  const rails = new T.Group();
  scene.add(rails);
  rails.position.set(3.38, 0.07, 1.99);
  const guideColor = new T.MeshBasicMaterial({ color: 0xee8048 });
  for (const side of [-1, 1]) {
    box(0, 0, side * 0.5, 1, 0.013, 0.012, guideColor, 0, rails);
    box(side * 0.5, 0, 0, 0.012, 0.013, 1, guideColor, 0, rails);
  }
  const patch = new T.MeshBasicMaterial({
    color: 0xffb56c,
    transparent: true,
    opacity: 0.21,
    depthWrite: false,
  });
  const mat = mesh(new T.PlaneGeometry(1, 1), patch, 0, -0.006, 0, rails);
  mat.rotation.x = -Math.PI / 2;
  const tape = new T.Group();
  scene.add(tape);
  for (const [x, z, w, d] of [
    [3.01, 2.92, 1.87, 0.046],
    [3.96, 1.905, 0.046, 2.07],
    [2.54, 1.62, 0.91, 0.045],
    [3, 0.802, 0.046, 1.642],
  ] as const)
    box(x, 0.022, z, w, 0.015, d, 0xfffbef, 0, tape);
  for (let i = 0; i < 13; i++) {
    const a = (Math.min(1, Math.max(0, (i - 4) / 5)) * Math.PI) / 2;
    box(
      2.37 + Math.min(4, i) * 0.145 + 0.43 * Math.sin(a),
      0.088,
      1.99 - 0.43 * (1 - Math.cos(a)) - Math.max(0, i - 9) * 0.18,
      0.119,
      0.015,
      0.041,
      rust,
      0,
      traces,
    ).rotation.y = a;
  }
  leaf(-4.24, 0, 3.01, "leaf", 1.31);
  leaf(4.693, 0, 3.18, "leaf", 1.4);
  // Three low slatted edges frame the open studio without hiding the trial.
  for (const [x, d] of [
    [-3.68, 2.98],
    [4.55, 1.23],
  ] as const) {
    box(x, 0.167, 3.645, d, 0.335, 0.195, oak, 0.028);
    for (let j = 0; j < d * 12; j++)
      box(x - d / 2 + 0.047 + j * 0.083, 0.167, 3.75, 0.036, 0.29, 0.026, 0xc29966);
  }
  const cast = [
    place(makePerson(0, true, "work"), -0.42, 0.04, -0.9, -0.09, people),
    place(makePerson(1, true, "think"), -1.53, 0.04, 0.635, Math.PI / 2 - 0.27, people),
    place(makePerson(2, true, "talk"), -3.95, 0.039, 0.06, Math.PI / 2 - 0.48, people),
    place(makePerson(3, true, "think"), -3.95, 0.039, 1.33, Math.PI / 2 + 0.54, people),
  ];
  const guide = place(makePerson(2, false, "talk"), 1.35, 0.02, -2.56, -0.65, people);
  const maker = place(makePerson(0, false, "work"), 2.27, 0.036, 0.01, 1.03, people);
  const guest = place(makePerson(3, false, "talk"), 4.62, 0.019, 1.25, -1.22, people);
  function phase(i: number) {
    cast[2]!.visible = i === 0;
    cast[3]!.visible = i < 4;
    guide.visible = i > 0;
    maker.visible = i >= 3;
    guest.visible = i === 4;
    cast[0]!.visible = !maker.visible;
  }
  const batched = new Map<T.Material, T.Mesh[]>();
  for (const obj of fixed.children) {
    if (
      obj instanceof T.Mesh &&
      obj.material instanceof T.MeshStandardMaterial &&
      !obj.material.vertexColors &&
      !obj.material.map
    ) {
      const items = batched.get(obj.material) ?? [];
      items.push(obj);
      batched.set(obj.material, items);
    }
  }
  for (const [m, items] of batched) {
    if (items.length < 3) continue;
    const parts = items.map((o) => {
      o.updateMatrix();
      const shape = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      return shape.applyMatrix4(o.matrix);
    });
    const geom = mergeGeometries(parts);
    if (geom) {
      mesh(geom, m, 0, 0, 0);
      for (const item of items) {
        fixed.remove(item);
        item.geometry.dispose();
      }
    }
    for (const part of parts) part.dispose();
  }
  return { cart, traces, people, phase, rails, guideColor, patch, tape };
}
