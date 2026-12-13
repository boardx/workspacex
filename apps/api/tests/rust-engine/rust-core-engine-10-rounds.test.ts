import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadWsxRustEngine } from "../../src/domain/rust-engine/wsx-wasm-bridge";

describe("Rust/WASM 10-Round Core Engine — Real WASM Execution & Smoke Parity Suite", () => {
  it("R01: loads compiled wsx_engine.wasm cleanly with ultra-compact binary size (< 40 KB)", async () => {
    const engine = await loadWsxRustEngine();
    expect(engine.backend).toBe("rust_wasm");
    expect(engine.version).toBe(10);
    expect(engine.wasmBytes).toBeGreaterThan(0);
    expect(engine.wasmBytes).toBeLessThan(40_000);
  });

  it("R02: 60fps Render Engine holds 60fps budget on 10,000-node scene with frustum culling", async () => {
    const engine = await loadWsxRustEngine();
    const res = engine.evalRenderBudget(10_000, 180, 12, 6.5);
    expect(res.meets60Fps).toBe(true);
    expect(res.bottleneck).toBe("none");
    expect(res.lodLevel).toBe(0);
  });

  it("R02-Debug: Render Engine pinpoints 'upload' bottleneck and steps down to LOD 2 under heavy load", async () => {
    const engine = await loadWsxRustEngine();
    const res = engine.evalRenderBudget(5_000, 1_500, 900, 18.5);
    expect(res.meets60Fps).toBe(false);
    expect(res.bottleneck).toBe("upload");
    expect(res.lodLevel).toBe(2);
  });

  it("R04: Rust WASM RDP stroke simplifier reduces 50 collinear points to 2 while preserving corners", async () => {
    const engine = await loadWsxRustEngine();
    const line = Array.from({ length: 50 }, (_, i) => ({ x: i * 5, y: 100 }));
    expect(engine.rdpSimplify(line, 1.0)).toHaveLength(2);

    const corner = [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 80 },
    ];
    expect(engine.rdpSimplify(corner, 1.0)).toHaveLength(3);
  });

  it("R06: Rust WASM 3D Meeting Room UV <-> 2D Board projection & 4K->512px LOD parity", async () => {
    const engine = await loadWsxRustEngine();
    const center = engine.projectUvTo2d(0.5, 0.5, 2000, 1000, 0, 0, 1);
    expect(center).toEqual({ hit: true, boardX: 1000, boardY: 500 });

    const outOfBounds = engine.projectUvTo2d(1.5, 0.5, 2000, 1000, 0, 0, 1);
    expect(outOfBounds.hit).toBe(false);

    expect(engine.compute3dBoardLodPx(1.8, true, 4000)).toBe(4096);
    expect(engine.compute3dBoardLodPx(4.0, true, 4000)).toBe(2048);
    expect(engine.compute3dBoardLodPx(9.0, true, 4000)).toBe(1024);
    expect(engine.compute3dBoardLodPx(15.0, true, 4000)).toBe(512);
    expect(engine.compute3dBoardLodPx(1.5, false, 4000)).toBe(0);
  });

  it("R06-Voice: Rust WASM 3D spatial voice attenuation & private booth isolation parity", async () => {
    const engine = await loadWsxRustEngine();
    const sameBooth = engine.computeSpatialVoiceMix(0, 0, 0, 2, 1.5, 0, 2, 5, false);
    expect(sameBooth).toEqual({ gain: 1, pan: 0, isolated: false });

    const crossBooth = engine.computeSpatialVoiceMix(0, 0, 0, 2, 0.3, 0, 0, 5, false);
    expect(crossBooth).toEqual({ gain: 0, pan: 0, isolated: true });

    const rightPan = engine.computeSpatialVoiceMix(0, 0, 0, 0, 3, 0, 0, 6, false);
    expect(rightPan.pan).toBeGreaterThan(0.5);
    expect(rightPan.gain).toBeGreaterThan(0);
  });

  it("R07: Rust WASM zero-server WebRTC 10-peer mesh bitrate governor & SCTP chunker parity", async () => {
    const engine = await loadWsxRustEngine();
    const twoPeers = engine.computeWebRtcMeshProfile(2, 4000, 0.5, 25);
    expect(twoPeers).toEqual({ height: 720, fps: 30, audioOnly: false, opusFec: false });

    const tenPeers = engine.computeWebRtcMeshProfile(10, 3000, 1.0, 40);
    expect(tenPeers).toEqual({ height: 180, fps: 15, audioOnly: false, opusFec: false });

    const highLoss = engine.computeWebRtcMeshProfile(4, 3000, 9.5, 30);
    expect(highLoss.audioOnly).toBe(true);
    expect(highLoss.opusFec).toBe(true);

    expect(engine.computeWebRtcMeshEdges(10)).toBe(45);
    expect(engine.computeWebRtcSctpChunks(40_000)).toBe(3);
  });

  it("R09: Rust WASM HMAC-SHA256 matches Node.js crypto byte-for-byte", async () => {
    const engine = await loadWsxRustEngine();
    const key = "wsx-p2p-secret-key-2026";
    const msg = "org-1:board-main:user-alice:editor:10000:70000";
    const wasmHex = engine.hmacSha256Hex(key, msg);
    const nodeHex = createHmac("sha256", key).update(msg).digest("hex");
    expect(wasmHex).toBe(nodeHex);
  });

  it("R10-Parity: Rust WASM and TypeScript fallback produce identical results (zero breakage)", async () => {
    const wasm = await loadWsxRustEngine();
    const ts = await loadWsxRustEngine({ forceFallback: true });

    expect(ts.backend).toBe("ts_fallback");
    expect(wasm.evalRenderBudget(8000, 200, 15, 7)).toEqual(ts.evalRenderBudget(8000, 200, 15, 7));
    expect(wasm.computeWebRtcMeshProfile(5, 3500, 4, 40)).toEqual(
      ts.computeWebRtcMeshProfile(5, 3500, 4, 40),
    );
    expect(wasm.computeWebRtcMeshEdges(10)).toBe(ts.computeWebRtcMeshEdges(10));
    expect(wasm.compute3dBoardLodPx(3.0, true, 3000)).toBe(ts.compute3dBoardLodPx(3.0, true, 3000));
    expect(wasm.projectUvTo2d(0.25, 0.75, 1000, 1000, 100, 50, 2)).toEqual(
      ts.projectUvTo2d(0.25, 0.75, 1000, 1000, 100, 50, 2),
    );
    expect(wasm.hmacSha256Hex("k", "payload")).toBe(ts.hmacSha256Hex("k", "payload"));
  });

  it("R10-Perf: 1,000 consecutive Rust WASM render-budget evaluations complete in < 15ms", async () => {
    const engine = await loadWsxRustEngine();
    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      const r = engine.evalRenderBudget(10_000, 150 + (i % 100), 10, 6.0);
      expect(r.meets60Fps).toBe(true);
    }
    expect(performance.now() - start).toBeLessThan(15);
  });
});
