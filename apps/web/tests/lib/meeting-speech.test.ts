import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { hasRecentSpeech, MEETING_SPEECH_WORKLET, meetingPlaybackLevel, processMeetingSpeech, setMeetingPlaybackActive } from "@/lib/workspace-messaging/meeting-speech";

it("only active remote playback supplies echo hints", () => {
  const track = { muted: false, enabled: true, readyState: "live" } as MediaStreamTrack;
  const receiver = { track, getSynchronizationSources: () => [{ timestamp: 100, audioLevel: 0.1 }] } as unknown as RTCRtpReceiver;
  expect(meetingPlaybackLevel(receiver, 120)).toBe(0);
  setMeetingPlaybackActive(track, true);
  expect(meetingPlaybackLevel(receiver, 120)).toBe(0.1);
  expect(meetingPlaybackLevel(receiver, 500)).toBe(0);
  track.enabled = false;
  expect(meetingPlaybackLevel(receiver, 120)).toBe(0);
  track.enabled = true;
  setMeetingPlaybackActive(track, false);
  expect(meetingPlaybackLevel(receiver, 120)).toBe(0);
});

it("only treats recent audible RTP sources as remote speech on either timestamp clock", () => {
  const now = 2000;
  for (const timestamp of [now - 20, now + performance.timeOrigin - 20]) {
    expect(hasRecentSpeech({ timestamp, audioLevel: 0.04 }, now)).toBe(true);
    expect(hasRecentSpeech({ timestamp, audioLevel: 0.01 }, now)).toBe(false);
    expect(hasRecentSpeech({ timestamp, audioLevel: 0.04 }, now + 500)).toBe(false);
    expect(hasRecentSpeech({ timestamp }, now)).toBe(false);
  }
});

// Execute the shipped processor, including its real attack, hold and release.
function voice(sampleRate: number) {
  let node!: { process(input: Float32Array[][], output: Float32Array[][]): boolean; port: { onmessage(event: { data: number }): void } };
  runInNewContext(MEETING_SPEECH_WORKLET, {
    AudioWorkletProcessor: class { port = {}; },
    sampleRate,
    registerProcessor(_name: string, Processor: new () => typeof node) { node = new Processor(); },
  });
  const render = (amplitude: number, ms: number) => {
    const block = Float32Array.from({ length: 128 }, (_, i) => (i < 64 ? amplitude : -amplitude));
    const output = new Float32Array(128);
    for (let i = 0; i < sampleRate * ms / 1000; i += block.length) node.process([[block]], [[output]]);
    return Math.abs(output[127]!);
  };
  return { render, remote: (level = 0.04) => node.port.onmessage({ data: level }) };
}

it.each([44100, 48000])("reduces background noise and residual echo without silencing overlapping speech at %i Hz", (rate) => {
  const { render, remote } = voice(rate);
  expect(render(0.002, 200)).toBeLessThan(0.0003);
  const quiet = render(0.005, 100);
  remote();
  expect(render(0.005, 300)).toBeLessThan(quiet * 0.15);
  // Remote activity hints decay even if the tab is paused.
  expect(render(0.005, 200)).toBeCloseTo(quiet, 6);
  remote();
  expect(render(0.05, 8)).toBeCloseTo(0.05, 4);
  expect(render(0.001, 80)).toBeCloseTo(0.001, 5);
  expect(render(0.001, 700)).toBeLessThan(0.00013);
  expect(render(1.1, 100)).toBeLessThan(0.85);
});

it.each([44100, 48000])("keeps soft local speech without a preceding loud peak at %i Hz", (rate) => {
  const { render, remote } = voice(rate);
  remote(0.12);
  expect(render(0.012, 80)).toBeGreaterThan(0.012 * 0.75);
  expect(render(0.015, 80)).toBeCloseTo(0.015, 5);
});

it.each([44100, 48000])("suppresses quiet speaker pickup quickly without clipping double-talk at %i Hz", (rate) => {
  const { render, remote } = voice(rate);
  // The first quiet reflection can reach the microphone before the next RTP
  // level arrives. It must not count as a loud near-end syllable for 120 ms.
  expect(render(0.009, 40)).toBeCloseTo(0.009, 5);
  remote(0.12);
  expect(render(0.009, 65)).toBeLessThan(0.0009);
  expect(render(0.035, 8)).toBeCloseTo(0.035, 4);
  remote(0.12);
  expect(render(0.007, 80)).toBeCloseTo(0.007, 5);
  expect(render(0.009, 130)).toBeLessThan(0.0009);
  expect(render(0.009, 300)).toBeCloseTo(0.009, 5);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mockGraph(ready: Promise<void>) {
  vi.useFakeTimers();
  const track = () => Object.assign(new EventTarget(), { readyState: "live", stop: vi.fn() }) as unknown as MediaStreamTrack;
  const mic = track();
  const processed = track();
  const load = vi.fn(() => ready);
  const close = vi.fn().mockResolvedValue(undefined);
  const source = { connect: vi.fn((node) => node) };
  const filter = { ...source, frequency: {}, Q: {} };
  const sink = { stream: { getAudioTracks: () => [processed] } };
  const postMessage = vi.fn();
  const processor = Object.assign(new EventTarget(), { connect: source.connect, port: { close: vi.fn(), postMessage } });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("MediaStream", class {});
  vi.stubGlobal("AudioContext", class {
    state = "running";
    close = close;
    audioWorklet = { addModule: load };
    createMediaStreamSource = () => source;
    createBiquadFilter = () => filter;
    createMediaStreamDestination = () => sink;
  });
  vi.stubGlobal("AudioWorkletNode", function () { return processor; });
  const publish = vi.fn();
  const dispose = processMeetingSpeech(mic, () => 0.08, publish);
  return { mic, processed, close, publish, postMessage, dispose, processor, filter, sink, connect: source.connect, load };
}

it("routes only to the send track and falls back to native voice on processor failure", async () => {
  const graph = mockGraph(Promise.resolve());
  await vi.advanceTimersByTimeAsync(150);
  expect(graph.load).toHaveBeenCalledOnce();
  expect(graph.filter).toMatchObject({ type: "highpass", frequency: { value: 75 } });
  expect(graph.connect.mock.calls).toEqual([[graph.filter], [graph.processor], [graph.sink]]);
  expect(graph.publish).toHaveBeenCalledWith(graph.processed);
  expect(graph.processed.contentHint).toBe("speech");
  expect(graph.postMessage).toHaveBeenCalledWith(0.08);
  graph.processor.dispatchEvent(new Event("processorerror"));
  expect(graph.publish).toHaveBeenLastCalledWith(graph.mic);
  graph.dispose();
  expect(graph.processed.stop).toHaveBeenCalledOnce();
  expect(graph.mic.stop).not.toHaveBeenCalled();
  expect(graph.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("does not publish a stale processed track when muted during worklet startup", async () => {
  let resume!: () => void;
  const graph = mockGraph(new Promise<void>((resolve) => { resume = resolve; }));
  expect(graph.load).toHaveBeenCalledOnce();
  graph.dispose();
  resume();
  await vi.advanceTimersByTimeAsync(500);
  expect(graph.publish).not.toHaveBeenCalled();
  expect(graph.connect).not.toHaveBeenCalled();
  expect(graph.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
