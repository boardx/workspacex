use super::{Color, Image, Vec3};

#[derive(Clone, Copy)]
pub enum Furniture {
    Table,
    Bench,
    Shelf,
    Booth,
    Partition,
}

fn read(bytes: &[u8], offset: usize) -> usize {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]]) as usize
}

pub fn draw(
    image: &mut Image,
    asset: Furniture,
    [x, y, z]: Vec3,
    [width, height, depth]: Vec3,
    angle: f32,
    color: Color,
) {
    let bytes: &[u8] = match asset {
        Furniture::Table => include_bytes!("assets/table.mesh"),
        Furniture::Bench => include_bytes!("assets/bench.mesh"),
        Furniture::Shelf => include_bytes!("assets/shelf.mesh"),
        Furniture::Booth => include_bytes!("assets/booth.mesh"),
        Furniture::Partition => include_bytes!("assets/partition.mesh"),
    };
    let count = read(bytes, 0);
    let indices = 4 + count * 6;
    let (sin, cos) = angle.sin_cos();
    let project_vertex = |index: usize| {
        let base = 4 + index * 6;
        let lx = (read(bytes, base) as f32 / 32767. - 0.5) * width;
        let ly = read(bytes, base + 2) as f32 / 32767. * height;
        let lz = (read(bytes, base + 4) as f32 / 32767. - 0.5) * depth;
        [x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos]
    };
    for face in bytes[indices..].chunks_exact(6) {
        image.triangle([0, 2, 4].map(|i| project_vertex(read(face, i))), color);
    }
}
