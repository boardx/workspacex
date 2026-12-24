import { afterEach, expect, it, vi } from "vitest";
import { startPcmAudioWorklet } from "@/lib/PcmAudioWorklet";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  const track = Object.assign(new EventTarget(), { readyState: "live", stop: vi.fn() });
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  const getUserMedia = vi.fn(async () => stream);
  const port = {
    onmessage: null as null | ((event: { data: unknown }) => void),
    postMessage: vi.fn(),
    close: vi.fn(),
  };
  const node = Object.assign(new EventTarget(), { port, connect: vi.fn(), disconnect: vi.fn() });
  const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const addModule = vi.fn(async () => {});
  const context = {
    state: "running", sampleRate: 48_000, audioWorklet: { addModule }, destination: {},
    resume: vi.fn(async () => {}), close: vi.fn(async () => {}),
    createMediaStreamSource: vi.fn(() => source), createGain: vi.fn(() => gain),
  };
  const revoke = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", vi.fn(() => context));
  vi.stubGlobal("AudioWorkletNode", vi.fn(() => node));
  vi.stubGlobal("URL", { createObjectURL: () => "blob:worklet", revokeObjectURL: revoke });
  return { track, stream, getUserMedia, port, node, context, addModule, gain, source, revoke };
}

it("rejects unsupported audio before prompting for microphone access", async () => {
  const { getUserMedia } = setup();
  vi.stubGlobal("AudioWorkletNode", undefined);
  await expect(startPcmAudioWorklet()).rejects.toMatchObject({ kind: "capture-failed" });
  expect(getUserMedia).not.toHaveBeenCalled();
});

it("rejects ended input and releases the stream", async () => {
  const { track } = setup();
  track.readyState = "ended";
  await expect(startPcmAudioWorklet()).rejects.toMatchObject({ kind: "no-microphone" });
  expect(track.stop).toHaveBeenCalledOnce();
});

it.each(["context", "source", "module", "worklet", "connection"])("releases partial resources after %s setup fails", async (stage) => {
  const { context, track, gain, node, addModule, revoke } = setup();
  const fail = () => { throw new Error("setup error"); };
  if (stage === "context") vi.stubGlobal("AudioContext", vi.fn(fail));
  if (stage === "source") context.createMediaStreamSource.mockImplementation(fail);
  if (stage === "module") addModule.mockRejectedValue(new Error("blocked module"));
  if (stage === "worklet") vi.stubGlobal("AudioWorkletNode", vi.fn(fail));
  if (stage === "connection") gain.connect.mockImplementation(fail);
  context.close.mockRejectedValue(new Error("close error"));
  await expect(startPcmAudioWorklet()).rejects.toMatchObject({ kind: "capture-failed" });
  expect(track.stop).toHaveBeenCalledOnce();
  if (stage !== "context") expect(context.close).toHaveBeenCalledOnce();
  if (addModule.mock.calls.length) expect(revoke).toHaveBeenCalledWith("blob:worklet");
  if (stage === "connection") expect(node.disconnect).toHaveBeenCalledOnce();
});

it("keeps the selected virtual recording input unprocessed", async () => {
  const { getUserMedia, port } = setup();
  Object.assign(navigator.mediaDevices, { enumerateDevices: async () => [
    { kind: "audioinput", deviceId: "source", label: "OrayVirtualAudioDevice" },
  ] });
  const handle = await startPcmAudioWorklet({ deviceId: "source" });
  port.postMessage.mockImplementation(() => port.onmessage?.({ data: { type: "flushed" } }));
  await handle.stop();
  expect(getUserMedia).toHaveBeenCalledWith({
    audio: { channelCount: 1, deviceId: { exact: "source" }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
});

it("rejects a different microphone before starting the worklet", async () => {
  const { track, addModule } = setup();
  Object.assign(track, { getSettings: () => ({ deviceId: "wrong" }) });
  await expect(startPcmAudioWorklet({ deviceId: "requested" })).rejects.toMatchObject({ kind: "no-microphone" });
  expect(track.stop).toHaveBeenCalledOnce();
  expect(addModule).not.toHaveBeenCalled();
});

it("does not request permission after cancellation during device enumeration", async () => {
  const { getUserMedia } = setup();
  const controller = new AbortController();
  Object.assign(navigator.mediaDevices, { enumerateDevices: async () => [] });
  const opening = startPcmAudioWorklet({ deviceId: "requested", signal: controller.signal });
  controller.abort();
  await expect(opening).rejects.toThrow();
  expect(getUserMedia).not.toHaveBeenCalled();
});

it("resumes suspended audio and leaves live capture independent of the startup signal", async () => {
  const { context, getUserMedia, track, port } = setup();
  context.state = "suspended";
  context.resume.mockImplementation(async () => { context.state = "running"; });
  const controller = new AbortController();
  const handle = await startPcmAudioWorklet({ deviceId: "desk", signal: controller.signal });
  expect(context.resume).toHaveBeenCalledOnce();
  expect(getUserMedia).toHaveBeenCalledWith({ audio: expect.objectContaining({ deviceId: { exact: "desk" } }) });
  controller.abort();
  expect(track.stop).not.toHaveBeenCalled();
  port.postMessage.mockImplementation(() => port.onmessage?.({ data: { type: "flushed" } }));
  await handle.stop();
  expect(track.stop).toHaveBeenCalledOnce();
});

it("bounds suspended startup even if the browser never settles resume", async () => {
  vi.useFakeTimers();
  const { context, track } = setup();
  context.state = "suspended";
  context.resume.mockReturnValue(new Promise(() => {}));
  const result = expect(startPcmAudioWorklet()).rejects.toMatchObject({ kind: "capture-failed" });
  await vi.runAllTimersAsync();
  await result;
  expect(track.stop).toHaveBeenCalledOnce();
});

it("stops a late permission grant after startup cancellation", async () => {
  const { stream, getUserMedia, track, addModule } = setup();
  const controller = new AbortController();
  let grant!: (value: typeof stream) => void;
  getUserMedia.mockReturnValue(new Promise((resolve) => { grant = resolve; }));
  const opening = startPcmAudioWorklet({ signal: controller.signal });
  controller.abort();
  await expect(opening).rejects.toThrow();
  grant(stream);
  await Promise.resolve();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(addModule).not.toHaveBeenCalled();
});

it("cleans up immediately if cancelled during worklet module registration", async () => {
  const { track, addModule, context, revoke } = setup();
  const controller = new AbortController();
  addModule.mockReturnValue(new Promise(() => {}));
  const opening = startPcmAudioWorklet({ signal: controller.signal });
  await vi.waitFor(() => expect(addModule).toHaveBeenCalledOnce());
  controller.abort();
  await expect(opening).rejects.toThrow();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(context.close).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledWith("blob:worklet");
});

it("stops and replays a microphone disconnect that happened before subscription", async () => {
  const { track, node, port } = setup();
  const handle = await startPcmAudioWorklet();
  track.dispatchEvent(new Event("ended"));
  const failed = vi.fn();
  handle.onError?.(failed);
  node.dispatchEvent(new Event("processorerror"));
  expect(failed).toHaveBeenCalledOnce();
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ kind: "no-microphone" }));
  expect(port.close).toHaveBeenCalledOnce();
  await handle.stop();
  expect(track.stop).toHaveBeenCalledOnce();
});

it("propagates a processor failure once and releases input", async () => {
  const { track, node } = setup();
  const handle = await startPcmAudioWorklet();
  const failed = vi.fn();
  handle.onError?.(failed);
  node.dispatchEvent(new Event("processorerror"));
  track.dispatchEvent(new Event("ended"));
  expect(failed).toHaveBeenCalledOnce();
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ kind: "capture-failed" }));
  expect(track.stop).toHaveBeenCalledOnce();
});

it("shares one pending flush, clears its timer on ACK and releases even if disconnect throws or close hangs", async () => {
  vi.useFakeTimers();
  const { port, track, node, context } = setup();
  context.close.mockReturnValue(new Promise(() => {}));
  node.disconnect.mockImplementation(() => { throw new Error("already disconnected"); });
  const handle = await startPcmAudioWorklet();
  const stopped = handle.stop();
  expect(handle.stop()).toBe(stopped);
  expect(port.postMessage).toHaveBeenCalledOnce();
  port.onmessage?.({ data: { type: "flushed" } });
  await stopped;
  expect(track.stop).toHaveBeenCalledOnce();
  expect(port.onmessage).toBeNull();
  expect(port.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("bounds a missing flush acknowledgment and ignores late frames", async () => {
  vi.useFakeTimers();
  const { port, track } = setup();
  const handle = await startPcmAudioWorklet();
  const frame = vi.fn();
  handle.onFrame(frame);
  const stopped = handle.stop();
  await vi.advanceTimersByTimeAsync(250);
  await stopped;
  expect(track.stop).toHaveBeenCalledOnce();
  port.onmessage?.({ data: new ArrayBuffer(4) });
  expect(frame).not.toHaveBeenCalled();
});
