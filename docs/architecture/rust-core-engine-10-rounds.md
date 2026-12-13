# WorkspaceX Rust/WASM 60fps Core Engine — 10-Round Refactoring & Smoke Parity Ledger

## 1. Architecture & Size/Performance Goals

- **Zero External Crate Dependencies**: `packages/rust-engine` compiles offline-deterministically with `rustc 1.100.1` to both native library (`rlib`) and ultra-compact `wasm32-unknown-unknown` (`cdylib`) using `opt-level = "z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`.
- **Strict 60 FPS Render Engine (`16.667ms` frame budget)**: Retained-mode viewport culling, `(z_index, material_id)` draw-call batching, dirty-rect coalescing, automatic 3-tier LOD step-down, and per-phase bottleneck debugger (`cull_ms` / `layout_ms` / `batch_ms` / `upload_ms`) to pinpoint any frame drop immediately.
- **Zero-Breakage Drop-In Integration**: `apps/api/src/domain/rust-engine/wsx-wasm-bridge.ts` loads the compiled `wsx_engine.wasm` via standard `WebAssembly.instantiate` with automatic TypeScript parity fallback so existing features remain 100% unaffected.

---

## 2. 10-Round Refactoring & Smoke Verification Plan

| Round | Core Capability Refactored in Rust | Rust Module | WASM / TS Parity & Smoke Gate |
|---|---|---|---|
| **R1** | Zero-dependency Rust workspace, C-ABI linear memory arena & size-optimized `.wasm` build | `packages/rust-engine/Cargo.toml` + `src/lib.rs` | Binary `< 32 KB`, `wsx_engine_version() === 10` |
| **R2** | 60fps Retained-Mode Spatial Render Engine & Bottleneck Debugger | `src/render_engine.rs` | 10,000-node frame plan `< 16.667ms`, bottleneck attribution |
| **R3** | High-Speed Spatial Index & Z-Order Hit-Testing | `src/spatial_index.rs` | Viewport culling + topmost hit-test parity |
| **R4** | 60fps Vector Stroke & Ramer-Douglas-Peucker Simplifier | `src/stroke_engine.rs` | WASM linear-memory RDP parity + corner preservation |
| **R5** | Lock-Free CRDT / Yjs LWW Geometry Merge & Outbox Compaction | `src/crdt_engine.rs` | Commutative CRDT convergence + NaN guard |
| **R6** | 3D Meeting Room UV⇄2D Board Projection, 4K→512px LOD & Spatial Voice Mixer | `src/spatial_3d_engine.rs` | WASM UV⇄2D + LOD + private booth isolation parity |
| **R7** | Zero-Server WebRTC `<= 10` Peer Mesh Bitrate Governor & 16KB SCTP Chunker | `src/webrtc_mesh.rs` | 2..10 peer profile + 45 edges + SCTP chunks parity |
| **R8** | CJK/EN Full-Text Search & Relevance Scorer | `src/search_engine.rs` | CJK & English exact + multi-token ranking |
| **R9** | Constant-Time RFC 6234 SHA-256 & RFC 2104 HMAC-SHA256 P2P Guard | `src/crypto_guard.rs` | RFC 4231 test vector exact byte match in WASM vs Node crypto |
| **R10** | Drop-in TS/WASM Bridge, 60fps Render Profiler HUD & Full Smoke Parity Suite | `wsx-wasm-bridge.ts` + `rust-render-profiler-hud.tsx` | All Cargo tests + 50+ WASM smoke parity tests + UI Profiler HUD tests |
