export interface TranscriptStats {
  readonly wordCount: number;
  readonly characterCount: number;
  readonly paragraphCount: number;
  readonly readingMinutes: number;
}

export interface TranscriptHighlightPart {
  readonly text: string;
  readonly match: boolean;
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
  const cjk = trimmed.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g)?.length ?? 0;
  const latin = trimmed
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, " ")
    .match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g)?.length ?? 0;
  const wordCount = cjk + latin;
  const paragraphs = trimmed.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return {
    wordCount,
    characterCount: trimmed.length,
    paragraphCount: paragraphs.length,
    readingMinutes: Math.max(1, Math.ceil(wordCount / 240)),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Safe case-insensitive in-transcript search returning match count and highlight slices. */
export function searchTranscriptMatches(content: string, query: string): TranscriptSearchResult {
  const needle = query.trim();
  if (!needle || !content) {
    return { matchCount: 0, parts: content ? [{ text: content, match: false }] : [] };
  }
  const regex = new RegExp(`(${escapeRegExp(needle)})`, "gi");
  const rawParts = content.split(regex);
  let matchCount = 0;
  const parts: TranscriptHighlightPart[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const text = rawParts[i]!;
    if (!text) continue;
    const isMatch = i % 2 === 1;
    if (isMatch) matchCount++;
    parts.push({ text, match: isMatch });
  }
  return { matchCount, parts };
}

export function formatPersonalTranscriptMarkdown(name: string, content: string, updatedAt?: string): string {
  const lines = [`# ${name.trim() || "Transcript"}`];
  if (updatedAt) lines.push("", `_Updated: ${updatedAt}_`);
  lines.push("", content.trim(), "");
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
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
