import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { PCM_AUDIO_WORKLET_SOURCE, PCM_FRAME_BYTES, downsampleToPcm16Le } from "@/lib/PcmAudioWorklet";

/** Execute the actual registered processor with the same input/port shape as Web Audio. */
function createProcessor(sampleRate: number) {
  const frames: ArrayBuffer[] = [];
  let allocations = 0;
  let acknowledgements = 0;
  const port = {
    onmessage: (_event: { data: { type: string } }) => {},
    postMessage(payload: ArrayBuffer | { type: string }, transfers?: ArrayBuffer[]) {
      if ("type" in payload) {
        if (payload.type === "flushed") acknowledgements++;
      } else {
        frames.push(structuredClone(payload, { transfer: transfers }));
      }
    },
  };
  let processor!: { process(inputs: Float32Array[][]): boolean };
  runInNewContext(PCM_AUDIO_WORKLET_SOURCE, {
    sampleRate,
    AudioWorkletProcessor: class { port = port; },
    ArrayBuffer: class extends ArrayBuffer {
      constructor(length: number) { super(length); allocations++; }
    },
    registerProcessor(_name: string, Processor: new () => typeof processor) {
      processor = new Processor();
    },
  });
  return {
    frames,
    get allocations() { return allocations; },
    get acknowledgements() { return acknowledgements; },
    write(...channels: Float32Array[]) { return processor.process([channels]); },
    stop() { port.onmessage({ data: { type: "stop" } }); },
  };
}

describe("registered PCM processor", () => {
  it.each([8_000, 16_000, 44_100, 48_000])("preserves one second across uneven blocks at %i Hz", (rate) => {
    const audio = Float32Array.from({ length: rate }, (_, i) => (i % 127 - 63) / 63);
    const processor = createProcessor(rate);
    for (let offset = 0; offset < rate; offset += 128) processor.write(audio.subarray(offset, offset + 128));
    expect(processor.frames.map((f) => f.byteLength)).toEqual(Array(12).fill(PCM_FRAME_BYTES));
    processor.stop();
    expect(processor.acknowledgements).toBe(1);
    expect(processor.frames.at(-1)?.byteLength).toBe(PCM_FRAME_BYTES / 2);
    const actual = Buffer.concat(processor.frames.map((frame) => Buffer.from(frame)));
    const expected = Buffer.from(downsampleToPcm16Le([audio], rate));
    expect(actual.length).toBe(32_000);
    expect(actual.equals(expected)).toBe(true);
  });

  it("reuses a single PCM buffer across small render quanta and ignores post-stop input", () => {
    const processor = createProcessor(48_000);
    const samples = new Float32Array(128).fill(1);
    for (let count = 0; count < 30; count++) processor.write(samples, samples);
    expect(processor.allocations).toBeLessThanOrEqual(2);
    expect(processor.frames).toHaveLength(1);
    expect(processor.frames[0]?.byteLength).toBe(PCM_FRAME_BYTES);
    processor.stop();
    expect(processor.write(samples)).toBe(false);
    expect(processor.frames).toHaveLength(1);
  });

  it("mixes channels and outputs little-endian signed PCM at the actual worklet boundary", () => {
    const processor = createProcessor(16_000);
    processor.write(Float32Array.of(1, -2, 1, NaN), Float32Array.of(1, -1, -1, 0.5));
    processor.stop();
    expect(Array.from(new Uint8Array(processor.frames[0]!))).toEqual([255, 127, 0, 128, 0, 0, 0, 32]);
  });
});
