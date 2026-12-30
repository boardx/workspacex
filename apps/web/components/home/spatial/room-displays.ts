import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Light, RoomSignal } from "./room-signals";

// The surfaces and pendants live in the model, so furniture, camera movement,
// occlusion and pointer picking apply to them exactly as to the rest of the room.
type Mount = [x: number, y: number, z: number, width: number, lampX: number, lampZ: number];
const mounts: Mount[][] = [
  [
    [-7.06, 1.91, -2.54, 4.05, -4.45, -1.52],
    [-0.39, 1.89, -2.57, 4.1, 2.23, -1.4],
    [6.77, 2, -2.5, 3.76, 9.22, -1.48],
  ],
  [
    [-6.05, 1.92, -1.87, 3.66, -8.67, -1.18],
    [0, 1.88, -1.77, 3.9, 2.47, -1.22],
    [6.52, 2.04, -1.64, 3.76, 9.03, -1.22],
  ],
  [
    [-6.56, 1.96, -2.24, 3.85, -4.03, -1.87],
    [0, 1.72, -2.36, 3.74, 2.42, -1.14],
    [6.05, 1.91, -1.45, 3.81, 8.58, -1.05],
  ],
];
const shades: Record<Light, string> = {
  off: "#efe4cb",
  live: "#8856ed",
  unread: "#26acef",
  pending: "#ffac18",
  permission: "#fa4a39",
};
const badgeRect = { x: 504, y: 75, width: 240, height: 88 };
const baseInk = { team: "#10665c", ai: "#efeaff", mine: "#804113" };

function paintBoard(ctx: CanvasRenderingContext2D, signal: RoomSignal, small: boolean) {
  const { lane, light, headline, caption, badge } = signal;
  const dark = lane === "ai";
  const ink = baseInk[lane];
  const accent = light === "off" ? ink : light === "live" && !dark ? "#129b8f" : shades[light];
  const bg = ctx.createLinearGradient(0, 0, 768, 360);
  bg.addColorStop(0, dark ? "#31235f" : "#fffefa");
  bg.addColorStop(1, dark ? "#503b91" : lane === "team" ? "#e3f7f2" : "#fff0d2");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 768, 360);
  const text = (label: string, x: number, y: number, size: number, width: number, color: string, weight = 650) => {
    ctx.font =
      weight + " " + size + 'px -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    const chars = Array.from(label.slice(0, 96));
    let fit = chars.join("");
    if (ctx.measureText(fit).width > width) {
      while (chars.length && ctx.measureText(chars.join("") + "…").width > width) chars.pop();
      fit = chars.join("") + "…";
    }
    ctx.fillText(fit, x, y);
  };
  const dot = (x: number, y: number, radius: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fill();
  };
  // Each room keeps its own symbol, even with the lamp off or colours unavailable.
  ctx.save();
  ctx.translate(small ? 381 : 110, small ? 178 : 118);
  if (small) ctx.scale(1.85, 1.85);
  dot(0, 0, 76, dark ? "#6653aa" : lane === "team" ? "#beede0" : "#ffdda2");
  ctx.lineWidth = 12;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = ink;
  if (light === "permission") {
    ctx.strokeStyle = "#ba301e";
    ctx.stroke(new Path2D("M-16 -28V28 M16 -28V28"));
  } else if (light === "pending") {
    ctx.beginPath();
    ctx.arc(0, 0, 37, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.stroke(new Path2D("M0 -19V2L15 12"));
  } else if (lane === "mine" && light === "unread") {
    ctx.stroke(new Path2D("M-36 22H36L27 5V-9A27 27 0 0 0 -27 -9V5Z M-7 39H7"));
  } else if (lane === "team" && light === "live") {
    ctx.stroke(new Path2D("M-43 -26H10V26H-43Z M10 -8L42 -25V25L10 8Z"));
  } else if (lane === "team") {
    ctx.stroke(new Path2D("M-39 -29 H38 V19 H-6 L-29 37 V19 H-39 Z"));
    for (const x of [-18, 0, 18]) dot(x, -5, 5, ink);
  } else if (dark) {
    ctx.fillStyle = ink;
    ctx.fill(new Path2D("M0 -48 Q6 -6 46 0 Q7 6 0 48 Q-7 6 -46 0 Q-7 -7 0 -48"));
    dot(32, -32, 7, "#b3ffef");
  } else {
    ctx.stroke(new Path2D("M-36 0 L-9 28 L38 -24"));
  }
  ctx.restore();
  if (small) return;
  text(headline, 207, 121, badge ? 68 : 78, badge ? 297 : 470, dark ? "#ffffff" : ink, 750);
  if (!badge) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.stroke(new Path2D("M675 85 H715 V125 M715 85 L668 132"));
  }
  ctx.fillStyle = dark ? "#7a69bf" : "#1f273b20";
  ctx.fillRect(45, 211, 676, 4);
  text(caption, 44, 282, 61, 678, dark ? "#f3efff" : "#27343e", 600);
  if (badge) {
    ctx.fillStyle = "#d8effc";
    ctx.beginPath();
    ctx.roundRect(badgeRect.x, badgeRect.y, badgeRect.width, badgeRect.height, 30);
    ctx.fill();
    text(badge, 522, 119, 46, 207, "#135079");
  }
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 16, 360);
}

function createHalo() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "#ffffffff");
  gradient.addColorStop(0.48, "#ffffff66");
  gradient.addColorStop(1, "#ffffff00");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new T.CanvasTexture(canvas);
  const material = new T.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  material.addEventListener("dispose", () => texture.dispose());
  const halo = new T.Sprite(material);
  halo.scale.setScalar(1.72);
  halo.raycast = () => {};
  return halo;
}

function makeDisplay(root: T.Group, [x, y, z, width, lx, lz]: Mount, index: number) {
  const height = width * 0.469;
  const frame = new T.Mesh(
    new RoundedBoxGeometry(width + 0.155, height + 0.155, 0.15, 2, 0.064),
    new T.MeshStandardMaterial({ color: index === 1 ? 0x2f3044 : 0x966a44 }),
  );
  frame.position.set(x, y, z);
  root.add(frame);
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas rendering unavailable");
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({ map, toneMapped: false });
  material.addEventListener("dispose", () => map.dispose());
  const board = new T.Mesh(new T.PlaneGeometry(width, height), material);
  board.name = "room-board-" + index;
  board.position.set(x, y, z + 0.077);
  root.add(board);
  const lamp = new T.Group();
  lamp.position.set(lx, 2.32, lz);
  root.add(lamp);
  const bronze = new T.MeshStandardMaterial({ color: 0x98632d, roughness: 0.43 });
  const arm = new T.Mesh(new T.BoxGeometry(0.07, 0.07, 1.05), bronze);
  arm.position.set(0, 0.86, -0.49);
  const cord = new T.Mesh(new T.CylinderGeometry(0.022, 0.022, 0.59, 10), bronze);
  cord.position.y = 0.56;
  const cap = new T.Mesh(new T.CylinderGeometry(0.12, 0.275, 0.18, 24), bronze);
  cap.position.y = 0.29;
  const bulb = new T.Mesh(new T.SphereGeometry(0.314, 24, 16), new T.MeshBasicMaterial());
  bulb.name = "room-lamp-" + index;
  const halo = createHalo();
  lamp.add(arm, cord, cap, bulb, halo);
  let last = "";
  let hasBadge = false;
  return {
    board,
    bulb,
    // A badge describes other items. It opens the room, never the unrelated primary link.
    onBadge(uv?: T.Vector2) {
      if (!hasBadge || !uv) return false;
      const dx = uv.x * canvas.width - badgeRect.x;
      const dy = (1 - uv.y) * canvas.height - badgeRect.y;
      return dx >= 0 && dx <= badgeRect.width && dy >= 0 && dy <= badgeRect.height;
    },
    update(signal: RoomSignal, small: boolean) {
      const key = JSON.stringify([signal, small]);
      if (last === key) return false;
      last = key;
      hasBadge = !small && !!signal.badge;
      const colour = signal.light === "live" && index === 0 ? "#12c895" : shades[signal.light];
      bulb.material.color.set(colour);
      halo.material.color.set(colour);
      halo.visible = signal.light !== "off";
      paintBoard(ctx, signal, small);
      map.needsUpdate = true;
      return true;
    },
  };
}

export function mountDisplays(root: T.Group, preset: number) {
  const boards = (mounts[preset] ?? mounts[0]!).map((pose, index) => makeDisplay(root, pose, index));
  return {
    hit(object: T.Object3D, uv?: T.Vector2) {
      const index = boards.findIndex(({ board, bulb }) => board === object || bulb === object);
      const display = boards[index];
      if (!display) return;
      return { index, direct: display.board === object && !display.onBadge(uv) };
    },
    update(signals: readonly RoomSignal[], small: boolean) {
      let changed = false;
      boards.forEach((display, i) => {
        const signal = signals[i];
        if (signal && display.update(signal, small)) changed = true;
      });
      return changed;
    },
  };
}
