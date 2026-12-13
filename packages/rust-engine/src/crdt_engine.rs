//! Round 5: Lock-Free CRDT / Yjs LWW Geometry Merge & Outbox Compaction

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeometryOp {
    pub node_id: u32,
    pub lamport: u64,
    pub peer_hash: u32,
    pub x: f32,
    pub y: f32,
}

#[inline]
fn is_lww_winner(candidate: &GeometryOp, current: &GeometryOp) -> bool {
    if candidate.lamport != current.lamport {
        candidate.lamport > current.lamport
    } else {
        candidate.peer_hash > current.peer_hash
    }
}

/// Deterministic, order-independent CRDT LWW merge + compaction by node_id.
pub fn merge_and_compact_geometry(ops: &[GeometryOp]) -> Vec<GeometryOp> {
    let mut winners: Vec<GeometryOp> = Vec::new();
    for op in ops {
        if !op.x.is_finite() || !op.y.is_finite() {
            continue;
        }
        if let Some(existing) = winners.iter_mut().find(|w| w.node_id == op.node_id) {
            if is_lww_winner(op, existing) {
                *existing = *op;
            }
        } else {
            winners.push(*op);
        }
    }
    winners.sort_unstable_by_key(|w| w.node_id);
    winners
}
