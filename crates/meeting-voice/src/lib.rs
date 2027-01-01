//! One single-threaded Wasm instance per mixing desk. Channels are planar.
//! Slots 0..locals include this desk. The remaining inputs are group-only buses.
const LOCAL: usize = 10;
const REMOTE: usize = 9;
const FRAMES: usize = 128;
type Block = [f32; FRAMES];

pub struct Desk {
    input: [Block; LOCAL + REMOTE],
    output: [Block; LOCAL + 1],
}

impl Desk {
    pub const fn new() -> Self {
        Self {
            input: [[0.; FRAMES]; LOCAL + REMOTE],
            output: [[0.; FRAMES]; LOCAL + 1],
        }
    }

    // Limit only AFTER subtraction. Limiting the sum before subtraction
    // would feed a participant's own signal back into their headphones.
    fn sample(value: f64) -> f32 {
        value.clamp(-1., 1.) as f32
    }

    fn accumulate(sum: &mut [f64; FRAMES], channel: &mut Block) {
        for (total, sample) in sum.iter_mut().zip(channel.iter_mut()) {
            if !sample.is_finite() {
                *sample = 0.;
            }
            *total += f64::from(*sample);
        }
    }

    pub fn process(&mut self, locals: usize, groups: usize) -> bool {
        if !(1..=LOCAL).contains(&locals) || groups > REMOTE {
            self.output.fill([0.; FRAMES]);
            return false;
        }
        let mut sum = [0f64; FRAMES];
        let (local, incoming) = self.input[..locals + groups].split_at_mut(locals);
        // Export only local voices. Never send another group's audio back.
        for channel in local {
            Self::accumulate(&mut sum, channel);
        }
        for (out, total) in self.output[locals].iter_mut().zip(sum.iter()) {
            *out = Self::sample(*total);
        }
        for channel in incoming {
            Self::accumulate(&mut sum, channel);
        }
        for (out, own) in self.output[..locals].iter_mut().zip(self.input.iter()) {
            for f in 0..FRAMES {
                out[f] = Self::sample(sum[f] - f64::from(own[f]));
            }
        }
        true
    }
}

impl Default for Desk {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use std::cell::RefCell;
    thread_local! {
        static DESK: RefCell<Desk> = const { RefCell::new(Desk::new()) };
    }
    // JS writes the active inputs before calling mix and reads the outputs
    // after it returns. The storage never moves during the instance lifetime.
    #[no_mangle]
    pub extern "C" fn inputs() -> *mut f32 {
        DESK.with_borrow_mut(|d| d.input.as_mut_ptr().cast())
    }
    #[no_mangle]
    pub extern "C" fn outputs() -> *const f32 {
        DESK.with_borrow(|d| d.output.as_ptr().cast())
    }
    #[no_mangle]
    pub extern "C" fn frames() -> usize {
        FRAMES
    }
    #[no_mangle]
    pub extern "C" fn mix(locals: usize, groups: usize) -> bool {
        DESK.with_borrow_mut(|d| d.process(locals, groups))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn isolated_tones_reach_every_intended_destination_once() {
        for n in 1..=LOCAL {
            for g in 0..=REMOTE {
                let mut desk = Desk::new();
                for (source, input) in desk.input.iter_mut().take(n + g).enumerate() {
                    input[source] = 0.25;
                }
                assert!(desk.process(n, g));
                for (recipient, output) in desk.output.iter().take(n + 1).enumerate() {
                    for (f, &actual) in output.iter().enumerate() {
                        let audible = if recipient == n {
                            f < n
                        } else {
                            f < n + g && f != recipient
                        };
                        assert_eq!(actual, if audible { 0.25 } else { 0. });
                    }
                }
                desk.input.fill([0.; FRAMES]);
                assert!(desk.process(n, g));
                assert!(desk.output.iter().flatten().all(|&s| s == 0.));
            }
        }
    }

    #[test]
    fn clip_after_subtraction_and_contain_invalid_samples() {
        let mut d = Desk::new();
        d.input[0].fill(0.875);
        d.input[1].fill(0.5);
        d.input[2].fill(f32::NAN);
        d.input[3].fill(f32::INFINITY);
        assert!(d.process(3, 1));
        assert_eq!(d.output[0], [0.5; FRAMES]);
        assert_eq!(d.output[1], [0.875; FRAMES]);
        assert_eq!(d.output[2], [1.; FRAMES]);
        assert_eq!(d.output[3], [1.; FRAMES]);
        d.input[0].fill(-0.875);
        d.input[1].fill(-0.5);
        assert!(d.process(3, 1));
        assert_eq!(d.output[3], [-1.; FRAMES]);
    }

    #[test]
    fn invalid_layout_fails_silent_without_panicking() {
        let mut d = Desk::new();
        for (n, g) in [(0, 0), (LOCAL + 1, 0), (1, usize::MAX)] {
            d.output.fill([0.5; FRAMES]);
            assert!(!d.process(n, g));
            assert!(d.output.iter().flatten().all(|&s| s == 0.));
        }
    }
}
