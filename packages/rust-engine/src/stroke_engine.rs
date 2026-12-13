//! Round 4: 60fps Vector Stroke Engine & Ramer-Douglas-Peucker Simplifier

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StrokePoint {
    pub x: f32,
    pub y: f32,
}

#[inline]
fn perp_distance(pt: StrokePoint, a: StrokePoint, b: StrokePoint) -> f32 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let denom = (dx * dx + dy * dy).sqrt();
    if denom == 0.0 {
        return ((pt.x - a.x).powi(2) + (pt.y - a.y).powi(2)).sqrt();
    }
    ((dy * pt.x - dx * pt.y + b.x * a.y - b.y * a.x).abs()) / denom
}

pub fn rdp_simplify(points: &[StrokePoint], epsilon: f32) -> Vec<StrokePoint> {
    if points.len() <= 2 {
        return points.to_vec();
    }
    let eps = epsilon.max(0.0);
    let mut max_dist = 0.0f32;
    let mut max_idx = 0usize;
    let first = points[0];
    let last = points[points.len() - 1];

    for (i, pt) in points.iter().enumerate().take(points.len() - 1).skip(1) {
        let d = perp_distance(*pt, first, last);
        if d > max_dist {
            max_dist = d;
            max_idx = i;
        }
    }

    if max_dist > eps {
        let mut left = rdp_simplify(&points[..=max_idx], eps);
        let right = rdp_simplify(&points[max_idx..], eps);
        left.pop();
        left.extend_from_slice(&right);
        left
    } else {
        vec![first, last]
    }
}
