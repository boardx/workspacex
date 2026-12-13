//! Round 6: 3D Meeting Room Spatial Board Projection, Texture LOD & Spatial Voice Mixer

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Raycast2dHit {
    pub hit: bool,
    pub board_x: f32,
    pub board_y: f32,
}

/// Projects 3D board surface UV (V-up) to canonical 2D board (x, y) (Y-down).
pub fn project_uv_to_board_2d(
    u: f32,
    v: f32,
    canvas_w: f32,
    canvas_h: f32,
    pan_x: f32,
    pan_y: f32,
    zoom: f32,
) -> Raycast2dHit {
    if !u.is_finite() || !v.is_finite() || !(0.0..=1.0).contains(&u) || !(0.0..=1.0).contains(&v) {
        return Raycast2dHit {
            hit: false,
            board_x: 0.0,
            board_y: 0.0,
        };
    }
    let safe_zoom = if zoom.is_finite() { zoom.max(0.1) } else { 1.0 };
    let board_x = pan_x + (u * canvas_w) / safe_zoom;
    let board_y = pan_y + ((1.0 - v) * canvas_h) / safe_zoom;
    Raycast2dHit {
        hit: true,
        board_x: (board_x * 100.0).round() / 100.0,
        board_y: (board_y * 100.0).round() / 100.0,
    }
}

/// Distance & frustum-aware 3D board texture LOD (returns max dimension in px: 4096/2048/1024/512, or 0 if culled).
pub fn compute_3d_board_lod_px(distance_m: f32, in_frustum: bool, uplink_kbps: u32) -> u16 {
    if !in_frustum {
        return 0;
    }
    let d = distance_m.max(0.0);
    let mut tier: usize = if d > 12.0 {
        3
    } else if d > 6.0 {
        2
    } else if d > 2.5 {
        1
    } else {
        0
    };
    if uplink_kbps < 800 && tier < 3 {
        tier += 1;
    }
    const DIMS: [u16; 4] = [4096, 2048, 1024, 512];
    DIMS[tier]
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SpatialVoiceMix {
    pub gain: f32,
    pub pan: f32,
    pub isolated: bool,
}

/// Computes 3D spatial voice attenuation, stereo pan and private booth isolation.
pub fn compute_spatial_voice_mix(
    lx: f32,
    lz: f32,
    yaw_deg: f32,
    listener_booth: i32,
    sx: f32,
    sz: f32,
    speaker_booth: i32,
    radius_m: f32,
    muted: bool,
) -> SpatialVoiceMix {
    if muted {
        return SpatialVoiceMix {
            gain: 0.0,
            pan: 0.0,
            isolated: false,
        };
    }
    if listener_booth > 0 || speaker_booth > 0 {
        if listener_booth == speaker_booth {
            return SpatialVoiceMix {
                gain: 1.0,
                pan: 0.0,
                isolated: false,
            };
        }
        return SpatialVoiceMix {
            gain: 0.0,
            pan: 0.0,
            isolated: true,
        };
    }
    let dx = sx - lx;
    let dz = sz - lz;
    let dist = (dx * dx + dz * dz).sqrt();
    let rad = radius_m.max(1.0);
    if dist >= rad {
        return SpatialVoiceMix {
            gain: 0.0,
            pan: 0.0,
            isolated: false,
        };
    }
    let gain = if dist <= 1.0 {
        1.0
    } else {
        (1.0 - (dist - 1.0) / (rad - 1.0)).clamp(0.0, 1.0)
    };
    let yaw_rad = yaw_deg.to_radians();
    let right_x = yaw_rad.cos();
    let right_z = yaw_rad.sin();
    let pan = if dist > 0.001 {
        ((dx * right_x + dz * right_z) / dist).clamp(-1.0, 1.0)
    } else {
        0.0
    };
    SpatialVoiceMix {
        gain: (gain * 1000.0).round() / 1000.0,
        pan: (pan * 1000.0).round() / 1000.0,
        isolated: false,
    }
}
