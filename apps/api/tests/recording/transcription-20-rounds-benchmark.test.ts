/**
 * Realtime Transcription 20-Round Benchmark Test Suite (Rounds 1-5, 9-10:
 * PCM16LE 80ms Frame Aggregation, RMS/Clipping Metering, SRT/VTT/Markdown Export,
 * Quality & Speaker Analytics, Multi-Carrier PII Invariants, and Throughput Stress).
 *
 * Written test-first before implementing Rounds 1-10.
 */
import { describe, expect, it } from "vitest";
import {
  analyzePcm16Frame,
  Pcm16FrameAggregator,
  PCM16_16KHZ_80MS_BYTES,
} from "../../src/domain/recording/audio-frame-metrics";
import {
  renderTranscriptJsonl,
  renderTranscriptMarkdown,
  renderTranscriptSrt,
  renderTranscriptVtt,
  summarizeTranscriptMetrics,
  type TranscriptLineSource,
} from "../../src/domain/recording/transcript-file";
import { transcribe, type TranscriptionPolicy } from "../../src/domain/recording/transcription-core";

const SAMPLE_SEGMENTS: TranscriptLineSource[] = [
  {
    id: "seg-1",
    sessionId: "sess-1",
    trackId: "track-1",
    sourceType: "interview",
    anchor: { startMs: 0, endMs: 4250, messageId: null },
    speakerChannelId: "Speaker A",
    status: "final",
    lowConfidence: false,
    text: "Welcome to the Q3 product review.",
    piiFindings: [],
  },
  {
    id: "seg-2",
    sessionId: "sess-1",
    trackId: "track-1",
    sourceType: "interview",
    anchor: { startMs: 4500, endMs: 11200, messageId: null },
    speakerChannelId: "Speaker B",
    status: "final",
    lowConfidence: true,
    text: "Our latency dropped below 400ms after frame aggregation.",
    piiFindings: [{ kind: "email", replacement: "[EMAIL]" } as never],
  },
  {
    id: "seg-3",
    sessionId: "sess-1",
    trackId: "track-1",
    sourceType: "interview",
    anchor: { startMs: 11200, endMs: 15000, messageId: null },
    speakerChannelId: null,
    status: "pending-manual",
    lowConfidence: false,
    text: "Overlapping discussion segment.",
    piiFindings: [],
  },
];

describe("Transcription Rounds 1-2: PCM16LE 80ms Frame Aggregation & Signal Metering", () => {
  it("R1: Pcm16FrameAggregator batches micro-quanta into exact 80ms (2560B) frames and flushes tail cleanly", () => {
    const agg = new Pcm16FrameAggregator();
    expect(PCM16_16KHZ_80MS_BYTES).toBe(2560);

    // Feed 30 x 256B chunks = 7680B = exactly 3 full 2560B frames + 128B tail
    const emitted: Uint8Array[] = [];
    for (let i = 0; i < 30; i++) {
      emitted.push(...agg.push(new Uint8Array(256).fill(i & 0xff)));
    }
    emitted.push(...agg.push(new Uint8Array(128).fill(7)));
    expect(emitted).toHaveLength(3);
    expect(emitted.every((f) => f.byteLength === 2560)).toBe(true);

    const tail = agg.flush();
    expect(tail?.byteLength).toBe(128);
    expect(agg.flush()).toBeNull();
    expect(agg.stats().totalInputBytes).toBe(30 * 256 + 128);
    expect(agg.stats().emittedFrames).toBe(4);
  });

  it("R2: analyzePcm16Frame computes RMS, dBFS, silence detection, and clipping detection accurately", () => {
    const silence = new Int16Array(1280); // 80ms @ 16kHz
    const silentMetrics = analyzePcm16Frame(new Uint8Array(silence.buffer));
    expect(silentMetrics.rms).toBe(0);
    expect(silentMetrics.isSilent).toBe(true);
    expect(silentMetrics.isClipping).toBe(false);

    const clipped = new Int16Array(1280).fill(32767);
    const clipMetrics = analyzePcm16Frame(new Uint8Array(clipped.buffer));
    expect(clipMetrics.rms).toBeGreaterThan(0.99);
    expect(clipMetrics.isSilent).toBe(false);
    expect(clipMetrics.isClipping).toBe(true);
    expect(clipMetrics.durationMs).toBe(80);
  });
});

describe("Transcription Rounds 3-5: SRT, WebVTT, Markdown Exports & Quality Analytics", () => {
  it("R3: renderTranscriptSrt produces valid SRT cues with HH:MM:SS,mmm timestamps and speaker labels", () => {
    const srt = renderTranscriptSrt(SAMPLE_SEGMENTS);
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:04,250\n[Speaker A] Welcome to the Q3 product review.");
    expect(srt).toContain("2\n00:00:04,500 --> 00:00:11,200\n[Speaker B] Our latency dropped below 400ms after frame aggregation.");
    expect(srt).toContain("3\n00:00:11,200 --> 00:00:15,000\nOverlapping discussion segment.");
  });

  it("R4: renderTranscriptVtt & renderTranscriptMarkdown produce clean WebVTT and Markdown exports", () => {
    const vtt = renderTranscriptVtt(SAMPLE_SEGMENTS);
    expect(vtt.startsWith("WEBVTT\n\n")).toBe(true);
    expect(vtt).toContain("00:00:00.000 --> 00:00:04.250\n[Speaker A] Welcome to the Q3 product review.");

    const md = renderTranscriptMarkdown("Q3 Product Review", SAMPLE_SEGMENTS);
    expect(md).toContain("# Q3 Product Review");
    expect(md).toContain("**Speaker A**");
    expect(md).toContain("[00:00]");
    expect(md).toContain("Our latency dropped below 400ms");
  });

  it("R5: summarizeTranscriptMetrics computes speaker talk-time, low-confidence, overlap, and PII counts", () => {
    const summary = summarizeTranscriptMetrics(SAMPLE_SEGMENTS);
    expect(summary.totalSegments).toBe(3);
    expect(summary.totalDurationMs).toBe(4250 + 6700 + 3800);
    expect(summary.lowConfidenceCount).toBe(1);
    expect(summary.pendingManualCount).toBe(1);
    expect(summary.piiFindingCount).toBe(1);
    expect(summary.speakerDurationMs["Speaker A"]).toBe(4250);
    expect(summary.speakerDurationMs["Speaker B"]).toBe(6700);
    expect(summary.wordCount).toBeGreaterThan(15);
  });
});

describe("Transcription Rounds 9-10: Multi-Carrier PII Invariant & High-Throughput Stress", () => {
  it("R9: transcribe() enforces PII masking fail-closed and drops channel on overlap across carriers", () => {
    const unavailablePolicy: TranscriptionPolicy = {
      isLowConfidence: (c) => c < 0.7,
      mask: () => ({ available: false }),
    };
    const denied = transcribe({
      sessionId: "s1",
      trackId: "t1",
      sourceType: "interview",
      anchor: { startMs: 0, endMs: 1000, messageId: null },
      rawText: "Call me at 555-0199",
      asrConfidence: 0.95,
      diarization: { channelId: "ch-1", overlap: false },
      draft: false,
      sessionDurationMs: 5000,
    }, unavailablePolicy);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe("PII_MASKING_UNAVAILABLE");

    const okPolicy: TranscriptionPolicy = {
      isLowConfidence: (c) => c < 0.7,
      mask: (raw) => ({ available: true, text: raw.replace(/\d{3}-\d{4}/g, "[PHONE]"), findings: [] }),
    };
    const overlapped = transcribe({
      sessionId: "s1",
      trackId: "t1",
      sourceType: "workshop",
      anchor: { startMs: 1000, endMs: 2500, messageId: null },
      rawText: "Call me at 555-0199",
      asrConfidence: 0.92,
      diarization: { channelId: "ch-1", overlap: true },
      draft: false,
      sessionDurationMs: 5000,
    }, okPolicy);
    expect(overlapped.ok).toBe(true);
    if (overlapped.ok) {
      expect(overlapped.segment.speakerChannelId).toBeNull();
      expect(overlapped.segment.status).toBe("pending-manual");
      expect(overlapped.segment.text).toBe("Call me at [PHONE]");
      expect(overlapped.segment.text).not.toContain("555-0199");
    }
  });

  it("R10: 10,000-frame PCM aggregation + 500-segment SRT/VTT/JSONL batch export completes well under budget", () => {
    const t0 = performance.now();
    const agg = new Pcm16FrameAggregator();
    let frames = 0;
    const quantum = new Uint8Array(256);
    for (let i = 0; i < 10_000; i++) {
      frames += agg.push(quantum).length;
    }
    const tail = agg.flush();
    if (tail) frames++;
    expect(frames).toBe(1000);

    const manySegments: TranscriptLineSource[] = Array.from({ length: 500 }, (_, i) => ({
      id: `seg-${i}`,
      sessionId: "sess-stress",
      trackId: "t1",
      sourceType: "interview",
      anchor: { startMs: i * 2000, endMs: (i + 1) * 2000, messageId: null },
      speakerChannelId: i % 2 === 0 ? "Host" : "Guest",
      status: "final",
      lowConfidence: false,
      text: `Verified transcript turn number ${i + 1} with realistic meeting content.`,
      piiFindings: [],
    }));
    const srt = renderTranscriptSrt(manySegments);
    const vtt = renderTranscriptVtt(manySegments);
    const jsonl = renderTranscriptJsonl(manySegments);
    expect(srt.length).toBeGreaterThan(20_000);
    expect(vtt.length).toBeGreaterThan(20_000);
    expect(jsonl.byteLength).toBeGreaterThan(40_000);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
