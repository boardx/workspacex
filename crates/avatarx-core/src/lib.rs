//! AXMC v1. Every packet is independently decodable after loss or reordering.
#![cfg_attr(target_arch = "wasm32", no_std)]

pub const INPUTS: usize = 3 + 52;
pub const SIZE: usize = 3 + INPUTS;

pub fn encode(sequence: u16, input: &[f32; INPUTS]) -> [u8; SIZE] {
    let mut out = [0; SIZE];
    out[0] = 0xa2;
    out[1..3].copy_from_slice(&sequence.to_le_bytes());
    for (i, x) in input.iter().copied().enumerate() {
        let x = if x.is_finite() { x } else { 0.0 };
        out[i + 3] = if i < 3 {
            (128.5 + 127.0 * x.clamp(-1.0, 1.0)) as u8
        } else {
            (0.5 + 255.0 * x.clamp(0.0, 1.0)) as u8
        };
    }
    out
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;

    #[panic_handler]
    fn panic(_: &core::panic::PanicInfo) -> ! {
        core::arch::wasm32::unreachable()
    }

    // Each dedicated worker owns one single-threaded instance and these fixed buffers.
    #[no_mangle]
    pub static mut INPUT: [f32; INPUTS] = [0.0; INPUTS];
    #[no_mangle]
    pub static mut OUTPUT: [u8; SIZE] = [0; SIZE];

    #[no_mangle]
    pub extern "C" fn pack(sequence: u16) -> usize {
        unsafe {
            OUTPUT = encode(sequence, &core::ptr::addr_of!(INPUT).read());
        }
        SIZE
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn packet_format_and_bounds() {
        let mut input = [0.0; INPUTS];
        input[..7].copy_from_slice(&[-2.0, 0.0, 2.0, -0.1, 0.5, 1.2, f32::NAN]);
        input[54] = 1.0;
        let packet = encode(0x1234, &input);
        assert_eq!(packet.len(), 58);
        assert_eq!(
            &packet[..10],
            &[0xa2, 0x34, 0x12, 1, 128, 255, 0, 128, 255, 0]
        );
        assert_eq!(packet[57], 255);
    }
}
