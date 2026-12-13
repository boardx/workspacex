//! Round 7: Zero-Server WebRTC Full-Mesh (<= 10 Peers) Adaptive Bitrate & SCTP Chunker

pub const MAX_MESH_PEERS: u32 = 10;
pub const SCTP_CHUNK_BYTES: u32 = 16_384;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MeshBitrateProfile {
    pub height: u16,
    pub fps: u8,
    pub per_peer_video_kbps: u32,
    pub per_peer_audio_kbps: u32,
    pub audio_only: bool,
    pub opus_fec: bool,
}

pub fn compute_mesh_bitrate(
    peer_count: u32,
    uplink_kbps: u32,
    packet_loss_pct: f32,
    cpu_load_pct: f32,
) -> MeshBitrateProfile {
    let clamped = peer_count.clamp(1, MAX_MESH_PEERS);
    let links = clamped.saturating_sub(1).max(1);
    let per_peer_budget = uplink_kbps / links;
    let opus_fec = packet_loss_pct >= 3.0;
    let audio_kbps = (per_peer_budget / 4).clamp(32, 64);

    if packet_loss_pct >= 8.0 || per_peer_budget < 120 {
        return MeshBitrateProfile {
            height: 0,
            fps: 0,
            per_peer_video_kbps: 0,
            per_peer_audio_kbps: 32,
            audio_only: true,
            opus_fec,
        };
    }

    let (mut height, mut fps, mut target_video) = if clamped >= 8 {
        (180u16, 15u8, 250u32)
    } else if clamped >= 4 {
        (360u16, 24u8, 550u32)
    } else if clamped == 3 {
        (720u16, 24u8, 900u32)
    } else {
        (720u16, 30u8, 1200u32)
    };

    if cpu_load_pct >= 80.0 {
        height = if height == 720 { 360 } else { 180 };
        fps = 15;
        target_video = target_video.min(350);
    }

    let max_video = per_peer_budget.saturating_sub(audio_kbps);
    let video_kbps = target_video.min(max_video);

    if video_kbps < 80 {
        return MeshBitrateProfile {
            height: 0,
            fps: 0,
            per_peer_video_kbps: 0,
            per_peer_audio_kbps: 32,
            audio_only: true,
            opus_fec,
        };
    }

    MeshBitrateProfile {
        height,
        fps,
        per_peer_video_kbps: video_kbps,
        per_peer_audio_kbps: audio_kbps,
        audio_only: false,
        opus_fec,
    }
}

#[inline]
pub fn compute_sctp_chunk_count(payload_bytes: u32) -> u32 {
    if payload_bytes == 0 {
        0
    } else {
        payload_bytes.div_ceil(SCTP_CHUNK_BYTES)
    }
}

#[inline]
pub fn compute_mesh_edge_count(peer_count: u32) -> u32 {
    let n = peer_count.min(MAX_MESH_PEERS);
    (n * n.saturating_sub(1)) / 2
}
