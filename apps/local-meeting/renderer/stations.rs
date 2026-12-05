use super::{Color, Image};

fn cards(image: &mut Image, x: f32, y: f32, z: f32, colors: &[Color]) {
    for (i, color) in colors.iter().enumerate() {
        image.cuboid([x + i as f32 * 0.38, y, z], [0.12, 0.14, 0.024], *color);
    }
}

fn rug(image: &mut Image, x: f32, z: f32, extent: [f32; 2], color: Color) {
    image.cuboid([x, 0.018, z], [extent[0], 0.014, extent[1]], color);
}

pub fn draw(image: &mut Image, index: usize, board_x: f32) {
    let paper = 0xe6d8b2;
    let mint = 0x83a995;
    let rust = 0xbd785d;
    let sky = 0x87a8bf;
    let board = 4.075;
    match index {
        0 => {
            for (i, color) in [mint, paper, rust].into_iter().enumerate() {
                let x = board_x + (i as f32 - 1.) * 0.89;
                image.cuboid([x, 1.95, board], [0.33, 0.035, 0.025], color);
                for y in [1.35, 1.65] {
                    image.cuboid([x, y, board], [0.23, 0.10, 0.022], color);
                }
            }
        }
        1 => {
            image.cuboid([3.18, 1.50, 3.96], [0.54, 0.38, 0.045], 0xbfcfbe);
            for y in [1.22, 1.53, 1.84] {
                image.cuboid([4.06, y, 3.96], [0.18, 0.095, 0.043], sky);
            }
        }
        2 => {
            for x in [-3.4, -2.9, -2.4] {
                image.prism([x, 1.27, 3.65], [0.13, 0.11, 0.13], paper);
                image.prism([x, 1.386, 3.65], [0.105, 0.012, 0.105], 0x82614c);
            }
            image.cuboid([-3.0, 1.42, 4.02], [0.88, 0.28, 0.06], 0x77553e);
        }
        3 => {
            image.cuboid([-1.4, 0.67, 3.1], [0.16, 0.48, 0.16], 0x6f5b48);
            image.cuboid([-1.4, 1.14, 3.1], [0.46, 0.055, 0.26], paper);
            image.cuboid([0., 0.40, 2.69], [3.35, 0.026, 0.075], paper);
        }
        4 => {
            for (i, c) in [paper, rust, mint, sky].into_iter().enumerate() {
                image.oriented_box(
                    [3.3 + i as f32 * 0.34, 1.31, 2.65],
                    [0.14, 0.018, 0.27],
                    -0.13,
                    c,
                );
            }
            for (x, c) in [(board_x - 0.65, rust), (board_x + 0.65, sky)] {
                image.cuboid([x, 1.48, board], [0.39, 0.47, 0.03], c);
                cards(image, x - 0.18, 1.45, board - 0.035, &[paper, mint]);
            }
        }
        5 => {
            rug(image, -1.15, -0.15, [2.1, 1.75], 0x889c84);
            image.cuboid([-2.1, 1.56, 1.07], [0.035, 0.27, 0.035], 0x494f40);
            image.prism([-2.1, 1.77, 1.07], [0.24, 0.084, 0.24], paper);
        }
        6 => {
            for (x, c) in [(-2.55, 0xbc8f69), (2.55, 0x7b9a88)] {
                rug(image, x, -0.34, [1.95, 1.50], c);
                image.cuboid([x, 1.32, 0.05], [0.43, 0.02, 0.29], paper);
            }
            cards(
                image,
                board_x - 0.77,
                1.51,
                board,
                &[rust, paper, mint, sky],
            );
        }
        7 => {
            for (i, c) in [sky, paper].into_iter().enumerate() {
                let x = (i as f32 - 0.5) * 1.60;
                image.cuboid([x, 1.59, 3.95], [0.67, 0.37, 0.028], c);
                image.cuboid([x, 1.24, 3.91], [0.48, 0.043, 0.033], rust);
            }
        }
        8 => {
            for x in [-2.48, 2.48] {
                for (i, c) in [rust, mint, paper].into_iter().enumerate() {
                    image.cuboid([x + i as f32 * 0.09, 1.32, 0.45], [0.031, 0.12, 0.09], c);
                }
            }
            cards(
                image,
                board_x - 0.77,
                1.45,
                board,
                &[paper, rust, mint, sky],
            );
        }
        _ => {
            for (i, c) in [paper, mint, sky].into_iter().enumerate() {
                image.oriented_box(
                    [0.66 + i as f32 * 0.49, 1.31, 0.87],
                    [0.19, 0.018, 0.26],
                    (i as f32 - 1.) * 0.22,
                    c,
                );
            }
            cards(
                image,
                board_x - 0.86,
                1.60,
                board,
                &[rust, paper, mint, sky],
            );
        }
    }
}
