export interface TranscriptStats {
  readonly wordCount: number;
  readonly characterCount: number;
  readonly paragraphCount: number;
  readonly readingMinutes: number;
}

export interface TranscriptHighlightPart {
  readonly text: string;
  readonly match: boolean;
  readonly active?: boolean;
}

export interface TranscriptSearchResult {
  readonly matchCount: number;
  readonly parts: readonly TranscriptHighlightPart[];
}

export function computeTranscriptStats(content: string): TranscriptStats {
  const trimmed = content.trim();
  if (!trimmed) {
    return { wordCount: 0, characterCount: 0, paragraphCount: 0, readingMinutes: 0 };
  }
  // Keep the existing one-word-per-Han-character convention. Count other
  // scripts as runs, including combining marks and internal apostrophes.
  const han = /\p{Script=Han}/gu;
  const otherWords = trimmed.replace(han, " ").match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[-'’][\p{L}\p{N}\p{M}]+)*/gu);
  const wordCount = (trimmed.match(han)?.length ?? 0) + (otherWords?.length ?? 0);
  let characterCount = 0;
  for (let i = 0; i < trimmed.length; characterCount++) i += trimmed.codePointAt(i)! > 0xffff ? 2 : 1;
  const paragraphs = trimmed.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return {
    wordCount,
    characterCount,
    paragraphCount: paragraphs.length,
    readingMinutes: Math.max(1, Math.ceil(wordCount / 240)),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Keep offsets separate so moving to the next match never re-scans the transcript. */
export function transcriptMatchOffsets(content: string, query: string): number[] {
  const needle = query.trim();
  if (!needle || !content) return [];
  const regex = new RegExp(escapeRegExp(needle), "giu");
  const offsets: number[] = [];
  let hit: RegExpExecArray | null;
  while ((hit = regex.exec(content))) offsets.push(hit.index);
  return offsets;
}

/** Keep the entire text selectable, with a bounded window of highlights around the active hit. */
export function searchTranscriptMatches(
  content: string,
  query: string,
  active = 0,
  offsets = transcriptMatchOffsets(content, query),
): TranscriptSearchResult {
  const width = query.trim().length;
  const parts: TranscriptHighlightPart[] = [];
  const first = Math.max(0, Math.min(active - 50, offsets.length - 101));
  let cursor = 0;
  for (let index = first; index < Math.min(first + 101, offsets.length); index++) {
    const offset = offsets[index]!;
    if (cursor < offset) parts.push({ text: content.slice(cursor, offset), match: false });
    cursor = offset + width;
    parts.push({ text: content.slice(offset, cursor), match: true, active: index === active });
  }
  if (cursor < content.length) parts.push({ text: content.slice(cursor), match: false });
  return { matchCount: offsets.length, parts };
}

export function formatPersonalTranscriptMarkdown(name: string, content: string, updatedAt?: string): string {
  const lines = [`# ${name.trim() || "Transcript"}`];
  if (updatedAt) lines.push("", `_Updated: ${updatedAt}_`);
  lines.push("", content.endsWith("\n") ? content : content + "\n");
  return lines.join("\n");
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function formatSrtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},000`;
}

/** Generate estimated SRT cues from plain personal transcript paragraphs (4s per cue baseline). */
export function formatPersonalTranscriptSrt(content: string): string {
  const blocks = content
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (blocks.length === 0) return "";
  let cursorSec = 0;
  return `${blocks.map((block, idx) => {
    const estSec = Math.max(4, Math.min(30, Math.ceil(computeTranscriptStats(block).wordCount / 3)));
    const start = formatSrtTime(cursorSec);
    cursorSec += estSec;
    const end = formatSrtTime(cursorSec);
    return `${idx + 1}\n${start} --> ${end}\n${block}`;
  }).join("\n\n")}\n`;
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  try {
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  } finally {
    anchor.remove();
  }
}
