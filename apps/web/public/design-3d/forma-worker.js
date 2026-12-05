import { loadForma } from "./vendor/forma/lib/edge.mjs";

const wasmUrl = new URL("./vendor/forma/wasm/forma.wasm", import.meta.url);

self.onmessage = async ({ data }) => {
  try {
    const { shape, width, depth, height, hole, wall } = data;
    if (!["box", "cylinder", "housing"].includes(shape)
        || ![width, depth, height, wall].every((n) => Number.isFinite(n) && n >= .5 && n <= 2500)
        || !Number.isFinite(hole) || hole < 0 || hole >= (shape === "cylinder" ? width : Math.min(width, depth)) - .1
        || (shape === "housing" && (wall * 2 >= Math.min(width, depth) || wall >= height || hole >= Math.min(width, depth) - 2 * wall))) {
      throw new Error("尺寸、壁厚或孔径不适合当前几何，请调整后重试。");
    }
    const primitive = shape === "cylinder" ? `cyl(${width / 2}, ${height}, segs=48, z0=0)` : `box(${width}, ${depth}, ${height}, z0=0)`;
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
