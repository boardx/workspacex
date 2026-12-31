import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { AvatarMotion, decodeMotion } from "@/lib/workspace-messaging/avatarx/motion";
import { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";

function encode(sequence: number) {
  const bytes = readFileSync("public/meeting-background/avatarx.wasm");
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(bytes))).exports;
  const { buffer } = wasm.memory as WebAssembly.Memory;
  const input = new Float32Array(buffer, (wasm.INPUT as WebAssembly.Global).value, 55);
  input.set([-0.25, 0.5, 0.1]);
  input[3 + 9] = input[3 + 10] = 1;
  input[3 + 25] = 0.75;
  input[3 + 44] = input[3 + 45] = 0.4;
  const size = (wasm.pack as (seq: number) => number)(sequence);
  const start = (wasm.OUTPUT as WebAssembly.Global).value;
  return buffer.slice(start, start + size);
}

describe("AvatarX V2", () => {
  it("decodes the actual Rust binary, handles wrap-around and rejects corrupt or stale samples", () => {
    const packet = encode(0);
    expect(packet.byteLength).toBe(58);
    const pose = decodeMotion(packet, 65535);
    expect(pose?.yaw).toBeCloseTo(-0.25);
    expect(pose?.pitch).toBeCloseTo(0.5);
    expect(pose?.mouth).toBeCloseTo(0.75);
    expect(pose?.smile).toBeCloseTo(0.4);
    expect(pose?.blink).toBe(1);
    expect(decodeMotion(packet, 0)).toBeUndefined();
    expect(decodeMotion(encode(65534), 0)).toBeUndefined();
    expect(decodeMotion(new ArrayBuffer(58))).toBeUndefined();
    expect(decodeMotion(packet.slice(1))).toBeUndefined();
  });

  it("drops congested motion per peer and closes the previous channels on reconnect", () => {
    const channel = (bufferedAmount = 0) => ({
      readyState: "open", bufferedAmount, send: vi.fn(), close: vi.fn(),
    });
    const motion = new AvatarMotion("a", "host");
    const fast = channel(), slow = channel(4096);
    const peer = (data: typeof fast) => ({
      createDataChannel: (label: string) => label === "axmc-v1" ? data : channel(),
    }) as unknown as RTCPeerConnection;
    motion.connect("b", peer(fast));
    motion.connect("c", peer(slow));
    motion.publish(encode(1));
    expect(fast.send).toHaveBeenCalledOnce();
    expect(slow.send).not.toHaveBeenCalled();
    motion.connect("b", peer(channel()));
    expect(fast.close).toHaveBeenCalledOnce();
    motion.disconnect("c");
    expect(slow.close).toHaveBeenCalledOnce();
  });

  it("stops capture on inference failure without stopping another camera", () => {
    const camera = new MeetingCamera();
    const track = Object.assign(new EventTarget(), {
      getSettings: () => ({}), getConstraints: () => ({}), stop: vi.fn(),
    });
    camera.takeOver(track as unknown as MediaStreamTrack);
    camera.failTracking({} as MediaStreamTrack);
    expect(track.stop).not.toHaveBeenCalled();
    camera.failTracking(track as unknown as MediaStreamTrack);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(camera.snapshot().source).toBeUndefined();
    expect(camera.snapshot().error).toContain("语音驱动");
  });
});
