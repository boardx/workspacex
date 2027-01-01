import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { AvatarMotion, decodeMotion } from "@/lib/workspace-messaging/avatarx/motion";
import { needsPortrait, PortraitBudget } from "@/lib/workspace-messaging/avatarx/portrait-budget";
import { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { attachCapture } from "@/lib/workspace-messaging/avatarx/capture";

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
  it.each([false, true])("bounds startup even after model loading progress (%s)", (progress) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const terminate = vi.fn();
    const worker = { terminate, onmessage: (_event: { data: string }) => {} };
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", { createElement: () => ({ play: async () => {}, pause: vi.fn() }) });
    vi.stubGlobal("MediaStream", class {});
    vi.stubGlobal("Worker", vi.fn(() => worker));
    const camera = new MeetingCamera();
    const track = Object.assign(new EventTarget(), {
      readyState: "live", getSettings: () => ({}), stop: vi.fn(),
    }) as unknown as MediaStreamTrack;
    try {
      camera.takeOver(track);
      attachCapture(camera, track, { motion: new AvatarMotion("me", "designer"), report: vi.fn() });
      vi.advanceTimersByTime(25000);
      if (progress) {
        worker.onmessage({ data: "loading-model" });
        vi.advanceTimersByTime(45000);
        worker.onmessage({ data: "loading-model" });
      }
      vi.advanceTimersByTime(4999);
      expect(camera.snapshot().source).toBe(track);
      vi.advanceTimersByTime(1);
      expect(camera.snapshot().error).toContain("语音驱动");
      expect(track.stop).toHaveBeenCalledOnce();
      expect(terminate).toHaveBeenCalledOnce();
    } finally {
      camera.close();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("skips tracking jitter without swallowing slow turns, speech or a new portrait", () => {
    const idle = { preset: "designer", turn: 0, talking: false, pose: undefined };
    const pose = decodeMotion(encode(4))!;
    const last = { ...idle, pose };
    expect(needsPortrait(undefined, idle)).toBe(true);
    expect(needsPortrait(idle, idle)).toBe(false);
    expect(needsPortrait(idle, { ...idle, talking: true })).toBe(true);
    expect(needsPortrait(idle, { ...idle, preset: "host" })).toBe(true);
    expect(needsPortrait(idle, { ...idle, turn: 0.2 })).toBe(true);
    expect(needsPortrait(idle, last)).toBe(true);
    expect(needsPortrait(last, idle)).toBe(true);
    expect(needsPortrait(last, { ...last, pose: { ...pose, sequence: 5, yaw: pose.yaw + 0.03 } })).toBe(false);
    expect(needsPortrait(last, { ...last, pose: { ...pose, sequence: 6, yaw: pose.yaw + 0.09 } })).toBe(true);
    expect(needsPortrait(last, { ...last, pose: { ...pose, mouth: 0 } })).toBe(true);
  });

  it("returns after expensive work and rotates the next visible portrait fairly", () => {
    const budget = new PortraitBudget();
    let clock = 0;
    const drawn: number[] = [];
    const views = new Set([0, 1, 2, 3].map(id => () => {
      if (id === 1) return false; // Scrolled out of view.
      drawn.push(id);
      clock += 12;
      return true;
    }));
    for (let i = 0; i < 6; i++) budget.render(16 * i, views, () => clock);
    expect(drawn).toEqual([0, 2, 3, 0, 2, 3]);
  });

  it("adapts to delayed GPU frames, protects speakers and requires sustained recovery", () => {
    const budget = new PortraitBudget();
    const draw = new Set([() => true]);
    const frame = (at: number) => budget.render(at, draw, () => 0);
    const normal = () => budget.quality(3, false, false, false);
    frame(0);
    frame(85);
    expect(normal().fps).toBe(15);
    frame(170);
    expect(normal()).toEqual({ size: 192, fps: 5 });
    expect(budget.quality(3, true, true, false).fps).toBeGreaterThan(normal().fps);
    for (let t = 186; t < 6186; t += 16) frame(t);
    expect(normal().fps).toBe(5);
    frame(6186);
    expect(normal()).toEqual({ size: 448, fps: 15 });
    expect(budget.quality(3, false, true, true)).toEqual({ size: 192, fps: 3 });
    expect(budget.quality(1, false, false, false).fps).toBe(30);
  });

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
