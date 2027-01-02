import * as T from "three";
import { buildRoom, spots } from "./room";

export type Mark = [number, number, number];
export interface View {
  phase: number;
  focus: number;
  run: number;
  stop: number;
  width: number;
  depth: number;
  flow: boolean;
  ai: boolean;
  showPeople: boolean;
  marking: boolean;
  pin: Mark | null;
}
const clamp = T.MathUtils.clamp;
const origin = new T.Vector3(0, 1.29, 0);
const point = (m: Mark) => new T.Vector3(...m);
const centres = spots.map(point);
const views = [
  [-3.06, 0.86, 0.83],
  [0.04, 1.47, -2.68],
  [0.09, 0.82, 0.82],
  [3.22, 0.76, 1.34],
] as Mark[];
const poses = [
  [0.94, 0.41],
  [-0.17, 0.32],
  [0.62, 0.88],
  [0.51, 0.71],
];
const lineColors = [0x2c816c, 0xb46337, 0x6654d3];
const Pi = Math.PI;
export function openSpace(
  canvas: HTMLCanvasElement,
  labels: HTMLElement[],
  initial: View,
  onPick: (zone: number) => void,
  onMark: (p: Mark) => void,
  onMove: () => void,
) {
  const engine = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  engine.shadowMap.enabled = true;
  engine.shadowMap.type = T.PCFSoftShadowMap;
  engine.shadowMap.autoUpdate = false;
  engine.shadowMap.needsUpdate = true;
  const scene = new T.Scene();
  const cam = new T.OrthographicCamera(-7, 7, 5, -5, 0.1, 90);
  const sky = new T.HemisphereLight(0xf7f8ff, 0xffe5ca, 1.63);
  const sun = new T.DirectionalLight(0xfff4e6, 1.66);
  sun.position.set(-4, 10, 5.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7.8, right: 7.8, bottom: -8, top: 8, near: 0.1, far: 38 });
  sun.shadow.normalBias = 0.018;
  sun.shadow.bias = -0.00013;
  sun.shadow.radius = 3;
  const fill = new T.DirectionalLight(0xe8f2ff, 0.5);
  fill.position.set(4, 3, 4);
  scene.add(sky, sun, fill);
  const room = buildRoom(scene);
  const routes = new T.Group();
  const packets: { mesh: T.Mesh; path: T.CatmullRomCurve3 }[] = [];
  const route = (points: Mark[], color: number) => {
    const path = new T.CatmullRomCurve3(points.map(point));
    const wire = new T.Mesh(new T.TubeGeometry(path, 48, 0.019, 6, false), new T.MeshBasicMaterial({ color }));
    const mesh = new T.Mesh(new T.SphereGeometry(0.077, 12, 9), new T.MeshBasicMaterial({ color }));
    routes.add(wire, mesh);
    packets.push({ mesh, path });
  };
  route(
    [
      [-3.81, 1.33, 1],
      [-2.8, 2.29, -1.35],
      [0.12, 1.97, -3.2],
    ],
    lineColors[0]!,
  );
  route(
    [
      [0.1, 1.97, -3.2],
      [0.5, 2.25, -1.54],
      [-0.1, 1.2, 0.7],
    ],
    lineColors[2]!,
  );
  route(
    [
      [-0.1, 1.2, 0.7],
      [1.48, 2, 0.09],
      [3.4, 1.34, 0.45],
    ],
    lineColors[1]!,
  );
  scene.add(routes);
  let state = initial,
    frame = 0,
    then = 0,
    trial = -1,
    stopped = false;
  let width = 0,
    height = 0,
    scale = 1,
    yaw = 0.53,
    pitch = 0.55,
    focus = -2;
  const target = origin.clone();
  let goal = { scale, yaw, pitch, at: target.clone() };
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ray = new T.Raycaster();
  function aim(i: number) {
    focus = i;
    goal = {
      scale: i < 0 ? 1 : i === 2 ? 1.77 : 1.86,
      yaw: i < 0 ? 0.53 : poses[i]![0]!,
      pitch: i < 0 ? 0.55 : poses[i]![1]!,
      at: i < 0 ? origin.clone() : point(views[i]!),
    };
    goal.yaw += Math.round((yaw - goal.yaw) / (Pi * 2)) * Pi * 2;
    if (reduced) {
      yaw = goal.yaw;
      pitch = goal.pitch;
      scale = goal.scale;
      target.copy(goal.at);
    }
    invalidate();
  }
  function invalidate() {
    if (!frame && !stopped) frame = requestAnimationFrame(paint);
  }
  function pinTag(i: number, v: T.Vector3, enabled: boolean) {
    const el = labels[i];
    if (!el) return;
    const p = v.clone().project(cam),
      x = (p.x * 0.5 + 0.5) * width,
      y = (-p.y * 0.5 + 0.5) * height;
    el.hidden = !enabled || x < 18 || x > width - 16 || y < 31 || y > height - 15;
    const edge = i === 5 ? Math.min(width / 2, el.offsetWidth / 2 + 9) : 51;
    el.style.left = clamp(x, edge, width - edge) + "px";
    el.style.top = y + "px";
  }
  function paint(now: number) {
    frame = 0;
    if (!width || !height) return;
    const coef = 1 - Math.exp(-Math.min(now - then, 240) / 138);
    then = now;
    const distance =
      Math.abs(yaw - goal.yaw) +
      Math.abs(pitch - goal.pitch) +
      Math.abs(scale - goal.scale) +
      target.distanceTo(goal.at);
    if (distance > 0.002) invalidate();
    const t = distance < 0.002 ? 1 : coef;
    yaw += (goal.yaw - yaw) * t;
    pitch += (goal.pitch - pitch) * t;
    scale += (goal.scale - scale) * t;
    target.lerp(goal.at, t);
    const size = Math.max((13.86 * height) / width, 9.65) / scale;
    cam.top = size * 0.5;
    cam.bottom = -cam.top;
    cam.right = (cam.top * width) / height;
    cam.left = -cam.right;
    cam.position.setFromSphericalCoords(23, Pi / 2 - pitch, yaw).add(target);
    cam.lookAt(target);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    if (routes.visible) {
      for (const [idx, p] of packets.entries())
        p.mesh.position.copy(p.path.getPointAt(reduced ? 0.52 : (now / 3100 + idx * 0.31) % 1));
      if (!reduced) invalidate();
    }
    let progress = 0;
    if (trial >= 0) {
      const u = clamp((now - trial) / 2900, 0, 1);
      progress = u;
      if (!reduced && u < 1) invalidate();
      engine.shadowMap.needsUpdate = true;
      if (u >= 1) trial = -1;
    }
    const testing = state.phase >= 3;
    room.tape.visible = !testing;
    room.rails.visible = testing;
    if (testing) {
      if (!state.run) progress = 0;
      else if (trial < 0 || reduced) progress = 1;
      const scale = 1.95 / 130;
      const pass = state.stop >= Pi / 2;
      room.rails.scale.set(state.width * scale, 1, state.width * scale);
      room.patch.color.setHex(state.run ? (pass ? 0x5bb98d : 0xfe6e47) : 0xffbd68);
      room.guideColor.color.setHex(state.run ? (pass ? 0x20855c : 0xe44723) : 0xde7638);
      room.cart.scale.z = (state.depth * scale) / 0.8;
      const rotation = Math.min(state.stop, (clamp((progress - 0.24) / 0.52, 0, 1) * Pi) / 2);
      room.cart.position.set(
        3.38 - 0.42 * (1 - Math.min(1, progress / 0.24)),
        0.01,
        1.99 - (pass ? clamp((progress - 0.76) / 0.24, 0, 1) * 1.45 : 0),
      );
      room.cart.rotation.y = rotation;
    } else {
      room.cart.scale.z = 1;
      room.cart.position.set(3.18, 0.01, -0.06);
      room.cart.rotation.y = -0.13;
    }
    engine.render(scene, cam);
    centres.forEach((pt, i) => {
      const v = i === 3 ? room.cart.position.clone().add(new T.Vector3(0, 1.99, 0)) : pt;
      pinTag(i, v, (!state.marking && focus < 0 && scale < 1.6) || (focus === i && scale < 1.45));
    });
    if (state.pin) pinTag(4, point(state.pin), true);
    else if (labels[4]) labels[4].hidden = true;
    const panels: Mark[] = [
      [-3.85, 1.81, 0.72],
      [0, 1.74, -3.39],
      [0.08, 1.18, 0.9],
      [3.42, 0.1, 2.96],
    ];
    const current = [0, 1, 2, 3, 3][state.phase]!;
    pinTag(5, point(panels[current]!), focus === current && scale > 1.25 && !state.flow && !state.marking);
  }
  function set(v: View) {
    if (
      v.depth !== state.depth ||
      v.phase !== state.phase ||
      state === initial ||
      state.showPeople !== v.showPeople
    ) {
      room.phase(v.phase);
      room.people.visible = v.showPeople;
      engine.shadowMap.needsUpdate = true;
    }
    if (v.run !== state.run || v.phase !== state.phase || (state === initial && v.run)) {
      trial = v.run && v.phase === 4 ? performance.now() : -1;
      engine.shadowMap.needsUpdate = true;
    }
    room.traces.visible = v.ai;
    routes.visible = v.flow;
    if (v.focus !== state.focus || focus === -2) aim(v.focus);
    state = v;
    invalidate();
  }
  const resize = new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (width && height) {
      engine.setPixelRatio(Math.min(devicePixelRatio, 1.7));
      engine.setSize(width, height, false);
      invalidate();
    }
  });
  resize.observe(canvas);
  const active = new Map<number, T.Vector2>();
  let moved = false,
    wasPinch = false;
  function start(e: PointerEvent) {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    active.set(e.pointerId, new T.Vector2(e.clientX, e.clientY));
    wasPinch = active.size > 1;
    moved = wasPinch;
    canvas.style.cursor = state.marking ? "crosshair" : "grabbing";
  }
  function drag(e: PointerEvent) {
    const last = active.get(e.pointerId);
    if (!last) return;
    const cur = new T.Vector2(e.clientX, e.clientY);
    const other = [...active.values()].find((p) => p !== last);
    if (other) {
      zoom(cur.distanceTo(other) / Math.max(last.distanceTo(other), 2));
      moved = true;
    } else if (moved || cur.distanceTo(last) > 4) {
      if (!moved) onMove();
      moved = true;
      goal.yaw -= (cur.x - last.x) * 0.006;
      goal.pitch = clamp(goal.pitch + (cur.y - last.y) * 0.006, 0.18, 1.54);
      invalidate();
    } else return;
    last.copy(cur);
  }
  function end(e: PointerEvent) {
    if (!active.delete(e.pointerId)) return;
    canvas.style.cursor = "";
    if (moved || wasPinch || e.type === "pointercancel") return;
    const rect = canvas.getBoundingClientRect();
    const uv = new T.Vector2(
      ((e.clientX - rect.left) / width) * 2 - 1,
      1 - (2 * (e.clientY - rect.top)) / height,
    );
    ray.setFromCamera(uv, cam);
    const hits = ray.intersectObjects(scene.children, true);
    const found = hits.find((hit) => {
      let o: T.Object3D | null = hit.object;
      while (o) {
        if (!o.visible) return false;
        o = o.parent;
      }
      return hit.object instanceof T.Mesh && !(hit.object.material as T.Material).transparent;
    });
    if (!found) return;
    const p = found.point;
    if (state.marking) {
      onMark(p.toArray());
      return;
    }
    const zone = p.x < -2 ? 0 : p.z < -2 ? 1 : p.x > 1.97 ? 3 : 2;
    onPick(zone);
  }
  function zoom(amount: number) {
    goal.scale = clamp(goal.scale * amount, 0.63, 3.3);
    invalidate();
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.0011));
  }
  canvas.addEventListener("pointerdown", start);
  canvas.addEventListener("pointermove", drag);
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("wheel", wheel, { passive: false });
  set(initial);
  return {
    set,
    zoom,
    aim,
    top() {
      aim(-1);
      goal.pitch = 1.52;
      goal.yaw = 0;
      invalidate();
    },
    rotate(delta: number) {
      goal.yaw += delta;
      invalidate();
    },
    dispose() {
      stopped = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      canvas.removeEventListener("pointerdown", start);
      canvas.removeEventListener("pointermove", drag);
      canvas.removeEventListener("pointerup", end);
      canvas.removeEventListener("pointercancel", end);
      canvas.removeEventListener("wheel", wheel);
      scene.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        o.geometry.dispose();
        for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
          mat.map?.dispose();
          mat.dispose();
        }
      });
      sun.shadow.dispose();
      engine.dispose();
    },
  };
}
