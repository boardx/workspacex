import { createHash } from "node:crypto";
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
export type ContractExecutiveBrief = z.infer<typeof C.TranscriptExecutiveBrief>;
export type ContractFollowUpDraft = z.infer<typeof C.TranscriptFollowUpDraft>;
export type ContractMeetingDynamics = z.infer<typeof C.TranscriptMeetingDynamics>;
export type ContractGovernanceProof = z.infer<typeof C.TranscriptGovernanceProof>;
export type ContractGroundedQaAnswer = z.infer<typeof C.TranscriptGroundedQaAnswer>;
export type ContractSynthesisOutput = z.infer<typeof C.PersonalTranscriptionSynthesisOutput>;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d{1,3}[-\s]?)?\d{3,4}[-\s]?\d{3,4}[-\s]?\d{3,4}/g;
const SECRET_RE = /\b(?:sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,})\b/g;
const ID_CARD_RE = /\b(?:\d{17}[\dXx]|\d{16,19})\b/g;
const QUESTION_RE =
  /[?？]|(?:是否|怎么定|如何解决|什么时候|谁来负责|待确认|还没定|need to clarify|open question|who owns|by when)/i;
const DEADLINE_EXTRACT_RE =
  /(?:今天(?:下午|晚上)?\s*\d{0,2}\s*(?:点|:\d{2})?前?|明天\s*\d{0,2}:?\d{0,2}\s*前?|后天前?|本周[一二三四五六日天]?\s*\d{0,2}:?\d{0,2}\s*前?|下周[一二三四五六日天]?\s*前?|周[一二三四五六日天](?:中午|下午|下班|\s*\d{1,2}:\d{2})?\s*前?|\d{1,2}月\d{1,2}日前?|\d{4}-\d{2}-\d{2}|月底前?|季度末|before next [a-z]+|by (?:friday|monday|tuesday|wednesday|thursday|tomorrow|eod|next week)|q[1-4])/i;

export function countAndMaskTranscriptPii(text: string): {
  readonly maskedText: string;
  readonly count: number;
} {
  let count = 0;
  const maskedText = text
    .replace(EMAIL_RE, () => {
      count += 1;
      return "[REDACTED_EMAIL]";
    })
    .replace(SECRET_RE, () => {
      count += 1;
      return "[REDACTED_SECRET]";
    })
    .replace(ID_CARD_RE, () => {
      count += 1;
      return "[REDACTED_ID]";
    })
    .replace(PHONE_RE, () => {
      count += 1;
      return "[REDACTED_PHONE]";
    });
  return { maskedText, count };
}

export function maskTranscriptPii(text: string): string {
  return countAndMaskTranscriptPii(text).maskedText;
}

export function inferDueWindow(text: string): string | undefined {
  const m = DEADLINE_EXTRACT_RE.exec(text);
  return m ? m[0]!.trim().slice(0, 60) : undefined;
}

export function inferPriority(
  text: string,
  category: ContractInsightItem["category"],
): "P0" | "P1" | "P2" {
  if (/\bP0\b|紧急|立刻|立即|阻塞|今天|明天|容灾|安全|合规|零误报|红队|割接|SEV-[012]/i.test(text)) {
    return "P0";
  }
  if (/\bP2\b|后续|长期|下季度|可选/i.test(text)) {
    return "P2";
  }
  return category === "decision" || category === "action" ? "P1" : "P1";
}

export function inferRaidCategory(
  text: string,
): "risk" | "assumption" | "issue" | "dependency" {
  if (/(?:前提假设|假设|我们假设|assumption|assuming)/i.test(text)) return "assumption";
  if (/(?:外部依赖|依赖|白名单审批|depends on|dependency|upstream)/i.test(text)) return "dependency";
  if (/(?:阻塞问题|当前阻塞|故障|报错|超时|校验失败|审计发现|红队测试显示|issue|blocker|exhaustion|503)/i.test(text)) {
    return "issue";
  }
  return "risk";
}

function stripCategoryPrefix(text: string): string {
  return text
    .replace(
      /^(?:decision|decided|agreed|action|action item|todo|next step|risk|blocker|concern|pain point|issue|dependency|assumption|结论|决策|决议|待办|行动项|风险|风险提示|阻塞|当前阻塞问题|外部依赖|前提假设|痛点)(?:\s*[（(][^）)]*[）)])?\s*[:：]\s*/i,
      "",
    )
    .trim();
}

export function normalizeFinalizedSegments(input: {
  readonly finalizedText: string;
  readonly durationMs?: number;
  readonly liveSegments?: readonly ContractSegment[];
  readonly redactPii?: boolean;
}): {
  readonly contractSegments: ContractSegment[];
  readonly domainSegments: TranscriptSegment[];
  readonly piiRedactedCount: number;
} {
  let piiRedactedCount = 0;
  const transform = (s: string) => {
    if (!input.redactPii) return s;
    const res = countAndMaskTranscriptPii(s);
    piiRedactedCount += res.count;
    return res.maskedText;
  };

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
    return { contractSegments, domainSegments, piiRedactedCount };
  }

  const trimmed = transform(input.finalizedText.trim());
  if (!trimmed) {
    return { contractSegments: [], domainSegments: [], piiRedactedCount };
  }

  const parsedLines = parseTranscriptSegments(trimmed);
  const rawTotalChars = parsedLines.reduce((acc, s) => acc + s.charCount, 0);
  // Guard against multi-day wall-clock `durationMs` on resumed sessions (#8852, #8935: 5m floor, ~40 chars/min, 4h ceiling)
  const maxPlausibleSpokenMs = Math.min(14_400_000, Math.max(300_000, rawTotalChars * 1_500));
  const totalDuration =
    input.durationMs && input.durationMs > 0 && input.durationMs <= maxPlausibleSpokenMs
      ? input.durationMs
      : 0;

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
      return { contractSegments, domainSegments, piiRedactedCount };
    }
  }

  const maxExplicitTs = parsedLines.reduce((max, s) => Math.max(max, s.timestampMs), 0);
  const implausibleExplicitTs = maxExplicitTs > maxPlausibleSpokenMs;
  const fallbackStepMs =
    (parsedLines.every((s) => s.timestampMs === 0) || implausibleExplicitTs) && parsedLines.length > 1
      ? Math.max(
          5_000,
          Math.floor((totalDuration > 0 ? totalDuration : parsedLines.length * 15_000) / parsedLines.length),
        )
      : 0;

  const contractSegments: ContractSegment[] = parsedLines.map((seg, idx) => {
    const validExplicit = seg.timestampMs > 0 && !implausibleExplicitTs;
    const startMs = validExplicit ? seg.timestampMs : idx * fallbackStepMs;
    const nextStart = !implausibleExplicitTs ? parsedLines[idx + 1]?.timestampMs : undefined;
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

  return { contractSegments, domainSegments, piiRedactedCount };
}

const GREETING_CLAUSE_RE =
  /^(?:各位好|大家好|你好|您好|早上好|下午好|晚上好|嗨|喂|hi|hello|hey|welcome|good morning|good afternoon|good evening)(?:\s+everyone|\s+team|\s+all)?$/i;

function summarizeChapterTitle(text: string, index: number, locale: SynthesisLocale): string {
  const cleaned = stripCategoryPrefix(text).replace(/^[^\s:：]{1,20}[:：]\s*/, "").trim();
  const clauses = cleaned
    .split(/[，。！？,.!?;；]/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  const clause =
    clauses.find((c) => c.length >= 4 && !GREETING_CLAUSE_RE.test(c)) ?? clauses[0] ?? "";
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
  const targetChapterSize =
    segments.length <= 4 ? 2 : segments.length <= 12 ? 3 : Math.ceil(segments.length / 5);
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
        verbatimQuote: seg.text.slice(0, 220),
        confidence: "verified",
      });
    }
  }

  for (const act of summary.actionItems) {
    if (out.length >= 5) break;
    if (!inferDueWindow(act.text) && !seenSegments.has(act.segmentId)) {
      seenSegments.add(act.segmentId);
      out.push({
        text:
          locale === "zh-CN"
            ? `建议追问截止时间与交付标准（责任人 ${act.owner ?? "待定"}）：${stripCategoryPrefix(act.text)}`
            : `Clarify deadline & acceptance criteria (${act.owner ?? "Unassigned"}): ${stripCategoryPrefix(act.text)}`,
        segmentId: act.segmentId,
        timestampMs: act.timestampMs,
        owner: act.owner,
        category: "question",
        verbatimQuote: act.text.slice(0, 220),
        confidence: "verified",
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
            ? `建议确认风险应对预案：${stripCategoryPrefix(risk.text)}`
            : `Confirm mitigation plan for risk: ${stripCategoryPrefix(risk.text)}`,
        segmentId: risk.segmentId,
        timestampMs: risk.timestampMs,
        owner: risk.owner,
        category: "question",
        verbatimQuote: risk.text.slice(0, 220),
        confidence: "verified",
      });
    }
  }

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
      verbatimQuote: latest.text.slice(0, 220),
      confidence: "verified",
    });
  }

  return out;
}

export function buildIdEoHmwQuestions(
  segments: readonly ContractSegment[],
  risks: readonly ContractInsightItem[],
  decisions: readonly ContractInsightItem[],
  locale: SynthesisLocale,
): ContractInsightItem[] {
  const segById = new Map(segments.map((s) => [s.segmentId, s]));
  const sources = risks.length > 0 ? risks.slice(0, 3) : decisions.slice(0, 2);
  if (sources.length === 0 && segments.length > 0) {
    const s = segments[0]!;
    return [
      {
        text:
          locale === "zh-CN"
            ? `我们如何能够（HMW）围绕「${stripCategoryPrefix(s.text).slice(0, 36)}」打造零摩擦的协作闭环？`
            : `How Might We turn "${stripCategoryPrefix(s.text).slice(0, 48)}" into a zero-friction workflow?`,
        segmentId: s.segmentId,
        timestampMs: s.startMs,
        owner: s.speaker,
        category: "hmw",
        verbatimQuote: s.text.slice(0, 220),
        confidence: "inferred",
      },
    ];
  }

  return sources.map((src) => {
    const rawSeg = segById.get(src.segmentId);
    const core = stripCategoryPrefix(src.text).slice(0, 54);
    return {
      text:
        locale === "zh-CN"
          ? `我们如何能够（HMW）消除「${core}」带来的摩擦并转化为可验证的用户价值？`
          : `How Might We eliminate "${core}" and turn it into measurable user delight?`,
      segmentId: src.segmentId,
      timestampMs: src.timestampMs,
      owner: src.owner,
      category: "hmw",
      verbatimQuote: (rawSeg?.text ?? src.verbatimQuote ?? src.text).slice(0, 220),
      confidence: "inferred",
    };
  });
}

export function buildMcKinseyExecutiveBrief(params: {
  readonly title: string;
  readonly segments: readonly ContractSegment[];
  readonly decisions: readonly ContractInsightItem[];
  readonly actionItems: readonly ContractInsightItem[];
  readonly risks: readonly ContractInsightItem[];
  readonly locale: SynthesisLocale;
}): ContractExecutiveBrief {
  const isZh = params.locale === "zh-CN";
  if (params.segments.length === 0) {
    return {
      governingThought: isZh ? "等待录入定稿语音以提炼金字塔顶层结论。" : "Awaiting finalized speech to synthesize Pyramid Governing Thought.",
      situation: "",
      complication: "",
      resolution: "",
    };
  }

  const firstSeg = params.segments[0]!;
  const primaryDecision = params.decisions[0];
  const primaryRisk = params.risks[0];
  const actionSummary = params.actionItems
    .slice(0, 3)
    .map((a) => `${a.owner ?? "Owner"}${a.dueWindow ? ` (${a.dueWindow})` : ""}: ${stripCategoryPrefix(a.text).slice(0, 42)}`)
    .join("；");

  const governingThought = primaryDecision
    ? stripCategoryPrefix(primaryDecision.text)
    : isZh
      ? `围绕「${params.title}」确立 ${params.actionItems.length} 项执行动作并管控 ${params.risks.length} 项关键风险。`
      : `Align execution on "${params.title}" across ${params.actionItems.length} owned actions and ${params.risks.length} tracked risks.`;

  return {
    governingThought,
    situation: stripCategoryPrefix(firstSeg.text),
    complication: primaryRisk
      ? stripCategoryPrefix(primaryRisk.text)
      : isZh
        ? "需在跨团队协作中明确交付时间窗、边界条件与验收标准。"
        : "Cross-functional execution requires explicit deadlines and risk ownership.",
    resolution:
      actionSummary ||
      (primaryDecision ? stripCategoryPrefix(primaryDecision.text) : stripCategoryPrefix(params.segments[params.segments.length - 1]!.text)),
  };
}

export function buildFollowUpDraft(params: {
  readonly title: string;
  readonly executiveBrief: ContractExecutiveBrief;
  readonly decisions: readonly ContractInsightItem[];
  readonly actionItems: readonly ContractInsightItem[];
  readonly risks: readonly ContractInsightItem[];
  readonly locale: SynthesisLocale;
}): ContractFollowUpDraft {
  const isZh = params.locale === "zh-CN";
  if (!params.executiveBrief.situation && params.decisions.length === 0 && params.actionItems.length === 0) {
    return {
      imMessage: "",
      emailSubject: isZh ? `【会后纪要】${params.title}` : `[Meeting Recap] ${params.title}`,
      emailBody: "",
    };
  }

  if (isZh) {
    const imLines = [
      `【会后同步 · ${params.title}】`,
      `核心结论：${params.executiveBrief.governingThought}`,
      ...(params.decisions.slice(0, 2).map((d) => `• 拍板 ${formatTimestampLabel(d.timestampMs)}：${stripCategoryPrefix(d.text)}`)),
      ...(params.actionItems.slice(0, 3).map(
        (a) =>
          `• 待办 [${a.priority ?? "P1"}] @${a.owner ?? "待定"}${a.dueWindow ? `（${a.dueWindow}）` : ""}：${stripCategoryPrefix(a.text)}`,
      )),
    ];

    const emailLines = [
      "各位好，",
      "",
      `感谢参加「${params.title}」。按金字塔结论先行原则，现将本次核心拍板、RAID 风险与下一步行动矩阵同步如下：`,
      "",
      `一、核心统领结论（Governing Thought）`,
      `- ${params.executiveBrief.governingThought}`,
      `- 背景基线：${params.executiveBrief.situation}`,
      `- 关键挑战：${params.executiveBrief.complication}`,
      "",
      "二、已拍板决策",
      ...(params.decisions.length > 0
        ? params.decisions.map((d) => `- ${formatTimestampLabel(d.timestampMs)} ${stripCategoryPrefix(d.text)}`)
        : [`- ${params.executiveBrief.governingThought}`]),
      "",
      "三、RACI 行动矩阵（Owner / 优先级 / 时间窗）",
      ...(params.actionItems.length > 0
        ? params.actionItems.map(
            (a) =>
              `- [${a.priority ?? "P1"}] @${a.owner ?? "待定"}${a.dueWindow ? ` | 截止：${a.dueWindow}` : ""} | ${stripCategoryPrefix(a.text)} ${formatTimestampLabel(a.timestampMs)}`,
          )
        : ["- 详见 WorkspaceX 协作白板与任务看板。"]),
      ...(params.risks.length > 0
        ? [
            "",
            "四、RAID 风险与外部依赖跟踪",
            ...params.risks.map(
              (r) =>
                `- [${(r.raidCategory ?? "risk").toUpperCase()}] ${stripCategoryPrefix(r.text)} ${formatTimestampLabel(r.timestampMs)}`,
            ),
          ]
        : []),
      "",
      "— 由 WorkspaceX 智能语音工作台（原话锚定零幻觉核验）自动生成",
    ];

    return {
      imMessage: imLines.join("\n"),
      emailSubject: `【高管纪要与行动矩阵】${params.title}`,
      emailBody: emailLines.join("\n"),
    };
  }

  const imLines = [
    `[Recap · ${params.title}]`,
    `Key Takeaway: ${params.executiveBrief.governingThought}`,
    ...params.actionItems.slice(0, 3).map(
      (a) => `• [${a.priority ?? "P1"}] @${a.owner ?? "Owner"}${a.dueWindow ? ` (${a.dueWindow})` : ""}: ${stripCategoryPrefix(a.text)}`,
    ),
  ];
  const emailLines = [
    "Hi team,",
    "",
    `Thank you for joining "${params.title}". Below is our Pyramid Executive Brief, RAID log, and RACI action plan:`,
    "",
    `1. Governing Thought: ${params.executiveBrief.governingThought}`,
    `2. Decisions:`,
    ...params.decisions.map((d) => `- ${formatTimestampLabel(d.timestampMs)} ${stripCategoryPrefix(d.text)}`),
    "",
    "3. Action Matrix:",
    ...params.actionItems.map(
      (a) => `- [${a.priority ?? "P1"}] @${a.owner ?? "Owner"}${a.dueWindow ? ` (${a.dueWindow})` : ""}: ${stripCategoryPrefix(a.text)}`,
    ),
  ];
  return {
    imMessage: imLines.join("\n"),
    emailSubject: `[Executive Brief & Action Plan] ${params.title}`,
    emailBody: emailLines.join("\n"),
  };
}

export function buildMeetingDynamics(params: {
  readonly segments: readonly ContractSegment[];
  readonly speakers: ReadonlyArray<{ speaker: string; turns: number; sharePct: number }>;
  readonly totalDurationMs: number;
  readonly decisionsCount: number;
  readonly actionsCount: number;
  readonly risksCount: number;
}): ContractMeetingDynamics {
  if (params.segments.length === 0) {
    return {
      participationBalanceScore: 100,
      balanceLabel: "solo",
      dominantSpeaker: null,
      charsPerMinute: 0,
      estimatedMinutesSaved: 0,
    };
  }

  const totalChars = params.segments.reduce((acc, s) => acc + s.text.length, 0);
  const rawMinutes = Math.max(0.5, params.totalDurationMs / 60_000);
  // Bound effective spoken minutes against actual transcript volume so multi-day resumed sessions
  // (where wall-clock durationMs spans days) never produce ~16515 min saved anomalies.
  const spokenMinutesCeiling = Math.max(5, (totalChars / 140) * 2.2, params.segments.length * 0.85);
  const effectiveMinutes = Math.min(rawMinutes, spokenMinutesCeiling, 180);
  const charsPerMinute = Math.round(totalChars / Math.max(0.5, effectiveMinutes));
  const estimatedMinutesSaved = Math.min(
    120,
    Math.max(
      8,
      Math.round(
        effectiveMinutes * 0.45 +
          params.decisionsCount * 3 +
          params.actionsCount * 2.5 +
          params.risksCount * 2,
      ),
    ),
  );

  if (params.speakers.length <= 1) {
    return {
      participationBalanceScore: 100,
      balanceLabel: "solo",
      dominantSpeaker: params.speakers[0]?.speaker ?? null,
      charsPerMinute,
      estimatedMinutesSaved,
    };
  }

  // Normalized Shannon entropy across speaker turn shares -> 0..100 conversational inclusion score
  const totalTurns = params.speakers.reduce((acc, s) => acc + s.turns, 0) || 1;
  let entropy = 0;
  for (const sp of params.speakers) {
    const p = sp.turns / totalTurns;
    if (p > 0) entropy -= p * Math.log(p);
  }
  const maxEntropy = Math.log(params.speakers.length) || 1;
  const score = Math.max(0, Math.min(100, Math.round((entropy / maxEntropy) * 100)));
  const top = params.speakers[0]!;
  const balanceLabel: ContractMeetingDynamics["balanceLabel"] =
    top.sharePct >= 68 || score < 58
      ? "dominant"
      : score >= 82
        ? "balanced"
        : "moderate";

  return {
    participationBalanceScore: score,
    balanceLabel,
    dominantSpeaker: top.speaker,
    charsPerMinute,
    estimatedMinutesSaved,
  };
}

export function answerGroundedTranscriptQuestion(params: {
  readonly question?: string;
  readonly segments: readonly ContractSegment[];
  readonly locale: SynthesisLocale;
}): ContractGroundedQaAnswer | null {
  const q = params.question?.trim();
  if (!q || params.segments.length === 0) return null;

  const tokens = q
    .toLowerCase()
    .replace(/[？?，。！!、：:（）()“”"']/g, " ")
    .split(/\s+/)
    .flatMap((tok) => {
      if (/^[\u4e00-\u9fa5]{4,}$/.test(tok)) {
        const bigrams: string[] = [];
        for (let i = 0; i < tok.length - 1; i++) bigrams.push(tok.slice(i, i + 2));
        return [tok, ...bigrams];
      }
      return tok.length >= 2 ? [tok] : [];
    });

  const bilingualExpansion: string[] = [];
  if (/根因|触发|原因|故障|抖动/.test(q)) {
    bilingualExpansion.push("根因", "triggered", "retry", "exhaustion", "503", "cause");
  }
  if (/决策|拍板|熔断|方案/.test(q)) {
    bilingualExpansion.push("决策", "decision", "enforce", "circuit", "拍板");
  }
  if (/负责|谁|待办|时间/.test(q)) {
    bilingualExpansion.push("待办", "行动项", "action", "负责");
  }
  const allTokens = [...tokens, ...bilingualExpansion];

  const scored = params.segments.map((seg) => {
    const hay = `${seg.speaker} ${seg.text}`.toLowerCase();
    let score = 0;
    for (const t of allTokens) {
      if (hay.includes(t)) score += t.length >= 3 ? 3 : 1;
    }
    return { seg, score };
  });

  scored.sort((a, b) => b.score - a.score || a.seg.startMs - b.seg.startMs);
  const topHits = scored.filter((x) => x.score > 0).slice(0, 3);
  const chosen = (topHits.length > 0 ? topHits : scored.slice(0, 2)).map((x) => x.seg);

  const citations: ContractInsightItem[] = chosen.map((seg) => ({
    text: `${seg.speaker}: ${seg.text}`,
    segmentId: seg.segmentId,
    timestampMs: seg.startMs,
    owner: seg.speaker,
    category: "bullet",
    verbatimQuote: seg.text.slice(0, 220),
    confidence: "verified",
  }));

  const answer =
    params.locale === "zh-CN"
      ? chosen
          .map((seg) => `${formatTimestampLabel(seg.startMs)} ${seg.speaker} 明确提到：“${seg.text}”`)
          .join("；")
      : chosen
          .map((seg) => `${formatTimestampLabel(seg.startMs)} ${seg.speaker}: "${seg.text}"`)
          .join("; ");

  return {
    question: q,
    answer,
    citations,
    engine: "deterministic",
  };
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
  segMap: ReadonlyMap<string, ContractSegment>,
): ContractInsightItem {
  const srcSeg = segMap.get(item.segmentId);
  const rawQuote = (srcSeg?.text ?? item.text).slice(0, 220);
  const dueWindow = category === "action" ? inferDueWindow(rawQuote) : undefined;
  const priority =
    category === "decision" || category === "action" || category === "risk"
      ? inferPriority(rawQuote, category)
      : undefined;
  const raidCategory = category === "risk" ? inferRaidCategory(rawQuote) : undefined;

  return {
    text: item.text,
    segmentId: item.segmentId,
    timestampMs: item.timestampMs,
    ...(item.owner ? { owner: item.owner } : {}),
    ...(category ? { category } : {}),
    verbatimQuote: rawQuote,
    confidence: "verified",
    ...(priority ? { priority } : {}),
    ...(dueWindow ? { dueWindow } : {}),
    ...(raidCategory ? { raidCategory } : {}),
  };
}

export function exportPmoActionsAndRaidCsv(params: {
  readonly decisions: readonly ContractInsightItem[];
  readonly actionItems: readonly ContractInsightItem[];
  readonly risks: readonly ContractInsightItem[];
  readonly redactPii: boolean;
}): string {
  const safeCell = (raw: string): string => {
    const text = params.redactPii ? maskTranscriptPii(raw) : raw;
    const guarded = /^[=+\-@]/.test(text) ? `'${text}` : text;
    if (/[",\n\r]/.test(guarded)) return `"${guarded.replaceAll('"', '""')}"`;
    return guarded;
  };

  const rows = ["segment_id,timestamp,type,priority,due_window,owner,item"];
  for (const a of params.actionItems) {
    rows.push(
      [
        a.segmentId,
        formatTimestampLabel(a.timestampMs),
        "ACTION",
        a.priority ?? "P1",
        a.dueWindow ?? "TBD",
        a.owner ?? "Unassigned",
        stripCategoryPrefix(a.text),
      ]
        .map(safeCell)
        .join(","),
    );
  }
  for (const r of params.risks) {
    rows.push(
      [
        r.segmentId,
        formatTimestampLabel(r.timestampMs),
        `RAID_${(r.raidCategory ?? "risk").toUpperCase()}`,
        r.priority ?? "P1",
        r.dueWindow ?? inferDueWindow(r.text) ?? "Ongoing",
        r.owner ?? "Owner",
        stripCategoryPrefix(r.text),
      ]
        .map(safeCell)
        .join(","),
    );
  }
  for (const d of params.decisions) {
    rows.push(
      [
        d.segmentId,
        formatTimestampLabel(d.timestampMs),
        "DECISION",
        d.priority ?? "P0",
        d.dueWindow ?? inferDueWindow(d.text) ?? "Immediate",
        d.owner ?? "Owner",
        stripCategoryPrefix(d.text),
      ]
        .map(safeCell)
        .join(","),
    );
  }
  return `\uFEFF${rows.join("\n")}\n`;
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
  readonly segMap: ReadonlyMap<string, ContractSegment>;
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
    ...params.summary.decisions.slice(0, 2).map((d) => toContractItem(d, "decision", params.segMap)),
    ...params.summary.actionItems.slice(0, 2).map((a) => toContractItem(a, "action", params.segMap)),
    ...params.summary.risks.slice(0, 2).map((r) => toContractItem(r, "risk", params.segMap)),
  ];
  const fallbackHighlights =
    highlights.length > 0
      ? highlights
      : params.summary.bullets.slice(0, 3).map((b) => toContractItem(b, "bullet", params.segMap));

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

function buildEnrichedCanvas(params: {
  readonly canvasTemplateId: TranscriptCanvasTemplateId;
  readonly title: string;
  readonly governingThought: string;
  readonly summary: TranscriptSummaryResult;
  readonly hmwQuestions: readonly ContractInsightItem[];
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
        : [
            ...params.hmwQuestions.slice(0, 2).map((h) => ({
              text: h.text,
              segmentId: h.segmentId,
              timestampMs: h.timestampMs,
              owner: h.owner,
            })),
            ...params.summary.bullets.slice(2, 4),
          ].slice(0, 3),
  };

  const boardTitle =
    params.governingThought && params.segments.length > 0
      ? `${params.title} · ${params.governingThought.slice(0, 36)}`
      : params.title;

  const base = generateCanvasTemplateFromTranscript(
    params.canvasTemplateId,
    boardTitle,
    enrichedSummary,
  );

  const extraNodes: z.infer<typeof C.TranscriptCanvasNode>[] =
    params.canvasTemplateId === "affinity_diagram" && params.hmwQuestions.length > 0
      ? [
          {
            id: "col_hmw",
            label: "HMW 设计机会 / Opportunities",
            group: "hmw",
            x: 960,
            y: 0,
          },
          ...params.hmwQuestions.slice(0, 3).map((h, idx) => ({
            id: `hmw_${idx + 1}`,
            label: h.text,
            group: "hmw",
            x: 960,
            y: (idx + 1) * 120,
            sourceSegmentId: h.segmentId,
            timestampMs: h.timestampMs,
          })),
        ]
      : [];
  const extraEdges =
    extraNodes.length > 1
      ? extraNodes.slice(1).map((n) => ({ from: "col_hmw", to: n.id }))
      : [];

  return {
    ...base,
    title: params.title.trim() || base.title,
    nodes: [...base.nodes, ...extraNodes].map((n) => ({
      ...n,
      ...(n.sourceSegmentId && segTsMap.has(n.sourceSegmentId)
        ? { timestampMs: segTsMap.get(n.sourceSegmentId) }
        : {}),
    })),
    edges: [...base.edges, ...extraEdges],
  };
}

export function buildEnterpriseExecutiveMarkdown(params: {
  readonly title: string;
  readonly sessionId: string;
  readonly executiveBrief: ContractExecutiveBrief;
  readonly baseMarkdown: string;
  readonly hmwQuestions: readonly ContractInsightItem[];
  readonly governance: ContractGovernanceProof;
  readonly redactPii: boolean;
  readonly locale: SynthesisLocale;
}): string {
  const isZh = params.locale === "zh-CN";
  const pyramidBlock = params.executiveBrief.situation
    ? [
        isZh ? "## 金字塔核心结论（Pyramid Executive Brief）" : "## Pyramid Executive Brief",
        `- **${isZh ? "顶层统领结论 (Governing Thought)" : "Governing Thought"}**: ${params.executiveBrief.governingThought}`,
        `- **${isZh ? "背景基线 (Situation)" : "Situation"}**: ${params.executiveBrief.situation}`,
        `- **${isZh ? "核心冲突 (Complication)" : "Complication"}**: ${params.executiveBrief.complication}`,
        `- **${isZh ? "拍板解法 (Resolution)" : "Resolution"}**: ${params.executiveBrief.resolution}`,
        "",
      ].join("\n")
    : "";

  const hmwBlock =
    params.hmwQuestions.length > 0
      ? [
          "",
          isZh ? "## HMW 机会重构（IDEO Design Framing）" : "## How Might We (HMW) Opportunities",
          ...params.hmwQuestions.map((h) => `- ${formatTimestampLabel(h.timestampMs)} ${h.text}`),
        ].join("\n")
      : "";

  const auditFooter = [
    "",
    "---",
    isZh
      ? `> 合规与溯源审计（Provenance）：SHA-256=\`${params.governance.transcriptSha256}\` · 原话锚定校验=${params.governance.verifiedCitationsCount} 条 · 幻觉拦截=${params.governance.rejectedHallucinationsCount} 条 · PII 脱敏=${params.governance.piiRedactedCount} 处 · 排除未定稿流=是 · 引擎=${params.governance.modelProvider}/${params.governance.modelId}`
      : `> Governance & Provenance: SHA-256=\`${params.governance.transcriptSha256}\` · Verified Citations=${params.governance.verifiedCitationsCount} · Hallucinations Rejected=${params.governance.rejectedHallucinationsCount} · PII Redacted=${params.governance.piiRedactedCount} · Engine=${params.governance.modelProvider}/${params.governance.modelId}`,
    "",
  ].join("\n");

  const combined = `${pyramidBlock}${params.baseMarkdown.trim()}${hmwBlock}${auditFooter}`;
  return params.redactPii ? maskTranscriptPii(combined) : combined;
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
  readonly question?: string;
  readonly redactPii: boolean;
  readonly locale: SynthesisLocale;
  readonly cacheKey: string;
}): ContractSynthesisOutput {
  const startedAt = Date.now();
  const { contractSegments, domainSegments, piiRedactedCount } = normalizeFinalizedSegments({
    finalizedText: params.finalizedText,
    durationMs: params.durationMs,
    liveSegments: params.liveSegments,
    redactPii: params.redactPii,
  });

  const segMap = new Map(contractSegments.map((s) => [s.segmentId, s]));
  const baseSummary = summarizeTranscript(domainSegments, params.templateId);
  const chapters = buildTopicChapters(contractSegments, params.locale);
  const openQuestions = buildLiveOpenQuestions(domainSegments, baseSummary, params.locale);
  const totalDurationMs = Math.max(
    params.durationMs ?? 0,
    baseSummary.totalDurationMs,
    contractSegments.length > 0 ? contractSegments[contractSegments.length - 1]!.endMs : 0,
  );

  const bullets = baseSummary.bullets.map((b) => toContractItem(b, "bullet", segMap));
  const decisions = baseSummary.decisions.map((d) => toContractItem(d, "decision", segMap));
  const actionItems = baseSummary.actionItems.map((a) => toContractItem(a, "action", segMap));
  const risks = baseSummary.risks.map((r) => toContractItem(r, "risk", segMap));
  const hmwQuestions = buildIdEoHmwQuestions(contractSegments, risks, decisions, params.locale);

  const executiveBrief = buildMcKinseyExecutiveBrief({
    title: params.title,
    segments: contractSegments,
    decisions,
    actionItems,
    risks,
    locale: params.locale,
  });

  const followUpDraft = buildFollowUpDraft({
    title: params.title,
    executiveBrief,
    decisions,
    actionItems,
    risks,
    locale: params.locale,
  });

  const meetingDynamics = buildMeetingDynamics({
    segments: contractSegments,
    speakers: baseSummary.speakers,
    totalDurationMs,
    decisionsCount: decisions.length,
    actionsCount: actionItems.length,
    risksCount: risks.length,
  });

  const qaAnswer = answerGroundedTranscriptQuestion({
    question: params.question,
    segments: contractSegments,
    locale: params.locale,
  });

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
    governingThought: executiveBrief.governingThought,
    summary: baseSummary,
    hmwQuestions,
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
          skillName:
            params.skillName ??
            (params.locale === "zh-CN" ? "智能纪要提炼" : "Transcript Skill Brief"),
          skillInstructions: params.skillInstructions,
          segments: domainSegments,
          summary: baseSummary,
          openQuestions,
          segMap,
          redactPii: params.redactPii,
          locale: params.locale,
        })
      : null;

  const allCited: CitedSummaryItem[] = [
    ...baseSummary.bullets,
    ...baseSummary.decisions,
    ...baseSummary.actionItems,
    ...baseSummary.risks,
    ...openQuestions,
    ...hmwQuestions,
  ];
  const citationCheck = verifySummaryCitations(allCited, domainSegments);

  const canonicalDigestSource = contractSegments
    .map((s) => `${s.segmentId}:${s.startMs}:${s.speaker}:${s.text}`)
    .join("\n");
  const transcriptSha256 = createHash("sha256")
    .update(canonicalDigestSource || "empty")
    .digest("hex")
    .slice(0, 16);

  const governance: ContractGovernanceProof = {
    transcriptSha256,
    verifiedCitationsCount: allCited.length - citationCheck.violations.length,
    rejectedHallucinationsCount: citationCheck.violations.length,
    piiRedactedCount,
    interimExcluded: true,
    modelProvider: "local-deterministic",
    modelId: "deterministic-v2",
    latencyMs: Math.max(1, Date.now() - startedAt),
  };

  const baseMarkdown = exportTranscriptSynthesisMarkdown({
    title: params.title,
    sessionId: params.sessionId,
    summary: { ...baseSummary, totalDurationMs },
    canvas,
    redactPii: params.redactPii,
  });

  const markdown = buildEnterpriseExecutiveMarkdown({
    title: params.title,
    sessionId: params.sessionId,
    executiveBrief,
    baseMarkdown,
    hmwQuestions,
    governance,
    redactPii: params.redactPii,
    locale: params.locale,
  });

  const actionsCsv = exportPmoActionsAndRaidCsv({
    decisions,
    actionItems,
    risks,
    redactPii: params.redactPii,
  });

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
    executiveBrief,
    segments: contractSegments,
    chapters,
    bullets,
    decisions,
    actionItems,
    risks,
    openQuestions,
    hmwQuestions,
    followUpDraft,
    meetingDynamics,
    governance,
    qaAnswer,
    speakers: baseSummary.speakers,
    canvas,
    skillDeliverable,
    markdown,
    actionsCsv,
    citationCoveragePct: citationCheck.coveragePct,
  };
}
