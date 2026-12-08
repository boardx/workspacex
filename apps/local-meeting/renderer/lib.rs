const W: usize = 720;
const H: usize = 400;
type Vec3 = [f32; 3];
type Color = u32;

struct Image {
    pixels: Vec<u32>,
    depth: Vec<f32>,
    view: f32,
    zoom: f32,
    center: [f32; 2],
}

#[derive(Clone, Copy)]
struct Avatar {
    coat: u32,
    skin: u32,
    form: u8,
    present: bool,
    mouth: f32,
    turn: f32,
    pitch: f32,
    blink: f32,
    raised: bool,
    brow: f32,
    smile: f32,
}

const EMPTY: Avatar = Avatar {
    coat: 0x498485,
    skin: 0xbd805e,
    form: 0,
    present: false,
    mouth: 0.0,
    turn: 0.0,
    pitch: 0.0,
    blink: 0.0,
    raised: false,
    brow: 0.0,
    smile: 0.0,
};

thread_local! {
    static IMAGE: std::cell::RefCell<Image> = std::cell::RefCell::new(Image {
        pixels: vec![0; W * H], depth: vec![f32::INFINITY; W * H], view: 0.0, zoom: 1.0, center: [0.0; 2],
    });
    static AVATARS: std::cell::RefCell<[Avatar; 10]> = const { std::cell::RefCell::new([EMPTY; 10]) };
}

#[no_mangle]
pub extern "C" fn avatar(
    index: u32,
    coat: u32,
    skin: u32,
    form: u32,
    present: u32,
    mouth: f32,
    turn: f32,
    pitch: f32,
    blink: f32,
    raised: u32,
    brow: f32,
    smile: f32,
) {
    AVATARS.with_borrow_mut(|seats| {
        if let Some(seat) = seats.get_mut(index as usize) {
            *seat = Avatar {
                coat,
                skin,
                form: form as u8,
                present: present != 0,
                mouth,
                turn,
                pitch,
                blink,
                raised: raised != 0,
                brow,
                smile,
            };
        }
    });
}

#[no_mangle]
pub extern "C" fn render(
    scene: u32,
    angle: f32,
    zoom: f32,
    center_x: f32,
    center_z: f32,
) -> *const u32 {
    IMAGE.with_borrow_mut(|image| {
        image.view = angle;
        image.zoom = zoom;
        image.center = [center_x, center_z];
        image.depth.fill(f32::INFINITY);
        for (y, row) in image.pixels.chunks_mut(W).enumerate() {
            row.fill(rgba(shade(0xe7e6dc, 1.07 - y as f32 / H as f32 * 0.14)));
        }
        AVATARS.with_borrow(|seats| room(image, scene as usize, seats));
        image.pixels.as_ptr()
    })
}

fn rgba(color: Color) -> u32 {
    0xff000000 | (color & 0xff) << 16 | (color & 0xff00) | color >> 16
}

fn shade(color: Color, light: f32) -> Color {
    [16, 8, 0].into_iter().fold(0, |result, shift| {
        result | (((((color >> shift) & 255) as f32 * light).min(255.) as u32) << shift)
    })
}

fn edge(a: Vec3, b: Vec3, x: f32, y: f32) -> f32 {
    (x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0])
}

impl Image {
    fn project(&self, [x, y, z]: Vec3) -> Vec3 {
        let (sin, cos) = self.view.sin_cos();
        let x = x - self.center[0];
        let z = z - self.center[1];
        let right = x * cos - z * sin;
        let forward = x * sin + z * cos;
        let depth = 21.0 + forward * 0.84 - y * 0.55;
        let scale = 820.0 * self.zoom / depth;
        [
            W as f32 * 0.5 + right * scale,
            H as f32 * 0.59 - (y * 0.84 + forward * 0.55) * scale,
            depth,
        ]
    }

    fn triangle(&mut self, world: [Vec3; 3], color: Color) {
        let u = std::array::from_fn::<_, 3, _>(|i| world[1][i] - world[0][i]);
        let v = std::array::from_fn::<_, 3, _>(|i| world[2][i] - world[0][i]);
        let normal = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        ];
        let magnitude = normal.iter().map(|n| n * n).sum::<f32>().sqrt();
        if magnitude < 0.00001 {
            return;
        }
        let light = 0.69
            + 0.30
                * ((normal[0] * 0.37 + normal[1] * 0.83 - normal[2] * 0.42) / magnitude).max(0.0);
        let fill = rgba(shade(color, light));
        let [a, b, c] = world.map(|point| self.project(point));
        let area = edge(a, b, c[0], c[1]);
        if area.abs() < 0.5 {
            return;
        }
        let min = |dimension: usize| {
            a[dimension]
                .min(b[dimension])
                .min(c[dimension])
                .floor()
                .max(0.) as usize
        };
        let max = |dimension: usize, limit: usize| {
            (a[dimension].max(b[dimension]).max(c[dimension]).ceil() as usize).min(limit - 1)
        };
        for y in min(1)..=max(1, H) {
            let sy = y as f32 + 0.5;
            for x in min(0)..=max(0, W) {
                let sx = x as f32 + 0.5;
                let alpha = edge(b, c, sx, sy) / area;
                let beta = edge(c, a, sx, sy) / area;
                let gamma = 1. - alpha - beta;
                if alpha < 0. || beta < 0. || gamma < 0. {
                    continue;
                }
                let depth = alpha * a[2] + beta * b[2] + gamma * c[2];
                let index = y * W + x;
                if depth < self.depth[index] {
                    self.depth[index] = depth;
                    self.pixels[index] = fill;
                }
            }
        }
    }

    fn quad(&mut self, [a, b, c, d]: [Vec3; 4], color: Color) {
        self.triangle([a, b, c], color);
        self.triangle([a, c, d], color);
    }

    fn cuboid(&mut self, at: Vec3, size: Vec3, color: Color) {
        self.oriented_box(at, size, 0.0, color);
    }

    fn oriented_box(&mut self, [x, y, z]: Vec3, [w, h, d]: Vec3, angle: f32, color: Color) {
        let (sin, cos) = angle.sin_cos();
        let points = [
            [-w, h, -d],
            [w, h, -d],
            [w, h, d],
            [-w, h, d],
            [-w, -h, -d],
            [w, -h, -d],
            [w, -h, d],
            [-w, -h, d],
        ]
        .map(|[px, py, pz]| [x + px * cos + pz * sin, y + py, z - px * sin + pz * cos]);
        for face in [
            [0, 3, 2, 1],
            [4, 5, 6, 7],
            [0, 1, 5, 4],
            [2, 3, 7, 6],
            [1, 2, 6, 5],
            [3, 0, 4, 7],
        ] {
            self.quad(face.map(|i| points[i]), color);
        }
    }

    fn prism(&mut self, [x, y, z]: Vec3, [w, h, d]: Vec3, color: Color) {
        let top = [x, y + h, z];
        let ring = |i: usize, vertical: f32| {
            let (s, c) = (i as f32 * std::f32::consts::TAU / 18.).sin_cos();
            [x + c * w, y + vertical, z + s * d]
        };
        for i in 0..18 {
            self.triangle([top, ring(i + 1, h), ring(i, h)], color);
            self.quad(
                [ring(i, -h), ring(i + 1, -h), ring(i + 1, h), ring(i, h)],
                color,
            );
        }
    }

    fn rounded(&mut self, [x, y, z]: Vec3, [w, h, d]: Vec3, color: Color) {
        let rings = [-1.0, -0.72, 0.0, 0.72, 1.0];
        for r in 0..4 {
            let ring = |i: usize, j: usize| {
                let t: f32 = rings[j];
                let radius = (1. - t * t).sqrt();
                let (s, c) = (i as f32 * std::f32::consts::TAU / 10.).sin_cos();
                [x + c * w * radius, y + t * h, z + s * d * radius]
            };
            for i in 0..10 {
                self.quad(
                    [
                        ring(i, r),
                        ring(i + 1, r),
                        ring(i + 1, r + 1),
                        ring(i, r + 1),
                    ],
                    color,
                );
            }
        }
    }
}

mod assets;
mod stations;

fn table(image: &mut Image, x: f32, z: f32, w: f32, d: f32, round: bool, wood: Color) {
    if round {
        assets::draw(
            image,
            assets::Furniture::Table,
            [x, 0.0, z],
            [w * 2., 1.28, d * 2.],
            0.0,
            wood,
        );
    } else {
        image.cuboid([x, 1.2, z], [w, 0.09, d], wood);
        for dx in [-0.78, 0.78] {
            image.cuboid([x + dx * w, 0.59, z], [0.07, 0.59, d * 0.78], 0x47564d);
        }
    }
}

fn chair(image: &mut Image, x: f32, z: f32, facing: f32, color: Color) {
    let (s, c) = facing.sin_cos();
    image.oriented_box([x, 0.55, z], [0.37, 0.09, 0.36], facing, color);
    image.oriented_box(
        [x + s * 0.33, 0.99, z + c * 0.33],
        [0.37, 0.39, 0.07],
        facing,
        color,
    );
    image.cuboid([x, 0.28, z], [0.09, 0.28, 0.09], 0x525c54);
}

fn planter(image: &mut Image, x: f32, z: f32) {
    image.prism([x, 0.24, z], [0.34, 0.24, 0.34], 0x98765e);
    for i in 0..7 {
        let (s, c) = (i as f32 * 2.4).sin_cos();
        image.rounded(
            [x + s * 0.25, 0.66 + i as f32 * 0.077, z + c * 0.25],
            [0.19, 0.28, 0.18],
            0x637b4a,
        );
    }
}

const PALETTES: [[Color; 4]; 10] = [
    [0xd3be9b, 0xddd4c5, 0x719389, 0x9d623d],
    [0xad835f, 0xcccfca, 0x74858f, 0x9c744f],
    [0xdfc192, 0xd3bd9f, 0x9c6b52, 0xb98653],
    [0xd9c8a8, 0xd0d6bb, 0x879673, 0xaf8050],
    [0xcdb2a1, 0xe3cbc5, 0xb6766f, 0x9d755d],
    [0xbdc7ba, 0xd3d9c9, 0x617b77, 0x9c7756],
    [0xd3ae7f, 0xc4c7ac, 0x9a6d55, 0xa76349],
    [0xc3b7a7, 0xc9c6d1, 0x7e7995, 0x947c68],
    [0xcabf9c, 0xd0c5ad, 0xa48b5d, 0xab7f50],
    [0xd7c8ab, 0xc0cfc0, 0x728d72, 0xa67950],
];

fn room(image: &mut Image, index: usize, seats: &[Avatar; 10]) {
    let index = index.min(PALETTES.len() - 1);
    let [floor, wall, accent, wood] = PALETTES[index];
    image.cuboid([0., -0.12, 0.], [6.8, 0.12, 4.60], floor);
    image.cuboid([0., 1.12, 4.38], [6.8, 1.12, 0.12], wall);
    image.cuboid([6.54, 1.1, 0.73], [0.13, 1.1, 3.66], wall);
    for x in -6..=6 {
        image.cuboid(
            [x as f32, 0.003, 0.],
            [0.013, 0.004, 4.55],
            shade(floor, 0.90),
        );
    }
    let mut places = [(0., 0., 0.); 10];
    match index {
        0 => {
            table(image, 0., -0.2, 2.53, 1.16, false, wood);
            for (i, place) in places.iter_mut().enumerate() {
                *place = (
                    (i % 5) as f32 * 1.00 - 2.0,
                    if i < 5 { 1.48 } else { -1.84 },
                    if i < 5 { 0. } else { std::f32::consts::PI },
                );
            }
            image.cuboid([-5.4, 0.43, 3.6], [0.92, 0.43, 0.42], accent);
        }
        1 => {
            table(image, 0., -0.3, 2.19, 1.02, true, wood);
            for (i, place) in places.iter_mut().enumerate() {
                let angle = i as f32 * std::f32::consts::TAU / 10.;
                *place = (angle.sin() * 2.97, angle.cos() * 1.82 - 0.3, angle);
            }
            image.cuboid([3.5, 1.48, 4.14], [1.09, 0.62, 0.15], 0x344948);
        }
        2 => {
            for (group, x) in [-2.65, 2.65].into_iter().enumerate() {
                table(image, x, -0.14, 1.10, 0.86, true, wood);
                for i in 0..5 {
                    let angle = i as f32 * std::f32::consts::TAU / 5.;
                    places[group * 5 + i] =
                        (x + angle.sin() * 1.69, -0.14 + angle.cos() * 1.45, angle);
                }
            }
            image.cuboid([0., 0.58, 3.90], [4.98, 0.58, 0.35], wood);
        }
        3 => {
            for row in 0..2 {
                let z = row as f32 * 1.78 - 2.15;
                table(image, 0., z + 0.55, 2.86, 0.25, false, wood);
                for col in 0..5 {
                    places[row * 5 + col] = (col as f32 * 1.24 - 2.48, z, std::f32::consts::PI);
                }
            }
            image.cuboid([0., 0.19, 3.26], [3.4, 0.19, 0.63], accent);
        }
        6 => {
            for (group, x) in [-2.55, 2.55].into_iter().enumerate() {
                table(image, x, -0.3, 1.6, 0.76, false, wood);
                for slot in 0..4 {
                    places[group * 5 + slot] = (
                        x + if slot < 2 { -0.72 } else { 0.72 },
                        if slot % 2 == 0 { 0.84 } else { -1.44 },
                        if slot % 2 == 0 {
                            0.
                        } else {
                            std::f32::consts::PI
                        },
                    );
                }
                places[group * 5 + 4] = (
                    x * 0.24,
                    -0.3,
                    if group == 0 {
                        std::f32::consts::FRAC_PI_2
                    } else {
                        -std::f32::consts::FRAC_PI_2
                    },
                );
            }
        }
        7 => {
            for (i, place) in places.iter_mut().enumerate() {
                let angle = -2.10 + i as f32 * 0.466;
                *place = (
                    angle.sin() * 3.16,
                    -angle.cos() * 2.2 - 0.46,
                    std::f32::consts::PI - angle * 0.62,
                );
            }
            table(image, 0., 2.60, 2.44, 0.46, false, wood);
            image.cuboid([0., 1.52, 4.08], [2.33, 0.61, 0.1], 0x454a59);
        }
        8 => {
            for (group, x) in [-2.48, 2.48].into_iter().enumerate() {
                image.oriented_box(
                    [x, 1.19, -0.45],
                    [1.85, 0.085, 0.52],
                    std::f32::consts::FRAC_PI_2,
                    wood,
                );
                image.cuboid([x, 0.55, -0.45], [0.10, 0.55, 1.25], accent);
                for i in 0..5 {
                    places[group * 5 + i] = (
                        x + if i % 2 == 0 { -0.93 } else { 0.93 },
                        (i as f32 - 2.) * 0.73 - 0.45,
                        if i % 2 == 0 {
                            -std::f32::consts::FRAC_PI_2
                        } else {
                            std::f32::consts::FRAC_PI_2
                        },
                    );
                }
            }
        }
        _ => {
            let main_x = if index == 9 { 1.35 } else { -1.15 };
            let desk_depth = if index == 4 { 0.98 } else { 0.58 };
            table(
                image,
                main_x,
                0.75,
                if index == 4 { 2.05 } else { 1.40 },
                desk_depth,
                false,
                wood,
            );
            places[0] = (main_x, 0.75 - desk_depth - 0.46, std::f32::consts::PI);
            for (at, place) in places.iter_mut().enumerate().skip(1) {
                let angle = at as f32 * std::f32::consts::TAU / 10.;
                *place = (angle.sin() * 4.3, angle.cos() * 2.55 - 0.2, angle);
            }
            for offset in [-0.52, 0.25] {
                image.cuboid([main_x + offset, 1.30, 0.80], [0.24, 0.018, 0.25], 0xe4e5d2);
            }
            if index == 5 {
                for x in [main_x - 1.56, main_x + 1.56] {
                    image.cuboid([x, 0.96, 0.88], [0.045, 0.96, 0.78], accent);
                }
            }
        }
    }
    use assets::Furniture::*;
    match index {
        0 => assets::draw(image, Shelf, [-5.0, 0., 3.75], [1.65, 1.7, 0.65], 0., wood),
        1 => assets::draw(
            image,
            Partition,
            [-4.4, 0., 2.4],
            [1.2, 1.55, 1.25],
            0.2,
            accent,
        ),
        2 => assets::draw(image, Booth, [3.95, 0., 3.4], [3.8, 1.55, 1.5], 0., accent),
        3 => assets::draw(
            image,
            Sofa,
            [-4.8, 0., 1.4],
            [2.2, 1.0, 0.78],
            std::f32::consts::FRAC_PI_2,
            wood,
        ),
        4 => {
            assets::draw(image, Shelf, [-4.8, 0., 3.8], [2.6, 1.9, 0.55], 0., wood);
            table(image, 3.95, 2.7, 1.27, 0.65, false, accent);
        }
        5 => assets::draw(
            image,
            Partition,
            [4.6, 0., 2.7],
            [2.1, 1.77, 1.4],
            0.,
            accent,
        ),
        6 => {
            assets::draw(
                image,
                Booth,
                [-5.05, 0., 2.90],
                [1.55, 1.3, 1.8],
                std::f32::consts::FRAC_PI_2,
                accent,
            );
            table(image, 3.3, 2.75, 1.4, 0.42, false, wood);
        }
        7 => {
            assets::draw(image, Sofa, [-3.75, 0., 3.25], [2.3, 0.91, 0.91], 0., wood);
            assets::draw(
                image,
                Sofa,
                [3.75, 0., 2.7],
                [2.1, 0.91, 0.86],
                -0.2,
                accent,
            );
        }
        8 => {
            for x in [-5.3, 4.9] {
                assets::draw(image, Shelf, [x, 0., 3.5], [2.05, 2.15, 0.68], 0., wood);
            }
        }
        _ => {
            assets::draw(image, Shelf, [4.7, 0., 3.7], [2.15, 2.0, 0.67], 0., wood);
            assets::draw(
                image,
                Table,
                [-4.7, 0., -2.4],
                [1.65, 0.95, 1.4],
                0.,
                accent,
            );
        }
    }
    let board_x = match index {
        5 => -2.0,
        6 => 4.3,
        7 => -3.0,
        _ => -0.6,
    };
    image.cuboid([board_x, 1.43, 4.18], [1.68, 0.78, 0.07], 0xece5d3);
    for x in [board_x - 0.7, board_x + 0.7] {
        image.cuboid([x, 0.44, 4.2], [0.045, 0.47, 0.045], 0x46544b);
    }
    stations::draw(image, index, board_x);
    planter(image, -5.75, 3.3);
    planter(image, 5.6, 2.6);
    let personal = matches!(index, 4 | 5 | 9);
    if personal {
        let (x, z, angle) = places[0];
        chair(image, x, z, angle, accent);
        for (i, person) in seats
            .iter()
            .copied()
            .filter(|person| person.present)
            .enumerate()
        {
            let (x, z, angle) = places[i];
            if i > 0 {
                chair(image, x, z, angle, accent);
            }
            character(image, x, z, person);
        }
    } else {
        for (i, (x, z, angle)) in places.into_iter().enumerate() {
            chair(image, x, z, angle, accent);
            if seats[i].present {
                character(image, x, z, seats[i]);
            }
        }
    }
}

fn character(image: &mut Image, x: f32, z: f32, person: Avatar) {
    let size = match person.form {
        1 => 0.86,
        2 => 1.13,
        _ => 1.,
    };
    let face_z = z - 0.25 + person.pitch * 0.10;
    let face_x = x + person.turn * 0.25;
    let head_y = 1.78 + person.pitch * 0.10;
    image.rounded([x, 1.12, z], [0.35 * size, 0.48, 0.28], person.coat);
    image.rounded(
        [face_x, head_y, face_z],
        [0.27 * size, 0.32, 0.24],
        person.skin,
    );
    image.rounded(
        [face_x, head_y + 0.21, face_z + 0.035],
        [0.27 * size, 0.165, 0.23],
        0x353e35,
    );
    if person.form == 1 {
        image.prism(
            [face_x, head_y + 0.25, face_z],
            [0.30, 0.06, 0.25],
            person.coat,
        );
    }
    for dx in [-0.11, 0.11] {
        image.cuboid(
            [face_x + dx, head_y + 0.028, face_z - 0.216],
            [0.023, 0.022 * (1. - person.blink).max(0.12), 0.028],
            0x30251f,
        );
        image.cuboid(
            [
                face_x + dx,
                head_y + 0.075 + person.brow * 0.03,
                face_z - 0.210,
            ],
            [0.045, 0.012, 0.010],
            0x46372d,
        );
    }
    image.rounded(
        [face_x, head_y - 0.10, face_z - 0.215],
        [
            0.045 + person.smile * 0.045,
            0.012 + person.mouth * 0.09,
            0.023,
        ],
        0x65392b,
    );
    let arm_height = if person.raised { 1.66 } else { 0.95 };
    image.rounded(
        [x + 0.39, arm_height, z - 0.13],
        [0.10, 0.32, 0.11],
        person.coat,
    );
    image.rounded(
        [x + 0.39, if person.raised { 2.0 } else { 0.68 }, z - 0.13],
        [0.08, 0.11, 0.09],
        person.skin,
    );
    if person.mouth > 0.16 {
        image.prism([x, 0.014, z], [0.59, 0.012, 0.54], 0x9ac49d);
    }
}
