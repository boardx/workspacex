/**
 * issue #465 — what `transcript.jsonl` actually CONTAINS, and which artifact kind each
 * planned file is registered as.
 *
 * `file-first.ts` (F73) decides WHICH files a session owes and `materialize-file-first.ts`
 * writes them, but between the two there was nothing that turned stored segments into
 * bytes: `materializeSessionFiles` takes `parts` and the caller was expected to already
 * hold them. For audio that is right (the bytes come from the client). For the transcript
 * it is not — the transcript is derived from rows this system owns, so the derivation is a
 * rule, and a rule belongs here rather than inside a repository or a controller.
 *
 * ## Why one JSON object per line, and why these fields
 *
 * The file name is the decision: `file-first.ts` named it `transcript.jsonl` and typed it
 * `application/jsonl`, so the format is not open. The FIELDS are read off the contract's
 * own `Segment` shape rather than chosen here — a transcript that carried fields the API
 * does not return, or omitted ones it does, would be a second description of a segment.
 * `resolvedSpeaker` is the one contract field deliberately absent: I-10 says it is derived
 * from `SpeakerAssignment` at read time and is not stored on the segment, so writing it
 * into a frozen file would freeze an answer that is supposed to still be changeable.
 *
 * ## Why the text is the masked text
 *
 * There is no other text. I-21 is that the raw string never survives `transcribe()`, so
 * "the transcript file holds the original" is not an option that exists — and the file
 * being masked is what lets it be registered as an ordinary artifact readable through the
 * ordinary file browser.
 */
import type { RecordingFilePlanEntry } from "./file-first";
import type { PiiFinding, SegmentAnchor, SegmentStatus, SourceType } from "./transcription-core";

/** The recording contract's four `RecordingArtifactKind` members, keyed by planned file. */
export const RECORDING_FILE_ARTIFACT_KIND = {
  "audio.webm": "audio",
  "transcript.jsonl": "transcript",
  "notes.md": "notes",
} as const satisfies Record<RecordingFilePlanEntry["fileName"], string>;

export type RecordingFileArtifactKind =
  (typeof RECORDING_FILE_ARTIFACT_KIND)[keyof typeof RECORDING_FILE_ARTIFACT_KIND];

/** One stored segment, as the transcript needs to see it. */
export interface TranscriptLineSource {
  readonly id: string;
  readonly sessionId: string;
  readonly trackId: string;
  readonly sourceType: SourceType;
  readonly anchor: SegmentAnchor;
  readonly speakerChannelId: string | null;
  readonly status: SegmentStatus;
  readonly lowConfidence: boolean;
  readonly text: string;
  readonly piiFindings: readonly PiiFinding[];
}

/**
 * Render a session's segments as JSONL bytes, in the order given.
 *
 * ⚠ Ordering is the CALLER's, not this function's. Sorting here would put the transcript's
 * order in two places (this function and the `ordinal` column) and they would eventually
 * disagree; the repository reads by `ordinal` and hands the result straight through.
 *
 * ⚠ Zero segments produces ZERO BYTES, and `materializeSessionFiles` refuses a zero-byte
 * required file. That refusal is deliberate there ("an empty file wearing a file's name")
 * and `file-first.ts` is equally deliberate that a silent session still owes an *empty*
 * `transcript.jsonl`. The two rules contradict each other for exactly one case — a session
 * that ended having recorded nothing — and this function does not resolve it by inventing a
 * placeholder line: a fabricated record in an evidence file is worse than a loud refusal.
 * Reported on issue #465 rather than papered over.
 */
export function renderTranscriptJsonl(segments: readonly TranscriptLineSource[]): Uint8Array {
  const lines = segments.map((s) =>
    JSON.stringify({
      id: s.id,
      sessionId: s.sessionId,
      trackId: s.trackId,
      sourceType: s.sourceType,
      anchor: s.anchor,
      speakerChannelId: s.speakerChannelId,
      status: s.status,
      lowConfidence: s.lowConfidence,
      text: s.text,
      piiFindings: s.piiFindings,
    }),
  );
  return new TextEncoder().encode(lines.map((l) => `${l}\n`).join(""));
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function pad3(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(3, "0");
}

function formatSubtitleTimestamp(ms: number, msSeparator: "," | "."): string {
  const safe = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}${msSeparator}${pad3(millis)}`;
}

function formatCompactTimestamp(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  return hours > 0 ? `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}` : `${pad2(minutes)}:${pad2(seconds)}`;
}

function formatCueText(segment: TranscriptLineSource): string {
  return segment.speakerChannelId ? `[${segment.speakerChannelId}] ${segment.text}` : segment.text;
}

/** Render masked transcript segments as standard SubRip (.srt) subtitles. */
export function renderTranscriptSrt(segments: readonly TranscriptLineSource[]): string {
  const cues: string[] = [];
  let cueIndex = 0;
  for (const s of segments) {
    if (s.anchor.startMs === null || s.anchor.endMs === null) continue;
    cueIndex++;
    cues.push(
      `${cueIndex}\n${formatSubtitleTimestamp(s.anchor.startMs, ",")} --> ${formatSubtitleTimestamp(s.anchor.endMs, ",")}\n${formatCueText(s)}`,
    );
  }
  return cues.length ? `${cues.join("\n\n")}\n` : "";
}

/** Render masked transcript segments as standard WebVTT (.vtt) subtitles. */
export function renderTranscriptVtt(segments: readonly TranscriptLineSource[]): string {
  const cues: string[] = [];
  for (const s of segments) {
    if (s.anchor.startMs === null || s.anchor.endMs === null) continue;
    cues.push(
      `${formatSubtitleTimestamp(s.anchor.startMs, ".")} --> ${formatSubtitleTimestamp(s.anchor.endMs, ".")}\n${formatCueText(s)}`,
    );
  }
  return cues.length ? `WEBVTT\n\n${cues.join("\n\n")}\n` : "WEBVTT\n";
}

/** Render masked transcript segments as clean, timestamped Markdown. */
export function renderTranscriptMarkdown(title: string, segments: readonly TranscriptLineSource[]): string {
  const lines: string[] = [`# ${title}`, ""];
  for (const s of segments) {
    const tc = s.anchor.startMs !== null ? `[${formatCompactTimestamp(s.anchor.startMs)}] ` : "";
    const speaker = s.speakerChannelId ? `**${s.speakerChannelId}**: ` : "";
    lines.push(`- ${tc}${speaker}${s.text}`);
  }
  return `${lines.join("\n")}\n`;
}

export interface TranscriptMetricsSummary {
  readonly totalSegments: number;
  readonly totalDurationMs: number;
  readonly lowConfidenceCount: number;
  readonly pendingManualCount: number;
  readonly piiFindingCount: number;
  readonly wordCount: number;
  readonly speakerDurationMs: Readonly<Record<string, number>>;
}

function countWords(text: string): number {
  const cjk = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g)?.length ?? 0;
  const latin = text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, " ")
    .match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g)?.length ?? 0;
  return cjk + latin;
}

/** Compute quality, speaker talk-time, and PII audit summary over masked segments. */
export function summarizeTranscriptMetrics(segments: readonly TranscriptLineSource[]): TranscriptMetricsSummary {
  let totalDurationMs = 0;
  let lowConfidenceCount = 0;
  let pendingManualCount = 0;
  let piiFindingCount = 0;
  let wordCount = 0;
  const speakerDurationMs: Record<string, number> = {};

  for (const s of segments) {
    const dur = s.anchor.startMs !== null && s.anchor.endMs !== null
      ? Math.max(0, s.anchor.endMs - s.anchor.startMs)
      : 0;
    totalDurationMs += dur;
    if (s.lowConfidence) lowConfidenceCount++;
    if (s.status === "pending-manual") pendingManualCount++;
    piiFindingCount += s.piiFindings.length;
    wordCount += countWords(s.text);
    if (s.speakerChannelId) {
      speakerDurationMs[s.speakerChannelId] = (speakerDurationMs[s.speakerChannelId] ?? 0) + dur;
    }
  }

  return {
    totalSegments: segments.length,
    totalDurationMs,
    lowConfidenceCount,
    pendingManualCount,
    piiFindingCount,
    wordCount,
    speakerDurationMs,
  };
}
