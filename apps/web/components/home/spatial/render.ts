import * as T from "three";
import { makeCampus } from "./campus";
export function renderCampus(
  canvas: HTMLCanvasElement,
  tags: HTMLElement[],
  select: (i: number) => void,
  { preset, lowPower, personal, stage }: { preset: number; lowPower: boolean; personal: boolean; stage: number },
) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: !lowPower, powerPreference: "low-power" });
  if (!context) throw new Error("WebGL 2 unavailable");
  const engine = new T.WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: !lowPower,
    powerPreference: "low-power",
  });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-11, 11, 5, -5, 0.1, 90);
  const model = makeCampus(preset, stage, personal);
  const key = new T.DirectionalLight(0xfff4e7, 1.78);
  key.position.set(-5, 12, 6);
  key.castShadow = !lowPower;
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 0.1, far: 35 });
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.016;
  key.shadow.bias = -0.00016;
  const fill = new T.DirectionalLight(0xd7ecff, 0.45);
  fill.position.set(5, 4, 3);
  const floor = new T.Mesh(new T.PlaneGeometry(48, 30), new T.ShadowMaterial({ opacity: 0.085, color: 0x5c432b }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = new T.Box3().setFromObject(model).min.y - 0.01;
  floor.receiveShadow = true;
  engine.shadowMap.enabled = !lowPower;
  engine.shadowMap.autoUpdate = false;
  engine.shadowMap.type = T.PCFSoftShadowMap;
  engine.shadowMap.needsUpdate = true;
  scene.add(model, key, fill, floor, new T.HemisphereLight(0xfffdff, 0xffe2c2, 1.66));
  let zone = -1,
    yaw = 0.21,
    angle = 0.5,
    scale = 1,
    cx = 0,
    targetX = 0,
    targetScale = 1,
    frame = 0,
    stamp = 0;
  const clamp = T.MathUtils.clamp;
  const still = lowPower || matchMedia("(prefers-reduced-motion: reduce)").matches;
  function redraw() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function paint(time: number) {
    frame = 0;
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    const rate = still ? 1 : 1 - Math.exp(-clamp(time - stamp, 8, 48) / 90);
    stamp = time;
    cx += (targetX - cx) * rate;
    scale += (targetScale - scale) * rate;
    const ratio = width / height;
    const w = Math.max(22.3, ratio * (8.1 + Math.abs(yaw) * 6)) / scale,
      h = w / ratio;
    const y = 1.42 + h * 0.034;
    camera.position.set(
      cx + 35 * Math.sin(yaw) * Math.cos(angle),
      y + 35 * Math.sin(angle),
      35 * Math.cos(yaw) * Math.cos(angle),
    );
    camera.lookAt(cx, y, 0);
    Object.assign(camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const [i, tag] of tags.entries()) {
      const p = new T.Vector3((i - 1) * 6.6, 3.75, -1.1).project(camera);
      tag.hidden = zone !== -1 && zone !== i;
      const m = tag.offsetWidth / 2 + 3;
      const anchored = width < 625 && zone < 0;
      const x = anchored ? ((i + 0.5) * width) / 3 : width * (1 + p.x) * 0.5;
      tag.style.left = clamp(x, m, width - m) + "px";
      tag.style.top =
        clamp(height * (1 - p.y) * 0.5 - (anchored && width < 340 && i === 1 ? 25 : 0), 36, height - 40) + "px";
    }
    engine.render(scene, camera);
    if (!canvas.dataset.painted) canvas.dataset.painted = "true";
    if (Math.abs(cx - targetX) + Math.abs(scale - targetScale) > 0.001) redraw();
  }
  const observer = new ResizeObserver(() => {
    engine.setPixelRatio(lowPower ? 1 : Math.min(1.75, Math.max(1.25, window.devicePixelRatio)));
    engine.setSize(Math.max(canvas.clientWidth, 1), Math.max(canvas.clientHeight, 1), false);
    redraw();
  });
  observer.observe(canvas);
  let press: { x: number; y: number; yaw: number; angle: number } | null = null;
  const down = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    press = { x: e.clientX, y: e.clientY, yaw, angle };
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!press || !e.isPrimary) return;
    yaw = clamp(press.yaw + (press.x - e.clientX) * 0.005, -0.68, 0.68);
    angle = clamp(press.angle + (e.clientY - press.y) * 0.004, 0.3, 1);
    redraw();
  };
  const up = (e: PointerEvent) => {
    if (!press || !e.isPrimary) return;
    const click = Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5;
    press = null;
    if (!click) return;
    const box = canvas.getBoundingClientRect(),
      ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(((e.clientX - box.x) / box.width) * 2 - 1, 1 - ((e.clientY - box.y) / box.height) * 2),
      camera,
    );
    const hit = ray.intersectObject(model, true)[0];
    if (hit) select(clamp(Math.round(hit.point.x / 6.6) + 1, 0, 2));
  };
  const cancel = () => {
    press = null;
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  function focus(i: number) {
    zone = i;
    targetX = i < 0 ? 0 : (i - 1) * 6.6;
    targetScale = i < 0 ? 1 : 1.35;
    yaw = i < 0 ? 0.21 : i === 0 ? 0.27 : -0.21;
    angle = 0.5;
    redraw();
  }
  function dispose() {
    delete canvas.dataset.painted;
    observer.disconnect();
    cancelAnimationFrame(frame);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", cancel);
    scene.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose();
        const materials: T.Material[] = Array.isArray(obj.material) ? obj.material : [obj.material];
        materials.forEach((m) => m.dispose());
      }
    });
    key.shadow.dispose();
    engine.dispose();
  }
  return { dispose, focus };
}
