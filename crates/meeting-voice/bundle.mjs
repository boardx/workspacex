// Update the self-contained browser asset after rebuilding the Rust crate.
import {copyFile,chmod} from "node:fs/promises";
const asset = new URL("../../apps/web/public/meeting-voice/voice.wasm", import.meta.url);
await copyFile(new URL("./target/wasm32-unknown-unknown/release/meeting_voice.wasm", import.meta.url), asset);
await chmod(asset, 0o644);
