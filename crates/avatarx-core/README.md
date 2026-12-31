# AvatarX motion codec

Build from the repository root with Rust 1.100.1 and the wasm32-unknown-unknown target installed.

```sh
rustc --edition 2021 -C opt-level=z -C panic=abort -C strip=symbols --target wasm32-unknown-unknown --crate-type cdylib crates/avatarx-core/src/lib.rs -o apps/web/public/meeting-background/avatarx.wasm
rustc --edition 2021 --test crates/avatarx-core/src/lib.rs -o /tmp/avatarx-test && /tmp/avatarx-test
```

AXMC v1 encodes a magic/version byte, little-endian wrapping u16 sequence,
yaw/pitch/roll in radians (signed around 128, ±1 radian), and 52 MediaPipe
Face Landmarker coefficients in model order. At 15 Hz the ceiling is 6.96
kbit/s of motion payload **per peer**, excluding WebRTC overhead, audio,
profile selection and optional screen sharing. Every sample is absolute.
The web client expires stale samples and falls back to the voice meter.
