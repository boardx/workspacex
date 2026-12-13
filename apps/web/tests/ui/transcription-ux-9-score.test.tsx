/**
 * Realtime Transcription 20-Round Benchmark Test Suite (Rounds 6-8, 11-18:
 * Reconnect Backoff, Backpressure Tracker, Elapsed Clock, Transcript Stats,
 * In-Transcript Search & Highlight, Multi-Format Export, Jump-to-Latest, and Shortcuts).
 *
 * Written test-first before implementing Rounds 6-8 and 11-18.
 */
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import {
  computeReconnectBackoffMs,
  createAudioBackpressureTracker,
  formatRecordingElapsed,
} from "@/lib/realtime-asr-flow";
import {
  computeTranscriptStats,
  formatPersonalTranscriptMarkdown,
  formatPersonalTranscriptSrt,
  searchTranscriptMatches,
} from "@/lib/transcript-workspace-tools";
import { RealtimeTranscriptionWorkspace } from "@/components/rec/realtime-transcription-workspace";

function wrap(ui: React.ReactElement) {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

const SAMPLE_SESSION = {
  sessionId: "sess-rec-9",
  name: "Q3 Product Architecture Sync",
  status: "completed" as const,
  content: "First we reviewed the ASR latency budget.\n\nSecond we verified that frame aggregation keeps latency under 400ms.",
  createdAt: "2026-12-14T00:00:00Z",
  updatedAt: "2026-12-14T00:15:00Z",
};

describe("Transcription Rounds 6-8: Reconnect Backoff, Backpressure Tracker & Clock", () => {
  it("R6: computeReconnectBackoffMs applies bounded exponential backoff with max attempt ceiling", () => {
    expect(computeReconnectBackoffMs(0)).toBe(500);
    expect(computeReconnectBackoffMs(1)).toBe(1000);
    expect(computeReconnectBackoffMs(2)).toBe(2000);
    expect(computeReconnectBackoffMs(5)).toBe(8000); // capped at 8s
    expect(computeReconnectBackoffMs(6)).toBeNull(); // exceeds max attempts
  });

  it("R7: createAudioBackpressureTracker tracks peak queued ms, slow transitions, and 1s terminal gate", () => {
    const tracker = createAudioBackpressureTracker();
    expect(tracker.observe(3200)).toMatchObject({ state: "normal", terminal: false }); // 100ms
    expect(tracker.observe(16_000)).toMatchObject({ state: "slow", terminal: false }); // 500ms
    expect(tracker.observe(32_000)).toMatchObject({ state: "slow", terminal: true }); // 1000ms
    expect(tracker.observe(3200)).toMatchObject({ state: "normal", terminal: false });
    expect(tracker.summary().peakQueuedMs).toBe(1000);
    expect(tracker.summary().slowTransitions).toBe(1);
  });

  it("R8: formatRecordingElapsed formats MM:SS and HH:MM:SS cleanly", () => {
    expect(formatRecordingElapsed(0)).toBe("00:00");
    expect(formatRecordingElapsed(65_000)).toBe("01:05");
    expect(formatRecordingElapsed(3_661_000)).toBe("01:01:01");
  });
});

describe("Transcription Rounds 11-13: Stats, Regex-Safe Search & Multi-Format Export", () => {
  it("R11: computeTranscriptStats counts CJK + Latin words, characters, paragraphs, and reading time", () => {
    const stats = computeTranscriptStats("Hello world.\n\n你好世界，今天讨论语音转录性能。");
    expect(stats.paragraphCount).toBe(2);
    expect(stats.wordCount).toBeGreaterThanOrEqual(15);
    expect(stats.readingMinutes).toBeGreaterThanOrEqual(1);
  });

  it("R12: searchTranscriptMatches escapes regex metacharacters and returns accurate match count & highlight parts", () => {
    const res = searchTranscriptMatches("Latency (400ms) vs latency (200ms).", "latency (400ms)");
    expect(res.matchCount).toBe(1);
    expect(res.parts.some((p) => p.match && p.text === "Latency (400ms)")).toBe(true);
  });

  it("R13: formatPersonalTranscriptMarkdown & formatPersonalTranscriptSrt produce clean downloadable files", () => {
    const md = formatPersonalTranscriptMarkdown(SAMPLE_SESSION.name, SAMPLE_SESSION.content);
    expect(md).toContain("# Q3 Product Architecture Sync");
    expect(md).toContain("frame aggregation");

    const srt = formatPersonalTranscriptSrt(SAMPLE_SESSION.content);
    expect(srt).toContain("1\n00:00:00,000 -->");
    expect(srt).toContain("2\n");
  });
});

describe("Transcription Rounds 14-18: Live Clock, Stats Bar, Search, Export & Shortcuts", () => {
  it("R14-R16: renders stats bar, in-transcript search with match counter, and MD/TXT export buttons", () => {
    wrap(
      <RealtimeTranscriptionWorkspace
        session={SAMPLE_SESSION as never}
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onSaveContent={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByTestId("rec-live-stats")).toBeTruthy();
    expect(screen.getByTestId("rec-live-export-md")).toBeTruthy();
    expect(screen.getByTestId("rec-live-export-txt")).toBeTruthy();

    const searchInput = screen.getByTestId("rec-live-search");
    fireEvent.change(searchInput, { target: { value: "latency" } });
    expect(screen.getByTestId("rec-live-search-count").textContent).toContain("2");
  });

  it("R14: displays live elapsed recording clock when streamState is recording", () => {
    wrap(
      <RealtimeTranscriptionWorkspace
        session={{ ...SAMPLE_SESSION, status: "recording" } as never}
        streamState="recording"
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );
    expect(screen.getByTestId("rec-live-elapsed")).toBeTruthy();
  });

  it("R18: supports Cmd/Ctrl+S to save while editing transcript content", async () => {
    const onSaveContent = vi.fn(async () => undefined);
    wrap(
      <RealtimeTranscriptionWorkspace
        session={SAMPLE_SESSION as never}
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onSaveContent={onSaveContent}
      />,
    );

    fireEvent.click(screen.getByTestId("rec-live-edit"));
    const editor = screen.getByTestId("rec-live-editor");
    fireEvent.change(editor, { target: { value: "Updated transcript content." } });
    fireEvent.keyDown(editor, { key: "s", ctrlKey: true });

    await waitFor(() => expect(onSaveContent).toHaveBeenCalledWith("Updated transcript content."));
  });
});
