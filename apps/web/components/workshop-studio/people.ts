import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Point = [number, number, number];
type Gesture = "think" | "talk" | "work";

const outfits = [
  { skin: 0xeeb38a, hair: 0x34242a, top: 0xfff0d3, trim: 0xe1bf94, pants: 0xb16c3c, shoe: 0x8c502f },
  { skin: 0xd9976b, hair: 0x38251d, top: 0x235849, trim: 0x163f35, pants: 0x485469, shoe: 0x313641 },
  { skin: 0xe7a77e, hair: 0x25202b, top: 0xe76a47, trim: 0xc34a32, pants: 0x36435c, shoe: 0xb74d33 },
  { skin: 0x925337, hair: 0x231b20, top: 0x434e94, trim: 0x303769, pants: 0xa48663, shoe: 0x422f28 },
] as const;

const up = new THREE.Vector3(0, 1, 0);
const vec = (p: Point) => new THREE.Vector3(...p);

/** Metres, facing +Z. The floor is y=0 and a seated figure fits a 46 cm chair. */
export function makePerson(id: number, seated: boolean, gesture: Gesture): THREE.Group {
  const { skin, hair, top, trim, pants, shoe } = outfits[id] ?? outfits[0];
  const parts: THREE.BufferGeometry[] = [];
  const hip = seated ? 0.55 : 0.88;
  const lean = gesture === "work" ? 0.16 : gesture === "think" ? 0.09 : 0.035;
  const broad = id === 1 || id === 3;
  const shoulder = broad ? 0.188 : 0.16;
  const torso = new THREE.Matrix4().makeRotationX(lean).setPosition(0, hip, 0);
  const head = new THREE.Matrix4()
    .makeRotationFromEuler(
      new THREE.Euler(gesture === "work" ? 0.24 : 0.015, id % 2 ? -0.11 : 0.11, gesture === "think" ? 0.08 : 0),
    )
    .setPosition(new THREE.Vector3(0, 0.615, 0.019).applyMatrix4(torso));

  // Bake the pose and the fabric colours into one indexed mesh per participant.
  function add(g: THREE.BufferGeometry, color: number, frame?: THREE.Matrix4) {
    if (frame) g.applyMatrix4(frame);
    const n = g.getAttribute("position").count;
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) rgb.toArray(colors, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.deleteAttribute("uv");
    parts.push(g);
  }
  function oval(center: Point, radii: Point, color: number, frame?: THREE.Matrix4, roll = 0) {
    const segments = Math.max(...radii) > 0.09 ? 18 : 10;
    add(
      new THREE.SphereGeometry(1, segments, segments / 2 + 1)
        .scale(...radii)
        .rotateZ(roll)
        .translate(...center),
      color,
      frame,
    );
  }
  function limb(a: Point, b: Point, radius: number, color: number, frame?: THREE.Matrix4) {
    const direction = vec(b).sub(vec(a));
    const center = vec(a).lerp(vec(b), 0.5);
    const g = new THREE.CapsuleGeometry(radius, direction.length(), 3, 10);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.normalize()));
    add(g.translate(center.x, center.y, center.z), color, frame);
  }

  // The pelvis remains centred over the seat while the upper body leans in.
  oval([0, hip, 0], [0.17, 0.09, 0.122], pants);
  for (const side of [-1, 1]) {
    const x = side * 0.098;
    const step = seated ? 0.37 + side * 0.035 : side * 0.05;
    const knee: Point = [x * 1.05, seated ? 0.538 : 0.482, seated ? 0.359 : step + 0.023];
    const ankle: Point = [x * 1.18, 0.104, step];
    limb([x * 0.8, hip, 0], knee, 0.08, pants);
    limb(knee, ankle, 0.064, pants);
    const foot = new THREE.Matrix4().makeRotationY(side * 0.13).setPosition(ankle[0], 0, step);
    oval([0, 0.023, 0.045], [0.069, 0.023, 0.13], 0xffeed5, foot);
    oval([0, 0.06, 0.042], [0.066, 0.051, 0.126], shoe, foot);
    oval([0, 0.084, 0.001], [0.065, 0.057, 0.078], shoe, foot);
  }

  const profile = [
    new THREE.Vector2(0, 0.012),
    new THREE.Vector2(0.156, 0.016),
    new THREE.Vector2(0.18, 0.046),
    new THREE.Vector2(0.161, 0.159),
    new THREE.Vector2(0.184, 0.313),
    new THREE.Vector2(0.19, 0.374),
    new THREE.Vector2(0.172, 0.42),
    new THREE.Vector2(0.09, 0.459),
    new THREE.Vector2(0, 0.46),
  ];
  add(new THREE.LatheGeometry(profile, 20).scale(broad ? 1.1 : 1, 1, 0.68), top, torso);
  limb([0, 0.426, 0], [0, 0.52, 0.01], 0.069, skin, torso);
  oval([0, 0.45, 0], [0.103, 0.028, 0.084], trim, torso);
  if (id === 0 || id === 3) {
    for (const side of [-1, 1]) {
      oval([side * 0.06, 0.423, 0.073], [0.043, 0.065, 0.022], 0xfff4db, torso, -side * 0.54);
    }
  }

  for (const side of [-1, 1]) {
    const raised = side === -1 && gesture !== "work";
    const elbow: Point = seated
      ? [side * 0.25, 0.836, raised ? 0.25 : 0.198]
      : [side * 0.252, raised ? 1.083 : 1.014, raised ? 0.193 : 0.12];
    let hand: Point = [side * (side === 1 ? 0.19 : 0.111), seated ? 0.801 : 0.823, seated ? 0.495 : 0.33];
    if (raised && gesture === "think") hand = [-0.061, hip + 0.488, 0.18];
    if (raised && gesture === "talk") hand = [-0.32, hip + 0.493, 0.415];
    const wrist = vec(hand).lerp(vec(elbow), 0.15);
    const cuff = vec(hand).lerp(vec(elbow), id === 0 || id === 2 ? 0.48 : 0.28);
    limb([side * shoulder, hip + 0.383, lean * 0.38], elbow, broad ? 0.077 : 0.069, top);
    limb(elbow, [cuff.x, cuff.y, cuff.z], 0.061, top);
    limb([cuff.x, cuff.y, cuff.z], [wrist.x, wrist.y, wrist.z], 0.038, skin);
    const edge = cuff.clone().lerp(vec(elbow), 0.11);
    limb([cuff.x, cuff.y, cuff.z], [edge.x, edge.y, edge.z], 0.062, trim);
    oval(hand, raised ? [0.048, 0.067, 0.04] : [0.048, 0.037, 0.068], skin, undefined, raised ? -0.28 : 0);
    oval([hand[0] - side * 0.038, hand[1] + 0.012, hand[2] - 0.004], [0.024, 0.026, 0.034], skin);
  }

  // Shape the hair on the back and crown so it stays legible from the overhead camera.
  oval([0, 0, 0], [0.15, 0.167, 0.145], skin, head);
  add(
    new THREE.SphereGeometry(1, 24, 13, 0, Math.PI * 2, 0, 1.88)
      .scale(0.162, 0.177, 0.161)
      .rotateX(-0.58)
      .translate(0, 0.006, -0.011),
    hair,
    head,
  );
  if (id === 0) {
    oval([0, 0.142, -0.107], [0.069, 0.064, 0.071], 0xa56936, head);
    oval([0, 0.175, -0.12], [0.102, 0.087, 0.099], hair, head);
    oval([-0.059, 0.092, 0.09], [0.095, 0.046, 0.054], hair, head, 0.55);
  } else if (id === 1) {
    oval([0.02, 0.126, 0.06], [0.143, 0.067, 0.09], hair, head, -0.23);
  } else if (id === 2) {
    oval([0, -0.04, -0.093], [0.175, 0.226, 0.103], hair, head);
    for (const s of [-1, 1]) oval([0.142 * s, -0.074, 0], [0.054, 0.19, 0.105], hair, head, s * 0.066);
    oval([0.056, 0.107, 0.088], [0.115, 0.051, 0.066], hair, head, -0.54);
  } else {
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5;
      oval([Math.cos(a) * 0.104, 0.106, Math.sin(a) * 0.1 - 0.012], [0.068, 0.066, 0.066], hair, head);
    }
    oval([0, 0.14, -0.01], [0.116, 0.063, 0.114], hair, head);
  }
  for (const s of [-1, 1]) {
    oval([s * 0.145, -0.018, 0.002], [0.03, 0.04, 0.023], skin, head);
    if (id === 0) oval([s * 0.158, -0.052, 0.017], [0.012, 0.015, 0.012], 0xf5b33d, head);
    oval([s * 0.059, -0.012, 0.133], [0.011, 0.016, 0.009], 0x21181c, head);
    oval([s * 0.061, 0.02, 0.131], [0.025, 0.005, 0.008], hair, head, -s * 0.09);
    if (id === 1) {
      add(
        new THREE.TorusGeometry(0.05, 0.006, 6, 20)
          .scale(1, 0.87, 1)
          .rotateY(s * 0.19)
          .translate(s * 0.06, -0.008, 0.148),
        0x263139,
        head,
      );
      limb([s * 0.109, -0.006, 0.139], [s * 0.155, 0, 0], 0.005, 0x263139, head);
    }
  }
  if (id === 1) limb([-0.015, 0, 0.156], [0.015, 0, 0.156], 0.006, 0x263139, head);
  oval([0, -0.033, 0.142], [0.017, 0.017, 0.015], skin, head);
  const smile = new THREE.QuadraticBezierCurve3(
    vec([-0.028, -0.066, 0.132]),
    vec([0, -0.083, 0.135]),
    vec([0.028, -0.066, 0.132]),
  );
  add(new THREE.TubeGeometry(smile, 8, gesture === "talk" ? 0.008 : 0.004, 5), 0x763331, head);

  const group = new THREE.Group();
  const character = new THREE.Mesh(
    mergeGeometries(parts),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 }),
  );
  character.castShadow = true;
  character.receiveShadow = true;
  group.add(character);
  return group;
}
