import { loadForma } from "./vendor/forma/lib/edge.mjs";

function spacecraft(width, depth, height, profile) {
  // Forma is Z-up. Build the hull on a unit-height lathe, then size it to the model envelope.
  const outline = profile === "transport"
    ? [[0.28, 0], [0.40, 0.06], [0.50, 0.18], [0.43, 0.54], [0.29, 0.81], [0.07, 0.99], [0, 1]]
    : [[0.31, 0], [0.50, 0.08], [0.30, 0.22], [0.23, 0.48], [0.19, 0.72], [0.05, 0.96], [0, 1]];
  const hull = outline.map(([radial, vertical]) => `(${radial},${vertical})`).join(",");
  const tint = profile === "transport" ? "0.72, 0.67, 0.56" : "0.55, 0.67, 0.80";
  return `revolve([${hull}], segs=48) | scale(${width}, ${depth}, ${height}) | color(${tint})`;
}

const wasmUrl = new URL("./vendor/forma/wasm/forma.wasm", import.meta.url);

self.onmessage = async ({ data }) => {
  try {
    const { shape, width, depth, height, hole, wall, profile } = data;
    if (!["box", "cylinder", "housing", "spacecraft"].includes(shape)
        || (profile !== undefined && (shape !== "spacecraft" || !["explorer", "transport"].includes(profile)))
        || (shape === "spacecraft" && hole !== 0)
        || ![width, depth, height, wall].every((n) => Number.isFinite(n) && n >= .5 && n <= 2500)
        || !Number.isFinite(hole) || hole < 0 || hole > 1500
        || (shape !== "spacecraft" && hole >= (shape === "cylinder" ? width : Math.min(width, depth)) - .1)
        || (shape === "housing" && (wall * 2 >= Math.min(width, depth) || wall >= height || hole >= Math.min(width, depth) - 2 * wall))) {
      throw new Error("尺寸、壁厚或孔径不适合当前几何，请调整后重试。");
    }
    const primitive = shape === "spacecraft" ? spacecraft(width, depth, height, profile)
      : shape === "cylinder" ? `cyl(${width / 2}, ${height}, segs=48, z0=0)`
        : `box(${width}, ${depth}, ${height}, z0=0)`;
    const pocket = shape === "housing" ? ` | cut(box(${width - 2 * wall}, ${depth - 2 * wall}, ${height}, z0=-${wall}))` : "";
    const bore = hole > 0 ? ` | cut(cyl(${hole / 2}, ${height + 2}, segs=48, z0=-1))` : "";
    const engine = await loadForma(fetch(wasmUrl));
    const session = engine.createSession();
    try {
      const result = session.eval(`units("mm")\npart = ${primitive}${pocket}${bore}`, { strict: true });
      const part = result.parts.part;
      if (!result.ok || !part?.watertight || part.non_manifold_edges || part.boundary_edges) {
        throw new Error("Forma 几何检查未通过，请调整尺寸后重试。");
      }
      const glb = Uint8Array.from(session.exportBytes("glb", { part: "part" })).buffer;
      self.postMessage({ glb, triangles: part.tris }, [glb]);
    } finally {
      session.free();
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Forma 生成失败。" });
  }
};
