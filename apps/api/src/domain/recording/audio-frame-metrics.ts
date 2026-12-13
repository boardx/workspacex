/**
 * PCM16LE 16 kHz mono audio frame aggregation and signal metering.
 *
 * Aligns with issue #1335: aggregates AudioWorklet micro-quanta into stable ~80ms (2560B)
 * WebSocket transport frames and flushes any remaining tail bytes on stop.
 */

export const PCM16_16KHZ_BYTES_PER_SECOND = 32_000;
export const PCM16_16KHZ_80MS_BYTES = 2_560;
const SILENCE_RMS_THRESHOLD = 0.005;
const CLIPPING_SAMPLE_THRESHOLD = 32_700;

export interface Pcm16FrameMetrics {
  readonly rms: number;
  readonly dbfs: number;
  readonly peakSample: number;
  readonly isSilent: boolean;
  readonly isClipping: boolean;
  readonly durationMs: number;
}

export interface FrameAggregatorStats {
  readonly totalInputBytes: number;
  readonly emittedFrames: number;
  readonly bufferedBytes: number;
}

export class Pcm16FrameAggregator {
  private readonly frameBytes: number;
  private chunks: Uint8Array[] = [];
  private buffered = 0;
  private totalInputBytes = 0;
  private emittedFrames = 0;

  constructor(frameBytes = PCM16_16KHZ_80MS_BYTES) {
    if (!Number.isInteger(frameBytes) || frameBytes < 2 || frameBytes % 2 !== 0) {
      throw new RangeError("frameBytes must be an even positive integer");
    }
    this.frameBytes = frameBytes;
  }

  push(chunk: Uint8Array): Uint8Array[] {
    if (chunk.byteLength === 0) return [];
    this.totalInputBytes += chunk.byteLength;
    this.chunks.push(chunk);
    this.buffered += chunk.byteLength;

    if (this.buffered < this.frameBytes) return [];

    const combined = this.takeAll();
    const out: Uint8Array[] = [];
    let offset = 0;
    while (offset + this.frameBytes <= combined.byteLength) {
      out.push(combined.subarray(offset, offset + this.frameBytes));
      offset += this.frameBytes;
      this.emittedFrames++;
    }
    if (offset < combined.byteLength) {
      const rem = combined.subarray(offset);
      this.chunks = [rem];
      this.buffered = rem.byteLength;
    }
    return out;
  }

  flush(): Uint8Array | null {
    if (this.buffered === 0) return null;
    const tail = this.takeAll();
    this.emittedFrames++;
    return tail;
  }

  stats(): FrameAggregatorStats {
    return {
      totalInputBytes: this.totalInputBytes,
      emittedFrames: this.emittedFrames,
      bufferedBytes: this.buffered,
    };
  }

  private takeAll(): Uint8Array {
    if (this.chunks.length === 1) {
      const single = this.chunks[0]!;
      this.chunks = [];
      this.buffered = 0;
      return single;
    }
    const merged = new Uint8Array(this.buffered);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    this.chunks = [];
    this.buffered = 0;
    return merged;
  }
}

export function analyzePcm16Frame(bytes: Uint8Array): Pcm16FrameMetrics {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount === 0) {
    return { rms: 0, dbfs: -Infinity, peakSample: 0, isSilent: true, isClipping: false, durationMs: 0 };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  let sumSquares = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = view.getInt16(i * 2, true);
    const abs = sample < 0 ? -sample : sample;
    if (abs > peak) peak = abs;
    const norm = sample / 32768;
    sumSquares += norm * norm;
  }
  const rms = Math.sqrt(sumSquares / sampleCount);
  const dbfs = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  return {
    rms,
    dbfs,
    peakSample: peak,
    isSilent: rms < SILENCE_RMS_THRESHOLD,
    isClipping: peak >= CLIPPING_SAMPLE_THRESHOLD,
    durationMs: Math.round((sampleCount * 2 * 1000) / PCM16_16KHZ_BYTES_PER_SECOND),
  };
}
