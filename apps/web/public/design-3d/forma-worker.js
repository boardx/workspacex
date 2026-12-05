import { loadForma } from "./vendor/forma/lib/edge.mjs";

const wasmUrl = new URL("./vendor/forma/wasm/forma.wasm", import.meta.url);

self.onmessage = async ({ data }) => {
  try {
    const { width, depth, height, diameter } = data;
    const dimensions = [[width, 24, 100], [depth, 20, 80], [height, 8, 60], [diameter, 3, 65]];
    if (!dimensions.every(([n, min, max]) => Number.isFinite(n) && n >= min && n <= max && Number.isInteger(n * 2))) {
      throw new Error("请输入有效尺寸，精度为 0.5 mm。");
    }
    if (diameter > Math.min(width, depth) - 6) {
      throw new Error("孔径需比壳体最短边小至少 6 mm。");
    }
    const wall = 2;
    const code = [
      'units("mm")',
      `shell = box(${width}, ${depth}, ${height}, z0=0)` +
      ` | cut(box(${width - 2 * wall}, ${depth - 2 * wall}, ${height}, z0=-${wall}))` +
      ` | cut(cyl(${diameter / 2}, 8, segs=48, z0=${height - 4}))`,
    ].join("\n");
    const engine = await loadForma(fetch(wasmUrl));
    const session = engine.createSession();
    try {
      const result = session.eval(code, { strict: true });
      const part = result.parts.shell;
      if (!result.ok || !part?.watertight || part.non_manifold_edges || part.boundary_edges) {
        throw new Error("壳体几何检查失败，请调整尺寸后重试。");
      }
      const glb = Uint8Array.from(session.exportBytes("glb", { part: "shell" })).buffer;
      self.postMessage({ glb, triangles: part.tris }, [glb]);
    } finally {
      session.free();
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
