import * as THREE from "three";
import { disposeViewxSafe } from "@/lib/avatar-3d/viewx-sculpt";
import type { ViewxFaceUpdater } from "@/lib/avatar-3d/viewx-head-rig";
import { AVATAR_PERSONA_PRESETS } from "../avatar-3d-catalog";
import { buildCustomizableAvatar } from "../spatial-office-builder";
import type { AvatarMotion } from "./motion";
import { needsPortrait, PortraitBudget, type PortraitFrame } from "./portrait-budget";

interface Portrait {
  canvas: HTMLCanvasElement;
  motion: AvatarMotion;
  id: string;
  speaking: () => boolean;
  failed: () => void;
}

// A single WebGL context and at most one rig per catalogue entry. Draw sequentially
// into visible tiles so layout changes never require a new peer connection.
function studio() {
  // The WebGL surface is copied to a separate 2D canvas for each participant.
  // Avoid a multisample resolve on every copy, especially on software GPUs.
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 8);
  camera.position.set(0, 1.37, 1.58);
  const key = new THREE.DirectionalLight(0xfff0db, 1.8);
  key.position.set(3, 5, 4);
  const rim = new THREE.DirectionalLight(0xbfcfff, 1.5);
  rim.position.set(-3, 2, -2);
  scene.add(new THREE.HemisphereLight(0xfffaff, 0xb7c9ff, 1.8), key, rim);
  const rigs = new Map<string, THREE.Group>();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const views = new Set<(now: number) => boolean>();
  const budget = new PortraitBudget();
  let loop = 0;
  function tick(now: number) {
    if (!document.hidden) budget.render(now, views);
    if (views.size) loop = requestAnimationFrame(tick);
  }

  return ({ canvas, motion, id, speaking, failed }: Portrait) => {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    let visible = true;
    const observer = typeof IntersectionObserver === "function"
      ? new IntersectionObserver(([entry]) => { visible = !!entry?.isIntersecting; }) : undefined;
    observer?.observe(canvas);
    let last = 0;
    let previous: PortraitFrame | undefined;
    let yaw = 0, pitch = 0, roll = 0;
    const offset = id.length * 123;
    const draw = (now: number) => {
      if (!visible || !canvas.clientHeight) return false;
      const talking = speaking();
      const { fps, size } = budget.quality(views.size, canvas.clientHeight < 200, talking, reduced.matches);
      if (last && now - last < 1000 / fps - 1) return false;
      const { preset, pose } = motion.read(id, now);
      const persona = AVATAR_PERSONA_PRESETS.find((p) => p.id === preset) ?? AVATAR_PERSONA_PRESETS[0]!;
      const turn = Number(canvas.dataset.turn ?? 0);
      const quiet = reduced.matches || budget.overloaded;
      const frame = { preset: persona.id, turn, talking, pose };
      // A constrained device needs occasional samples to detect recovery.
      const probe = !reduced.matches && now - last >= 1500;
      if (quiet && !probe && canvas.width === size && !needsPortrait(previous, frame)) return false;
      const dt = now - last;
      last = now;
      previous = quiet ? frame : undefined;
      let rig = rigs.get(persona.id);
      try {
        if (!rig) {
          rig = buildCustomizableAvatar({ ...persona.config, badgeTitle: "" }, {
            name: "", hideNameplate: true, omitGroundRings: true,
          });
          rigs.set(persona.id, rig);
        }
        const head = rig.getObjectByName("headGroup")!;
        const t = quiet ? 0 : (now + offset) / 1000;
        const smooth = quiet ? 1 : 1 - Math.exp(-dt / 65);
        yaw += ((pose?.yaw ?? Math.sin(t * 0.8) * 0.06) - yaw) * smooth;
        pitch += ((pose?.pitch ?? Math.sin(t * 2) * 0.025) - pitch) * smooth;
        roll += ((pose?.roll ?? 0) - roll) * smooth;
        head.rotation.set(pitch, yaw + turn, roll, "YXZ");
        const update = head.userData.updateViewxFace as ViewxFaceUpdater;
        update({
          blink: pose?.blink ?? Math.max(0, 1 - Math.abs(t % 4 - 2) * 12),
          gazeX: pose?.gazeX ?? 0,
          smile: pose?.smile ?? 0.28,
          mouth: pose?.mouth ?? (talking ? 0.42 + 0.29 * Math.sin(t * 24) : 0),
        });
        if (renderer.domElement.width !== size) renderer.setSize(size, size, false);
        if (canvas.width !== size) canvas.width = canvas.height = size;
        scene.add(rig);
        renderer.render(scene, camera);
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(renderer.domElement, 0, 0);
        canvas.dataset.preset = persona.id;
      } catch {
        views.delete(draw);
        failed();
      } finally {
        if (rig) scene.remove(rig);
      }
      return true;
    };
    views.add(draw);
    if (views.size === 1) loop = requestAnimationFrame(tick);
    return () => {
      observer?.disconnect();
      views.delete(draw);
      if (views.size) return;
      cancelAnimationFrame(loop);
      for (const rig of rigs.values()) disposeViewxSafe(rig);
      renderer.dispose();
      renderer.forceContextLoss();
      shared = undefined;
    };
  };
}

let shared: ReturnType<typeof studio> | undefined;
export function mountPortrait(view: Portrait) {
  shared ??= studio();
  return shared(view);
}
