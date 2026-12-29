import type { z } from "zod";
import { personalRealtimeTranscription as C } from "@repo/contracts";
import {
  formatTimestampLabel,
  parseTranscriptSegments,
  summarizeTranscript,
  verifySummaryCitations,
  type CitedSummaryItem,
  type TranscriptSegment,
  type TranscriptSummaryResult,
  type TranscriptSummaryTemplateId,
} from "./transcript-summary-engine";
import {
  buildTranscriptSkillInvocationPack,
  exportTranscriptActionsCsv,
  exportTranscriptSynthesisMarkdown,
  generateCanvasTemplateFromTranscript,
  type TranscriptCanvasTemplateId,
} from "./transcript-skill-canvas-bridge";

export type SynthesisMode = "live_pulse" | "full_summary" | "skill_brief";
export type SynthesisLocale = "zh-CN" | "en-US";
export type ScenarioPreset = z.infer<typeof C.TranscriptionScenarioPreset>;
export type ContractSegment = z.infer<typeof C.PersonalTranscriptionSegment>;
export type ContractInsightItem = z.infer<typeof C.CitedTranscriptInsightItem>;
export type ContractTopicChapter = z.infer<typeof C.TranscriptTopicChapter>;
export type ContractSkillDeliverable = z.infer<typeof C.TranscriptSkillDeliverable>;
export type ContractSynthesisOutput = z.infer<typeof C.PersonalTranscriptionSynthesisOutput>;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d{1,3}[-\s]?)?\d{3,4}[-\s]?\d{3,4}[-\s]?\d{3,4}/g;
const QUESTION_RE = /[?？]|(?:是否|怎么定|如何解决|什么时候|谁来负责|待确认|还没定|need to clarify|open question|who owns|by when)/i;
const DEADLINE_RE = /(?:今天|明天|后天|本周|下周|周[一二三四五六日天]|\d{1,2}月\d{1,2}日|\d{4}-\d{2}-\d{2}|月底|季度|friday|monday|tuesday|wednesday|thursday|tomorrow|next week|eod|q[1-4])/i;

export function maskTranscriptPii(text: string): string {
  return text.replace(EMAIL_RE, "[REDACTED_EMAIL]").replace(PHONE_RE, "[REDACTED_PHONE]");
}

/**
 * Normalizes finalized transcript data into ordered, timestamped segments.
 * Prefers explicit finalized ASR segments when available; falls back to line/timestamp parsing,
 * and splits unbroken multi-sentence ASR paragraphs cleanly at sentence boundaries with proportional timestamps.
 */
export function normalizeFinalizedSegments(input: {
  readonly finalizedText: string;
  readonly durationMs?: number;
  readonly liveSegments?: readonly ContractSegment[];
  readonly redactPii?: boolean;
}): { readonly contractSegments: ContractSegment[]; readonly domainSegments: TranscriptSegment[] } {
  const transform = (s: string) => (input.redactPii ? maskTranscriptPii(s) : s);

  if (input.liveSegments && input.liveSegments.length > 0) {
    const sorted = [...input.liveSegments]
      .filter((s) => s.text.trim().length > 0)
      .sort((a, b) => a.startMs - b.startMs || a.ordinal - b.ordinal);
    const contractSegments: ContractSegment[] = sorted.map((seg, idx) => {
      const text = transform(seg.text.trim());
      return {
        segmentId: seg.segmentId || `seg-${idx + 1}`,
        ordinal: idx + 1,
        speaker: seg.speaker?.trim() || "Speaker",
        text,
        startMs: Math.max(0, seg.startMs),
        endMs: Math.max(seg.startMs, seg.endMs),
      };
    });
    const domainSegments: TranscriptSegment[] = contractSegments.map((seg) => ({
      id: seg.segmentId,
      speaker: seg.speaker,
      text: seg.text,
      timestampMs: seg.startMs,
      charCount: seg.text.length,
    }));
    return { contractSegments, domainSegments };
  }

  const trimmed = transform(input.finalizedText.trim());
  if (!trimmed) {
    return { contractSegments: [], domainSegments: [] };
  }

  const parsedLines = parseTranscriptSegments(trimmed);
  const totalDuration = Math.max(0, input.durationMs ?? 0);

  // If the entire transcript is a single unbroken paragraph without timestamps (common in continuous personal ASR),
  // split at sentence punctuation so timeline navigation, chapters, and cited highlights remain granular.
  if (parsedLines.length === 1 && parsedLines[0]!.timestampMs === 0 && parsedLines[0]!.text.length > 72) {
    const single = parsedLines[0]!;
    const sentences = single.text
      .split(/(?<=[。！？.!?;；])\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (sentences.length > 1) {
      const totalChars = sentences.reduce((acc, s) => acc + s.length, 0) || 1;
      const effectiveDuration = totalDuration > 0 ? totalDuration : sentences.length * 12_000;
      let accChars = 0;
      const contractSegments: ContractSegment[] = sentences.map((sentence, idx) => {
        const startMs = Math.round((accChars / totalChars) * effectiveDuration);
        accChars += sentence.length;
        const endMs = Math.max(startMs + 1000, Math.round((accChars / totalChars) * effectiveDuration));
        return {
          segmentId: `seg-${idx + 1}`,
          ordinal: idx + 1,
          speaker: single.speaker || "Speaker",
          text: sentence,
          startMs,
          endMs,
        };
      });
      const domainSegments: TranscriptSegment[] = contractSegments.map((seg) => ({
        id: seg.segmentId,
        speaker: seg.speaker,
        text: seg.text,
        timestampMs: seg.startMs,
        charCount: seg.text.length,
      }));
      return { contractSegments, domainSegments };
    }
  }

  const fallbackStepMs =
    parsedLines.every((s) => s.timestampMs === 0) && parsedLines.length > 1
      ? Math.max(5_000, Math.floor((totalDuration > 0 ? totalDuration : parsedLines.length * 15_000) / parsedLines.length))
      : 0;

  const contractSegments: ContractSegment[] = parsedLines.map((seg, idx) => {
    const startMs = seg.timestampMs > 0 ? seg.timestampMs : idx * fallbackStepMs;
    const nextStart = parsedLines[idx + 1]?.timestampMs;
    const endMs =
      nextStart && nextStart > startMs
        ? nextStart
        : Math.max(startMs + Math.min(15_000, Math.max(2_000, seg.charCount * 120)), startMs);
    return {
      segmentId: seg.id,
      ordinal: idx + 1,
      speaker: seg.speaker,
      text: seg.text,
      startMs,
      endMs,
    };
  });

  const domainSegments: TranscriptSegment[] = contractSegments.map((seg) => ({
    id: seg.segmentId,
    speaker: seg.speaker,
    text: seg.text,
    timestampMs: seg.startMs,
    charCount: seg.text.length,
  }));

  return { contractSegments, domainSegments };
}

const GREETING_CLAUSE_RE = /^(?:各位好|大家好|你好|您好|早上好|下午好|晚上好|嗨|喂|hi|hello|hey|good morning|good afternoon|good evening)(?:\s+everyone|\s+team|\s+all)?$/i;

function summarizeChapterTitle(text: string, index: number, locale: SynthesisLocale): string {
  const cleaned = text
    .replace(/^(?:decision|action|todo|risk|blocker|结论|决策|待办|行动项|风险|痛点)\s*[:：]\s*/i, "")
    .replace(/^[^\s:：]{1,20}[:：]\s*/, "")
    .trim();
  const clauses = cleaned
    .split(/[，。！？,.!?;；]/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  const clause =
    clauses.find((c) => c.length >= 4 && !GREETING_CLAUSE_RE.test(c)) ??
    clauses[0] ??
    "";
  if (clause.length >= 4) {
    return clause.length > 26 ? `${clause.slice(0, 26)}…` : clause;
  }
  return locale === "zh-CN" ? `议题阶段 ${index + 1}` : `Topic Chapter ${index + 1}`;
}

export function buildTopicChapters(
  segments: readonly ContractSegment[],
  locale: SynthesisLocale,
): ContractTopicChapter[] {
  if (segments.length === 0) return [];
  const targetChapterSize = segments.length <= 4 ? 2 : segments.length <= 12 ? 3 : Math.ceil(segments.length / 5);
  const chapters: ContractTopicChapter[] = [];

  for (let i = 0; i < segments.length; i += targetChapterSize) {
    const group = segments.slice(i, i + targetChapterSize);
    if (group.length === 0) continue;
    const first = group[0]!;
    const last = group[group.length - 1]!;
    const combinedSummary = group
      .slice(0, 2)
      .map((g) => g.text)
      .join(" ")
      .slice(0, 140);
    chapters.push({
      chapterId: `chap-${chapters.length + 1}`,
      title: summarizeChapterTitle(first.text, chapters.length, locale),
      summary: combinedSummary,
      startMs: first.startMs,
      endMs: Math.max(first.startMs, last.endMs),
      segmentId: first.segmentId,
      segmentCount: group.length,
    });
  }
  return chapters;
}

/**
 * Generates real-time follow-up prompts & open questions anchored to exact segments:
 * 1. Explicit questions raised in speech.
 * 2. Action items missing clear deadlines.
 * 3. Risks/pain points lacking a corresponding mitigation decision.
 */
export function buildLiveOpenQuestions(
  segments: readonly TranscriptSegment[],
  summary: TranscriptSummaryResult,
  locale: SynthesisLocale,
): ContractInsightItem[] {
  const out: ContractInsightItem[] = [];
  const seenSegments = new Set<string>();

  for (const seg of segments) {
    if (QUESTION_RE.test(seg.text) && out.length < 4) {
      seenSegments.add(seg.id);
      out.push({
        text:
          locale === "zh-CN"
            ? `待确认问题：${seg.text}`
            : `Open question to confirm: ${seg.text}`,
        segmentId: seg.id,
        timestampMs: seg.timestampMs,
        owner: seg.speaker,
        category: "question",
      });
    }
  }

  for (const act of summary.actionItems) {
    if (out.length >= 5) break;
    if (!DEADLINE_RE.test(act.text) && !seenSegments.has(act.segmentId)) {
      seenSegments.add(act.segmentId);
      out.push({
        text:
          locale === "zh-CN"
            ? `建议追问截止时间与交付标准（责任人 ${act.owner ?? "待定"}）：${act.text}`
            : `Clarify deadline & acceptance criteria (${act.owner ?? "Unassigned"}): ${act.text}`,
        segmentId: act.segmentId,
        timestampMs: act.timestampMs,
        owner: act.owner,
        category: "question",
      });
    }
  }

  for (const risk of summary.risks) {
    if (out.length >= 6) break;
    if (!seenSegments.has(risk.segmentId)) {
      seenSegments.add(risk.segmentId);
      out.push({
        text:
          locale === "zh-CN"
            ? `建议确认风险应对预案：${risk.text}`
            : `Confirm mitigation plan for risk: ${risk.text}`,
        segmentId: risk.segmentId,
        timestampMs: risk.timestampMs,
        owner: risk.owner,
        category: "question",
      });
    }
  }

  // Always offer at least one constructive live copilot check when speech has started
  if (out.length === 0 && segments.length > 0) {
    const latest = segments[segments.length - 1]!;
    out.push({
      text:
        locale === "zh-CN"
          ? `建议追问该议题的下一步负责人与量化目标：${latest.text.slice(0, 72)}`
          : `Clarify concrete owner and measurable target for: ${latest.text.slice(0, 80)}`,
      segmentId: latest.id,
      timestampMs: latest.timestampMs,
      owner: latest.speaker,
      category: "question",
    });
  }

  return out;
}

export function buildOneLineDigest(params: {
  readonly title: string;
  readonly segments: readonly ContractSegment[];
  readonly summary: TranscriptSummaryResult;
  readonly openQuestionsCount: number;
  readonly locale: SynthesisLocale;
  readonly isLiveSnapshot: boolean;
}): string {
  if (params.segments.length === 0) {
    return params.locale === "zh-CN"
      ? "暂无已定稿语音内容，开始录音并生成定稿句后将自动提炼关键洞察。"
      : "No finalized transcript segments yet. Start recording to generate live insights.";
  }

  const leadTopic = summarizeChapterTitle(params.segments[0]!.text, 0, params.locale);
  const dCount = params.summary.decisions.length;
  const aCount = params.summary.actionItems.length;
  const rCount = params.summary.risks.length;

  if (params.locale === "zh-CN") {
    const prefix = params.isLiveSnapshot ? "【实时脉搏】" : "【核心结论】";
    return `${prefix}围绕「${leadTopic}」共沉淀 ${params.segments.length} 段原声，提炼出 ${dCount} 项决策、${aCount} 项行动待办与 ${rCount} 项风险痛点${params.openQuestionsCount > 0 ? `（含 ${params.openQuestionsCount} 条建议追问）` : ""}。`;
  }
  const prefix = params.isLiveSnapshot ? "[Live Pulse]" : "[Executive Digest]";
  return `${prefix} Covered "${leadTopic}" across ${params.segments.length} segments with ${dCount} decisions, ${aCount} action items, and ${rCount} risks.`;
}

function toContractItem(
  item: CitedSummaryItem,
  category: ContractInsightItem["category"],
): ContractInsightItem {
  return {
    text: item.text,
    segmentId: item.segmentId,
    timestampMs: item.timestampMs,
    ...(item.owner ? { owner: item.owner } : {}),
    ...(category ? { category } : {}),
  };
}

function buildSkillDeliverable(params: {
  readonly orgId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly skillId: string;
  readonly skillName: string;
  readonly skillInstructions?: string;
  readonly segments: readonly TranscriptSegment[];
  readonly summary: TranscriptSummaryResult;
  readonly openQuestions: readonly ContractInsightItem[];
  readonly redactPii: boolean;
  readonly locale: SynthesisLocale;
}): ContractSkillDeliverable {
  const pack = buildTranscriptSkillInvocationPack({
    orgId: params.orgId,
    sessionId: params.sessionId,
    skillId: params.skillId,
    segments: params.segments,
    summary: params.summary,
    maxChars: 12_000,
    redactPii: params.redactPii,
  });

  const isZh = params.locale === "zh-CN";
  const lowerId = `${params.skillId} ${params.skillName} ${params.skillInstructions ?? ""}`.toLowerCase();
  const lines: string[] = [
    `# ${params.skillName} · ${params.title}`,
    "",
    isZh
      ? `> 来源会话：\`${params.sessionId}\` · 引用定稿原声：${params.segments.length} 段 · 脱敏保护：${params.redactPii ? "已开启" : "内部原文"}`
      : `> Source Session: \`${params.sessionId}\` · Cited Segments: ${params.segments.length} · PII Redaction: ${params.redactPii ? "Enabled" : "Off"}`,
    "",
  ];

  if (lowerId.includes("prd") || lowerId.includes("需求") || lowerId.includes("产品")) {
    lines.push(isZh ? "## 1. 需求背景与核心痛点" : "## 1. Problem & User Pain Points");
    const pains = params.summary.risks.length > 0 ? params.summary.risks : params.summary.bullets.slice(0, 3);
    for (const p of pains) lines.push(`- ${formatTimestampLabel(p.timestampMs)} ${p.text}`);
    lines.push("", isZh ? "## 2. 已确认方案与产品决策" : "## 2. Agreed Product Decisions");
    const decs = params.summary.decisions.length > 0 ? params.summary.decisions : params.summary.bullets.slice(0, 4);
    for (const d of decs) lines.push(`- ${formatTimestampLabel(d.timestampMs)} ${d.text}`);
    lines.push("", isZh ? "## 3. 交付里程碑与行动分工" : "## 3. Delivery Action Plan");
    const acts = params.summary.actionItems;
    if (acts.length > 0) {
      for (const a of acts) lines.push(`- [ ] ${formatTimestampLabel(a.timestampMs)} **@${a.owner ?? "Owner"}**: ${a.text}`);
    } else {
      lines.push(isZh ? "- 待进一步拆解具体研发排期与负责人。" : "- Assign engineering owners and milestone dates.");
    }
  } else if (lowerId.includes("interview") || lowerId.includes("访谈") || lowerId.includes("jtbd") || lowerId.includes("调研")) {
    lines.push(isZh ? "## 1. 受访者核心任务与原声要点（JTBD）" : "## 1. Core Jobs-to-be-Done & Verbatim Evidence");
    for (const b of params.summary.bullets.slice(0, 6)) {
      lines.push(`- ${formatTimestampLabel(b.timestampMs)} **${b.owner ?? "Speaker"}**: “${b.text}”`);
    }
    lines.push("", isZh ? "## 2. 关键摩擦与痛点聚类" : "## 2. Friction & Pain Point Clusters");
    const pains = params.summary.risks.length > 0 ? params.summary.risks : params.summary.bullets.slice(-2);
    for (const r of pains) lines.push(`- ${formatTimestampLabel(r.timestampMs)} ${r.text}`);
    lines.push("", isZh ? "## 3. 下一轮深访建议追问" : "## 3. Recommended Follow-up Questions");
    for (const q of params.openQuestions) lines.push(`- ${formatTimestampLabel(q.timestampMs)} ${q.text}`);
  } else if (lowerId.includes("mail") || lowerId.includes("email") || lowerId.includes("邮件") || lowerId.includes("跟进")) {
    lines.push(isZh ? "## 会后跟进邮件草稿" : "## Post-Meeting Follow-up Email Draft", "");
    lines.push(isZh ? `**主题**：【会议纪要与下一步行动】${params.title}` : `**Subject**: [Recap & Next Steps] ${params.title}`, "");
    lines.push(isZh ? "各位好，感谢参与本次沟通，核心共识与后续跟进事项整理如下：" : "Hi team, thanks for joining today. Here are our key takeaways and next steps:", "");
    for (const d of (params.summary.decisions.length > 0 ? params.summary.decisions : params.summary.bullets.slice(0, 4))) {
      lines.push(`- **${isZh ? "共识" : "Key Point"}** ${formatTimestampLabel(d.timestampMs)}: ${d.text}`);
    }
    if (params.summary.actionItems.length > 0) {
      lines.push("", isZh ? "**后续行动项**：" : "**Action Items**:");
      for (const a of params.summary.actionItems) {
        lines.push(`- @${a.owner ?? "Owner"} ${formatTimestampLabel(a.timestampMs)}: ${a.text}`);
      }
    }
  } else {
    lines.push(isZh ? "## 1. 核心提炼结论" : "## 1. Key Synthesized Takeaways");
    for (const b of params.summary.bullets.slice(0, 6)) {
      lines.push(`- ${formatTimestampLabel(b.timestampMs)} ${b.text}`);
    }
    if (params.summary.decisions.length > 0) {
      lines.push("", isZh ? "## 2. 关键决策" : "## 2. Key Decisions");
      for (const d of params.summary.decisions) lines.push(`- ${formatTimestampLabel(d.timestampMs)} ${d.text}`);
    }
    if (params.summary.actionItems.length > 0) {
      lines.push("", isZh ? "## 3. 可执行待办清单" : "## 3. Action Checklist");
      for (const a of params.summary.actionItems) {
        lines.push(`- [ ] ${formatTimestampLabel(a.timestampMs)} (@${a.owner ?? "Owner"}) ${a.text}`);
      }
    }
    if (params.openQuestions.length > 0) {
      lines.push("", isZh ? "## 4. 风险与待澄清问题" : "## 4. Risks & Open Questions");
      for (const q of params.openQuestions) lines.push(`- ${formatTimestampLabel(q.timestampMs)} ${q.text}`);
    }
  }

  const highlights: ContractInsightItem[] = [
    ...params.summary.decisions.slice(0, 2).map((d) => toContractItem(d, "decision")),
    ...params.summary.actionItems.slice(0, 2).map((a) => toContractItem(a, "action")),
    ...params.summary.risks.slice(0, 2).map((r) => toContractItem(r, "risk")),
  ];
  const fallbackHighlights =
    highlights.length > 0
      ? highlights
      : params.summary.bullets.slice(0, 3).map((b) => toContractItem(b, "bullet"));

  return {
    skillId: params.skillId,
    skillName: params.skillName,
    title: `${params.skillName} · ${params.title}`,
    markdown: `${lines.join("\n")}\n`,
    highlights: fallbackHighlights,
    invocationHash: pack.invocationHash,
    redactedPii: params.redactPii,
  };
}

/**
 * Enriches canvas layout so affinity_diagram, action_board, and swot remain informative
 * even when natural conversation has few explicit decisions/actions/risks, while preserving
 * non-overlapping coordinates and exact sourceSegmentId + timestampMs provenance.
 */
function buildEnrichedCanvas(params: {
  readonly canvasTemplateId: TranscriptCanvasTemplateId;
  readonly title: string;
  readonly summary: TranscriptSummaryResult;
  readonly openQuestions: readonly ContractInsightItem[];
  readonly segments: readonly ContractSegment[];
}) {
  const segTsMap = new Map(params.segments.map((s) => [s.segmentId, s.startMs]));
  const enrichedSummary: TranscriptSummaryResult = {
    ...params.summary,
    decisions:
      params.summary.decisions.length > 0
        ? params.summary.decisions
        : params.summary.bullets.slice(0, 2),
    actionItems:
      params.summary.actionItems.length > 0
        ? params.summary.actionItems
        : params.openQuestions.slice(0, 2).map((q) => ({
            text: q.text,
            segmentId: q.segmentId,
            timestampMs: q.timestampMs,
            owner: q.owner,
          })),
    risks:
      params.summary.risks.length > 0
        ? params.summary.risks
        : params.summary.bullets.slice(2, 4),
  };

  const base = generateCanvasTemplateFromTranscript(
    params.canvasTemplateId,
    params.title,
    enrichedSummary,
  );

  return {
    ...base,
    nodes: base.nodes.map((n) => ({
      ...n,
      ...(n.sourceSegmentId && segTsMap.has(n.sourceSegmentId)
        ? { timestampMs: segTsMap.get(n.sourceSegmentId) }
        : {}),
    })),
  };
}

export function synthesizeDeterministicTranscriptIntelligence(params: {
  readonly orgId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly finalizedText: string;
  readonly durationMs?: number;
  readonly liveSegments?: readonly ContractSegment[];
  readonly isLiveSnapshot: boolean;
  readonly mode: SynthesisMode;
  readonly templateId: TranscriptSummaryTemplateId;
  readonly canvasTemplateId: TranscriptCanvasTemplateId;
  readonly skillId?: string;
  readonly skillName?: string;
  readonly skillInstructions?: string;
  readonly redactPii: boolean;
  readonly locale: SynthesisLocale;
  readonly cacheKey: string;
}): ContractSynthesisOutput {
  const { contractSegments, domainSegments } = normalizeFinalizedSegments({
    finalizedText: params.finalizedText,
    durationMs: params.durationMs,
    liveSegments: params.liveSegments,
    redactPii: params.redactPii,
  });

  const baseSummary = summarizeTranscript(domainSegments, params.templateId);
  const chapters = buildTopicChapters(contractSegments, params.locale);
  const openQuestions = buildLiveOpenQuestions(domainSegments, baseSummary, params.locale);
  const totalDurationMs = Math.max(
    params.durationMs ?? 0,
    baseSummary.totalDurationMs,
    contractSegments.length > 0 ? contractSegments[contractSegments.length - 1]!.endMs : 0,
  );

  const oneLineDigest = buildOneLineDigest({
    title: params.title,
    segments: contractSegments,
    summary: baseSummary,
    openQuestionsCount: openQuestions.length,
    locale: params.locale,
    isLiveSnapshot: params.isLiveSnapshot,
  });

  const canvas = buildEnrichedCanvas({
    canvasTemplateId: params.canvasTemplateId,
    title: params.title,
    summary: baseSummary,
    openQuestions,
    segments: contractSegments,
  });

  const skillDeliverable =
    params.mode === "skill_brief" || params.skillId
      ? buildSkillDeliverable({
          orgId: params.orgId,
          sessionId: params.sessionId,
          title: params.title,
          skillId: params.skillId ?? "transcript-executive-brief",
          skillName: params.skillName ?? (params.locale === "zh-CN" ? "智能纪要提炼" : "Transcript Skill Brief"),
          skillInstructions: params.skillInstructions,
          segments: domainSegments,
          summary: baseSummary,
          openQuestions,
          redactPii: params.redactPii,
          locale: params.locale,
        })
      : null;

  const bullets = baseSummary.bullets.map((b) => toContractItem(b, "bullet"));
  const decisions = baseSummary.decisions.map((d) => toContractItem(d, "decision"));
  const actionItems = baseSummary.actionItems.map((a) => toContractItem(a, "action"));
  const risks = baseSummary.risks.map((r) => toContractItem(r, "risk"));

  const allCited: CitedSummaryItem[] = [
    ...baseSummary.bullets,
    ...baseSummary.decisions,
    ...baseSummary.actionItems,
    ...baseSummary.risks,
    ...openQuestions,
  ];
  const citationCheck = verifySummaryCitations(allCited, domainSegments);

  const markdown = exportTranscriptSynthesisMarkdown({
    title: params.title,
    sessionId: params.sessionId,
    summary: { ...baseSummary, totalDurationMs },
    canvas,
    redactPii: params.redactPii,
  });
  const actionsCsv = exportTranscriptActionsCsv(baseSummary, { redactPii: params.redactPii });

  return {
    sessionId: params.sessionId,
    mode: params.mode,
    engine: "deterministic",
    cacheKey: params.cacheKey,
    isLiveSnapshot: params.isLiveSnapshot,
    hasContent: baseSummary.hasContent,
    templateId: baseSummary.templateId,
    totalDurationMs,
    oneLineDigest,
    segments: contractSegments,
    chapters,
    bullets,
    decisions,
    actionItems,
    risks,
    openQuestions,
    speakers: baseSummary.speakers,
    canvas,
    skillDeliverable,
    markdown,
    actionsCsv,
    citationCoveragePct: citationCheck.coveragePct,
  };
}
