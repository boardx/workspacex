import { personalRealtimeTranscription as C } from "@repo/contracts";
import type { z } from "zod";

export const SUMMARY_TEMPLATE_IDS = C.TranscriptSummaryTemplateId.options;

export type TranscriptSummaryTemplateId = z.infer<typeof C.TranscriptSummaryTemplateId>;

export interface TranscriptSegment {
  id: string;
  speaker: string;
  text: string;
  timestampMs: number;
  charCount: number;
}

export interface CitedSummaryItem {
  text: string;
  segmentId: string;
  timestampMs: number;
  owner?: string;
}

export interface TranscriptSummaryResult {
  templateId: TranscriptSummaryTemplateId;
  hasContent: boolean;
  totalDurationMs: number;
  bullets: CitedSummaryItem[];
  decisions: CitedSummaryItem[];
  actionItems: CitedSummaryItem[];
  risks: CitedSummaryItem[];
  speakers: Array<{ speaker: string; turns: number; sharePct: number }>;
  markdown: string;
}

function parseTimestampToMs(raw: string): number {
  const parts = raw.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return ((parts[0]! * 3600) + (parts[1]! * 60) + parts[2]!) * 1000;
  }
  if (parts.length === 2) {
    return ((parts[0]! * 60) + parts[1]!) * 1000;
  }
  return 0;
}

/** Formats milliseconds into [MM:SS] or [HH:MM:SS] clickable timestamp label. */
export function formatTimestampLabel(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `[${pad(hrs)}:${pad(mins)}:${pad(secs)}]` : `[${pad(mins)}:${pad(secs)}]`;
}

const TS_PREFIX_RE = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/;
const NON_SPEAKER_LABEL_RE =
  /^(?:https?|decision|decided|agreed|action|action item|todo|next step|risk|blocker|concern|pain point|issue|dependency|assumption|question|结论|决策|决议|待办|行动项|风险|风险提示|阻塞|当前阻塞问题|外部依赖|前提假设|痛点|问题)(?:\s*[（(][^）)]*[）)])?$/i;
const SPEAKER_RE = /^([A-Za-z0-9\u4e00-\u9fa5][A-Za-z0-9\u4e00-\u9fa5 .·_'()（）/-]{0,36}?)[:：]\s*(.+)$/;

/** Parses raw transcript text into timestamped, speaker-attributed segments while preserving punctuation. */
export function parseTranscriptSegments(rawText: string): TranscriptSegment[] {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const segments: TranscriptSegment[] = [];

  for (const line of lines) {
    let timestampMs = 0;
    let body = line;
    const tsMatch = TS_PREFIX_RE.exec(line);
    if (tsMatch) {
      timestampMs = parseTimestampToMs(tsMatch[1]!);
      body = tsMatch[2]!.trim();
    }

    let speaker = "Speaker";
    let text = body;
    const spMatch = SPEAKER_RE.exec(body);
    if (
      spMatch &&
      !NON_SPEAKER_LABEL_RE.test(spMatch[1]!.trim()) &&
      !/[。！？!?;；,，]/.test(spMatch[1]!)
    ) {
      speaker = spMatch[1]!.trim();
      text = spMatch[2]!.trim();
    }

    if (text.length === 0) continue;
    segments.push({
      id: `seg-${segments.length + 1}`,
      speaker,
      text,
      timestampMs,
      charCount: text.length,
    });
  }

  return segments;
}

const ACTION_RE = /^(?:action|action item|todo|next step|待办|行动项)(?:\s*[（(][^）)]*[）)])?\s*[:：]/i;
const DECISION_RE = /^(?:decision|decided|agreed|结论|决策|决议)(?:\s*[（(][^）)]*[）)])?\s*[:：]/i;
const RISK_RE =
  /^(?:risk|blocker|concern|pain point|issue|dependency|assumption|风险|风险提示|阻塞|当前阻塞问题|外部依赖|前提假设|痛点)(?:\s*[（(][^）)]*[）)])?\s*[:：]/i;
const SPOKEN_DECISION_RE =
  /(?:我们决定|最终决定|拍板|一致拍板|正式裁定|正式冻结|达成一致|确认采用|结论是|定下来|批准停止|确定.{0,16}升级为|we decided to|agreed to|final decision is|consensus is|we will enforce)/i;
const SPOKEN_ACTION_RE =
  /(?:接下来由|会后由|负责跟进|我负责在|负责在|将在.{1,14}前|请.{1,16}在.{1,14}前|下周[一二三四五六日天]?前(?:完成|输出|补齐)?|周五前(?:完成|锁定|敲定)?|尽快输出|will follow up|will handle|take ownership of|action item is)/i;
const SPOKEN_RISK_RE =
  /(?:主要风险是|最大的痛点|痛点非常集中|目前的卡点|担心的是|隐患在于|瓶颈是|冲突在于|存在合规风险|低于.{1,14}标准|校验失败|红队测试显示|审计发现|main blocker is|biggest pain point|major risk is|concerned that|connection pool exhaustion)/i;
const OWNER_RE = /@([^\s,，。:：]+)/;

/** Generates an evidence-anchored structured summary for any of the 6 supported templates. */
export function summarizeTranscript(
  segments: readonly TranscriptSegment[],
  templateId: TranscriptSummaryTemplateId,
): TranscriptSummaryResult {
  const validTemplate: TranscriptSummaryTemplateId = (SUMMARY_TEMPLATE_IDS as readonly string[]).includes(templateId)
    ? templateId
    : "executive_brief";

  if (segments.length === 0) {
    return {
      templateId: validTemplate,
      hasContent: false,
      totalDurationMs: 0,
      bullets: [],
      decisions: [],
      actionItems: [],
      risks: [],
      speakers: [],
      markdown: "> No finalized transcript content available yet.\n",
    };
  }

  const bullets: CitedSummaryItem[] = [];
  const decisions: CitedSummaryItem[] = [];
  const actionItems: CitedSummaryItem[] = [];
  const risks: CitedSummaryItem[] = [];
  const speakerTurns = new Map<string, number>();

  for (const seg of segments) {
    speakerTurns.set(seg.speaker, (speakerTurns.get(seg.speaker) ?? 0) + 1);
    const ownerMatch = OWNER_RE.exec(seg.text);
    const owner = ownerMatch ? ownerMatch[1] : seg.speaker;
    const item: CitedSummaryItem = {
      text: seg.text,
      segmentId: seg.id,
      timestampMs: seg.timestampMs,
      owner,
    };

    bullets.push(item);
    const explicitDecision = DECISION_RE.test(seg.text);
    const explicitAction = ACTION_RE.test(seg.text);
    const explicitRisk = RISK_RE.test(seg.text);
    if (explicitDecision) {
      decisions.push(item);
    } else if (explicitAction) {
      actionItems.push(item);
    } else if (explicitRisk) {
      risks.push(item);
    } else {
      if (SPOKEN_DECISION_RE.test(seg.text)) decisions.push(item);
      else if (SPOKEN_ACTION_RE.test(seg.text)) actionItems.push(item);
      if (SPOKEN_RISK_RE.test(seg.text)) risks.push(item);
    }
  }

  const totalTurns = segments.length;
  const speakers = Array.from(speakerTurns.entries())
    .map(([speaker, turns]) => ({
      speaker,
      turns,
      sharePct: Math.round((turns / totalTurns) * 100),
    }))
    .sort((a, b) => b.turns - a.turns);

  const totalDurationMs = segments.reduce((max, s) => Math.max(max, s.timestampMs), 0);

  const heading =
    validTemplate === "bilingual_summary"
      ? "# Executive Summary / 核心摘要"
      : `# Transcript Summary (${validTemplate})`;
  const mdLines: string[] = [heading, ""];

  mdLines.push("## Key Points");
  for (const b of bullets.slice(0, 8)) {
    mdLines.push(`- ${formatTimestampLabel(b.timestampMs)} ${b.text}`);
  }

  if (decisions.length > 0) {
    mdLines.push("", "## Decisions");
    for (const d of decisions) {
      mdLines.push(`- ${formatTimestampLabel(d.timestampMs)} ${d.text}`);
    }
  }

  if (actionItems.length > 0) {
    mdLines.push("", "## Action Items");
    for (const a of actionItems) {
      mdLines.push(`- ${formatTimestampLabel(a.timestampMs)} (${a.owner ?? "Unassigned"}) ${a.text}`);
    }
  }

  if (risks.length > 0) {
    mdLines.push("", "## Risks & Pain Points");
    for (const r of risks) {
      mdLines.push(`- ${formatTimestampLabel(r.timestampMs)} ${r.text}`);
    }
  }

  return {
    templateId: validTemplate,
    hasContent: true,
    totalDurationMs,
    bullets,
    decisions,
    actionItems,
    risks,
    speakers,
    markdown: `${mdLines.join("\n")}\n`,
  };
}

/** Verifies every summary bullet cites a real segmentId with matching timestampMs. */
export function verifySummaryCitations(
  bullets: readonly CitedSummaryItem[],
  segments: readonly TranscriptSegment[],
): {
  valid: boolean;
  coveragePct: number;
  uniqueCitedSegmentCount: number;
  violations: Array<{ index: number; reason: "empty_bullet" | "missing_citation" | "unknown_segment_id" | "timestamp_mismatch" }>;
} {
  if (bullets.length === 0) {
    return { valid: true, coveragePct: 100, uniqueCitedSegmentCount: 0, violations: [] };
  }

  const segById = new Map(segments.map((s) => [s.id, s]));
  const violations: Array<{ index: number; reason: "empty_bullet" | "missing_citation" | "unknown_segment_id" | "timestamp_mismatch" }> = [];
  const citedIds = new Set<string>();
  let validCount = 0;

  bullets.forEach((b, idx) => {
    if (b.text.trim().length === 0) {
      violations.push({ index: idx, reason: "empty_bullet" });
      return;
    }
    if (!b.segmentId || b.segmentId.trim().length === 0) {
      violations.push({ index: idx, reason: "missing_citation" });
      return;
    }
    const src = segById.get(b.segmentId);
    if (!src) {
      violations.push({ index: idx, reason: "unknown_segment_id" });
      return;
    }
    if (src.timestampMs !== b.timestampMs) {
      violations.push({ index: idx, reason: "timestamp_mismatch" });
      return;
    }
    citedIds.add(b.segmentId);
    validCount += 1;
  });

  return {
    valid: violations.length === 0,
    coveragePct: Math.round((validCount / bullets.length) * 100),
    uniqueCitedSegmentCount: citedIds.size,
    violations,
  };
}
