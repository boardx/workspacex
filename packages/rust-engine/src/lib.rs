//! WorkspaceX Ultra-Compact 60fps Rust/WASM Core Engine
//!
//! 10-Round Core Refactoring:
//! - Round 1: Zero-dependency Rust workspace + size-optimized wasm32-unknown-unknown C-ABI
//! - Round 2: 60fps Retained-Mode Spatial Render Engine & Bottleneck Debugger (`render_engine`)
//! - Round 3: High-Speed Spatial Index & Hit-Testing (`spatial_index`)
//! - Round 4: 60fps Vector Stroke & RDP Simplifier (`stroke_engine`)
//! - Round 5: Lock-Free CRDT / Yjs LWW Geometry Compactor (`crdt_engine`)
//! - Round 6: 3D Meeting Room UV⇄2D Board Projection, LOD & Spatial Voice (`spatial_3d_engine`)
//! - Round 7: Zero-Server WebRTC <=10 Peer Mesh Bitrate & SCTP Chunker (`webrtc_mesh`)
//! - Round 8: CJK/EN Full-Text Search & Relevance Scorer (`search_engine`)
//! - Round 9: Zero-Dependency RFC 6234 SHA-256 + RFC 2104 HMAC-SHA256 Guard (`crypto_guard`)
//! - Round 10: Drop-in TypeScript/WASM Runtime Bridge & 60fps Render Profiler HUD

pub mod crdt_engine;
pub mod crypto_guard;
pub mod render_engine;
pub mod search_engine;
pub mod spatial_3d_engine;
pub mod spatial_index;
pub mod stroke_engine;
pub mod webrtc_mesh;

// ============================================================================
// Minimal C-ABI WASM FFI Exports (Zero-Dependency, Ultra-Compact Binary)
// ============================================================================

#[no_mangle]
pub extern "C" fn wsx_engine_version() -> u32 {
    10
}

/// Allocates `len` bytes in WASM linear memory for JS/TS interop.
#[no_mangle]
pub extern "C" fn wsx_alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    core::mem::forget(buf);
    ptr
}

/// Frees a buffer previously allocated by `wsx_alloc`.
///
/// # Safety
/// `ptr` must have been allocated by `wsx_alloc` with the same `len`.
#[no_mangle]
pub unsafe extern "C" fn wsx_dealloc(ptr: *mut u8, len: usize) {
    if !ptr.is_null() && len > 0 {
        let _ = Vec::from_raw_parts(ptr, 0, len);
    }
}

/// Evaluates whether a frame meets the 60fps (16.667ms) budget and returns packed diagnostics:
/// bit 0: meets_60fps, bits 1..3: bottleneck phase (0=None,1=Cull,2=Layout,3=Batch,4=Upload),
/// bits 8..15: lod_level (0/1/2).
#[no_mangle]
pub extern "C" fn wsx_eval_render_budget(
    total_nodes: u32,
    visible_nodes: u32,
    draw_batches: u32,
    prev_frame_ms: f32,
) -> u32 {
    let lod: u32 = if prev_frame_ms > render_engine::FRAME_BUDGET_MS || visible_nodes > 3000 {
        2
    } else if prev_frame_ms > render_engine::LOD_WARN_THRESHOLD_MS || visible_nodes > 1200 {
        1
    } else {
        0
    };
    let cull_ms = (total_nodes as f32) * 0.00015;
    let batch_ms = (visible_nodes as f32) * 0.0012;
    let upload_ms = (draw_batches as f32) * if lod == 2 { 0.02 } else { 0.05 };
    let projected = cull_ms + batch_ms + upload_ms;
    let meets = if projected <= render_engine::FRAME_BUDGET_MS {
        1u32
    } else {
        0u32
    };
    let bottleneck: u32 = if meets == 1 {
        0
    } else if upload_ms >= batch_ms && upload_ms >= cull_ms {
        4
    } else if batch_ms >= cull_ms {
        3
    } else {
        1
    };
    meets | (bottleneck << 1) | (lod << 8)
}

/// Computes WebRTC 10-peer full-mesh video height & audio_only flag packed into u32:
/// low 16 bits = height (720/360/180/0), bit 16 = audio_only, bit 17 = opus_fec, bits 24..31 = fps.
#[no_mangle]
pub extern "C" fn wsx_webrtc_mesh_profile(
    peer_count: u32,
    uplink_kbps: u32,
    packet_loss_pct: f32,
    cpu_load_pct: f32,
) -> u32 {
    let p = webrtc_mesh::compute_mesh_bitrate(peer_count, uplink_kbps, packet_loss_pct, cpu_load_pct);
    (p.height as u32)
        | (if p.audio_only { 1 << 16 } else { 0 })
        | (if p.opus_fec { 1 << 17 } else { 0 })
        | ((p.fps as u32) << 24)
}

#[no_mangle]
pub extern "C" fn wsx_webrtc_mesh_edges(peer_count: u32) -> u32 {
    webrtc_mesh::compute_mesh_edge_count(peer_count)
}

#[no_mangle]
pub extern "C" fn wsx_webrtc_sctp_chunks(payload_bytes: u32) -> u32 {
    webrtc_mesh::compute_sctp_chunk_count(payload_bytes)
}

#[no_mangle]
pub extern "C" fn wsx_3d_board_lod_px(distance_m: f32, in_frustum: u32, uplink_kbps: u32) -> u32 {
    spatial_3d_engine::compute_3d_board_lod_px(distance_m, in_frustum != 0, uplink_kbps) as u32
}

/// Projects UV (u, v) onto board and writes [hit_flag(0/1), board_x, board_y] into out_ptr (3 x f32).
///
/// # Safety
/// `out_ptr` must point to at least 3 writable `f32` values.
#[no_mangle]
pub unsafe extern "C" fn wsx_project_uv_to_2d(
    u: f32,
    v: f32,
    canvas_w: f32,
    canvas_h: f32,
    pan_x: f32,
    pan_y: f32,
    zoom: f32,
    out_ptr: *mut f32,
) {
    let res = spatial_3d_engine::project_uv_to_board_2d(u, v, canvas_w, canvas_h, pan_x, pan_y, zoom);
    if !out_ptr.is_null() {
        *out_ptr = if res.hit { 1.0 } else { 0.0 };
        *out_ptr.add(1) = res.board_x;
        *out_ptr.add(2) = res.board_y;
    }
}

/// Computes 3D spatial voice mix and writes [gain, pan, isolated(0/1)] into out_ptr (3 x f32).
///
/// # Safety
/// `out_ptr` must point to at least 3 writable `f32` values.
#[no_mangle]
pub unsafe extern "C" fn wsx_spatial_voice_mix(
    lx: f32,
    lz: f32,
    yaw_deg: f32,
    listener_booth: i32,
    sx: f32,
    sz: f32,
    speaker_booth: i32,
    radius_m: f32,
    muted: u32,
    out_ptr: *mut f32,
) {
    let res = spatial_3d_engine::compute_spatial_voice_mix(
        lx,
        lz,
        yaw_deg,
        listener_booth,
        sx,
        sz,
        speaker_booth,
        radius_m,
        muted != 0,
    );
    if !out_ptr.is_null() {
        *out_ptr = res.gain;
        *out_ptr.add(1) = res.pan;
        *out_ptr.add(2) = if res.isolated { 1.0 } else { 0.0 };
    }
}

/// Simplifies packed [x0, y0, x1, y1, ...] stroke points in linear memory via RDP.
/// Returns the simplified point count and writes simplified [x, y] pairs into `out_ptr`.
///
/// # Safety
/// `in_ptr` and `out_ptr` must be valid for `point_count * 2` f32 elements.
#[no_mangle]
pub unsafe extern "C" fn wsx_rdp_simplify_f32(
    in_ptr: *const f32,
    point_count: usize,
    epsilon: f32,
    out_ptr: *mut f32,
) -> usize {
    if in_ptr.is_null() || out_ptr.is_null() || point_count == 0 {
        return 0;
    }
    let slice = core::slice::from_raw_parts(in_ptr, point_count * 2);
    let mut pts = Vec::with_capacity(point_count);
    for i in 0..point_count {
        pts.push(stroke_engine::StrokePoint {
            x: slice[i * 2],
            y: slice[i * 2 + 1],
        });
    }
    let simplified = stroke_engine::rdp_simplify(&pts, epsilon);
    for (i, p) in simplified.iter().enumerate() {
        *out_ptr.add(i * 2) = p.x;
        *out_ptr.add(i * 2 + 1) = p.y;
    }
    simplified.len()
}

/// Computes HMAC-SHA256(key, msg) and writes 32 digest bytes into `out_ptr`.
///
/// # Safety
/// `key_ptr`, `msg_ptr`, and `out_ptr` (32 bytes) must be valid linear memory pointers.
#[no_mangle]
pub unsafe extern "C" fn wsx_hmac_sha256(
    key_ptr: *const u8,
    key_len: usize,
    msg_ptr: *const u8,
    msg_len: usize,
    out_ptr: *mut u8,
) {
    if out_ptr.is_null() {
        return;
    }
    let key = if key_ptr.is_null() || key_len == 0 {
        &[]
    } else {
        core::slice::from_raw_parts(key_ptr, key_len)
    };
    let msg = if msg_ptr.is_null() || msg_len == 0 {
        &[]
    } else {
        core::slice::from_raw_parts(msg_ptr, msg_len)
    };
    let digest = crypto_guard::hmac_sha256(key, msg);
    core::ptr::copy_nonoverlapping(digest.as_ptr(), out_ptr, 32);
}

#[cfg(test)]
mod tests {
    use crate::crdt_engine::{merge_and_compact_geometry, GeometryOp};
    use crate::crypto_guard::{constant_time_eq, hmac_sha256, sha256};
    use crate::render_engine::{
        analyze_frame_timings, plan_render_frame, BottleneckPhase, FrameTimingSample, RenderNode,
        Viewport,
    };
    use crate::search_engine::search_documents_ranked;
    use crate::spatial_3d_engine::{
        compute_3d_board_lod_px, compute_spatial_voice_mix, project_uv_to_board_2d,
    };
    use crate::spatial_index::{hit_test_topmost, query_viewport_ids, SpatialBox};
    use crate::stroke_engine::{rdp_simplify, StrokePoint};
    use crate::webrtc_mesh::{
        compute_mesh_bitrate, compute_mesh_edge_count, compute_sctp_chunk_count,
    };

    #[test]
    fn round2_render_engine_holds_60fps_on_10000_nodes() {
        let nodes: Vec<RenderNode> = (0..10_000u32)
            .map(|i| RenderNode {
                id: i,
                x: ((i % 100) * 200) as f32,
                y: ((i / 100) * 200) as f32,
                width: 150.0,
                height: 100.0,
                z_index: (i % 4) as i32,
                material_id: (i % 3) as u16,
                dirty: i < 20,
            })
            .collect();
        let vp = Viewport {
            x: 0.0,
            y: 0.0,
            width: 1200.0,
            height: 800.0,
            margin: 100.0,
        };
        let plan = plan_render_frame(&nodes, &vp, 8.0);
        assert!(plan.meets_60fps);
        assert!(plan.visible_count > 0 && plan.culled_count > 9500);
        assert!(plan.draw_batches <= 12);
        assert!(plan.dirty_rect.is_some());
    }

    #[test]
    fn round2_frame_debugger_identifies_upload_bottleneck() {
        let samples = vec![
            FrameTimingSample {
                cull_ms: 1.0,
                layout_ms: 2.0,
                batch_ms: 2.0,
                upload_ms: 15.0,
            },
            FrameTimingSample {
                cull_ms: 1.0,
                layout_ms: 2.0,
                batch_ms: 2.0,
                upload_ms: 16.0,
            },
        ];
        let diag = analyze_frame_timings(&samples);
        assert_eq!(diag.dropped_frames, 2);
        assert_eq!(diag.dominant_bottleneck, BottleneckPhase::Upload);
        assert!(diag.effective_fps < 60.0);
    }

    #[test]
    fn round3_spatial_index_culling_and_hit_test() {
        let boxes = vec![
            SpatialBox {
                id: 1,
                x: 0.0,
                y: 0.0,
                width: 100.0,
                height: 100.0,
                z_index: 1,
            },
            SpatialBox {
                id: 2,
                x: 20.0,
                y: 20.0,
                width: 100.0,
                height: 100.0,
                z_index: 5,
            },
            SpatialBox {
                id: 3,
                x: 5000.0,
                y: 5000.0,
                width: 100.0,
                height: 100.0,
                z_index: 10,
            },
        ];
        assert_eq!(query_viewport_ids(&boxes, 0.0, 0.0, 500.0, 500.0, 0.0), vec![1, 2]);
        assert_eq!(hit_test_topmost(&boxes, 50.0, 50.0), Some(2));
        assert_eq!(hit_test_topmost(&boxes, 999.0, 999.0), None);
    }

    #[test]
    fn round4_rdp_simplifies_collinear_and_keeps_corner() {
        let line: Vec<StrokePoint> = (0..20)
            .map(|i| StrokePoint {
                x: (i * 10) as f32,
                y: 50.0,
            })
            .collect();
        assert_eq!(rdp_simplify(&line, 1.0).len(), 2);

        let corner = vec![
            StrokePoint { x: 0.0, y: 0.0 },
            StrokePoint { x: 50.0, y: 0.0 },
            StrokePoint { x: 50.0, y: 50.0 },
        ];
        assert_eq!(rdp_simplify(&corner, 1.0).len(), 3);
    }

    #[test]
    fn round5_crdt_lww_merge_is_commutative_and_compacts() {
        let a = GeometryOp {
            node_id: 1,
            lamport: 5,
            peer_hash: 10,
            x: 100.0,
            y: 100.0,
        };
        let b = GeometryOp {
            node_id: 1,
            lamport: 5,
            peer_hash: 20,
            x: 250.0,
            y: 300.0,
        };
        assert_eq!(
            merge_and_compact_geometry(&[a, b]),
            merge_and_compact_geometry(&[b, a])
        );
        assert_eq!(merge_and_compact_geometry(&[a, b])[0].x, 250.0);
    }

    #[test]
    fn round6_3d_projection_lod_and_booth_isolation() {
        let hit = project_uv_to_board_2d(0.5, 0.5, 2000.0, 1000.0, 0.0, 0.0, 1.0);
        assert!(hit.hit);
        assert_eq!(hit.board_x, 1000.0);
        assert_eq!(hit.board_y, 500.0);
        assert_eq!(compute_3d_board_lod_px(1.5, true, 4000), 4096);
        assert_eq!(compute_3d_board_lod_px(1.5, false, 4000), 0);

        let iso = compute_spatial_voice_mix(0.0, 0.0, 0.0, 1, 0.5, 0.0, 0, 5.0, false);
        assert!(iso.isolated);
        assert_eq!(iso.gain, 0.0);
    }

    #[test]
    fn round7_webrtc_10_peer_mesh_bitrate_and_sctp() {
        let p10 = compute_mesh_bitrate(10, 3000, 1.0, 40.0);
        assert_eq!(p10.height, 180);
        assert_eq!(p10.fps, 15);
        assert!(!p10.audio_only);
        assert_eq!(compute_mesh_edge_count(10), 45);
        assert_eq!(compute_sctp_chunk_count(40_000), 3);
    }

    #[test]
    fn round8_cjk_en_ranked_search() {
        let docs = [
            "Rust 60fps 渲染引擎架构",
            "WebRTC 10人直连方案",
            "Yjs CRDT 离线合并",
        ];
        let hits = search_documents_ranked(&docs, "渲染引擎");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].0, 0);
    }

    #[test]
    fn round9_rfc_sha256_and_hmac_sha256_vectors() {
        // SHA-256("abc") = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
        let d = sha256(b"abc");
        assert_eq!(d[0], 0xba);
        assert_eq!(d[1], 0x78);
        assert_eq!(d[31], 0xad);

        // RFC 4231 Test Case 2: key = "Jefe", data = "what do ya want for nothing?"
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        let expected: [u8; 32] = [
            0x5b, 0xdc, 0xc1, 0x46, 0xbf, 0x60, 0x75, 0x4e, 0x6a, 0x04, 0x24, 0x26, 0x08, 0x95,
            0x75, 0xc7, 0x5a, 0x00, 0x3f, 0x08, 0x9d, 0x27, 0x39, 0x83, 0x9d, 0xec, 0x58, 0xb9,
            0x64, 0xec, 0x38, 0x43,
        ];
        assert!(constant_time_eq(&mac, &expected));
    }
}
