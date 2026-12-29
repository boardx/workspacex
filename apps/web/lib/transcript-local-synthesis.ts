import { personalRealtimeTranscription as C } from "@repo/contracts";
import type { z } from "zod";

export type PersonalTranscriptionSegment = z.infer<typeof C.PersonalTranscriptionSegment>;
export type CitedTranscriptInsightItem = z.infer<typeof C.CitedTranscriptInsightItem>;
export type TranscriptTopicChapter = z.infer<typeof C.TranscriptTopicChapter>;
export type GeneratedTranscriptCanvas = z.infer<typeof C.GeneratedTranscriptCanvas>;
export type TranscriptSkillDeliverable = z.infer<typeof C.TranscriptSkillDeliverable>;
export type PersonalTranscriptionSynthesisOutput = z.infer<typeof C.PersonalTranscriptionSynthesisOutput>;
export type SynthesizePersonalTranscriptionInput = Omit<
  z.input<typeof C.operations.synthesizePersonalTranscription.in>,
  "sessionId"
>;
export type TranscriptSummaryTemplateId = z.infer<typeof C.TranscriptSummaryTemplateId>;
export type TranscriptCanvasTemplateId = z.infer<typeof C.TranscriptCanvasTemplateId>;
export type TranscriptionScenarioPreset = z.infer<typeof C.TranscriptionScenarioPreset>;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d{1,3}[-\s]?)?\d{3,4}[-\s]?\d{3,4}[-\s]?\d{3,4}/g;
const TS_PREFIX_RE = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/;
const SPEAKER_RE = /^([^\s:：]{1,30})[:：]\s*(.+)$/;
const ACTION_RE = /^(?:action|todo|next step|待办|行动项)\s*[:：]|(?:接下来由|会后由|负责跟进|请.{1,16}在.{1,12}前|下周[一二三四五六日天]?前完成|周五前完成|尽快输出|will follow up|will handle|take ownership of)/i;
const DECISION_RE = /^(?:decision|decided|agreed|结论|决策|决议)\s*[:：]|(?:我们决定|最终决定|拍板|达成一致|确认采用|结论是|定下来|we decided to|agreed to|final decision is|consensus is)/i;
const RISK_RE = /^(?:risk|blocker|concern|pain point|风险|阻塞|痛点)\s*[:：]|(?:主要风险是|最大的痛点|目前的卡点|担心的是|隐患在于|瓶颈是|main blocker is|biggest pain point|major risk is|concerned that)/i;
const QUESTION_RE = /[?？]|(?:是否|怎么定|如何解决|什么时候|谁来负责|待确认|还没定|need to clarify|open question|who owns|by when)/i;
const DEADLINE_RE = /(?:今天|明天|后天|本周|下周|周[一二三四五六日天]|\d{1,2}月\d{1,2}日|\d{4}-\d{2}-\d{2}|月底|friday|monday|tomorrow|next week|eod)/i;
const OWNER_RE = /@([^\s,，。:：]+)/;

export function maskClientTranscriptPii(text: string): string {
  return text.replace(EMAIL_RE, "[REDACTED_EMAIL]").replace(PHONE_RE, "[REDACTED_PHONE]");
}

export function formatTranscriptTimestamp(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `[${pad(hrs)}:${pad(mins)}:${pad(rem)}]` : `[${pad(mins)}:${pad(rem)}]`;
}

function parseTsToMs(raw: string): number {
  const parts = raw.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return (parts[0]! * 3600 + parts[1]! * 60 + parts[2]!) * 1000;
  if (parts.length === 2) return (parts[0]! * 60 + parts[1]!) * 1000;
  return 0;
}

function simpleHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * Parses finalized transcript text or live finalized ASR segments into structured timeline segments
 * without ever consuming unfinalized interim ASR text.
 */
export function buildTimelineSegmentsFromFinalized(params: {
  readonly finalizedText: string;
  readonly durationMs?: number;
  readonly liveSegments?: readonly PersonalTranscriptionSegment[];
  readonly redactPii?: boolean;
}): PersonalTranscriptionSegment[] {
  const clean = (s: string) => (params.redactPii ? maskClientTranscriptPii(s) : s);

  if (params.liveSegments && params.liveSegments.length > 0) {
    return [...params.liveSegments]
      .filter((s) => s.text.trim().length > 0)
      .sort((a, b) => a.startMs - b.startMs || a.ordinal - b.ordinal)
      .map((s, idx) => ({
        segmentId: s.segmentId || `seg-${idx + 1}`,
        ordinal: idx + 1,
        speaker: s.speaker?.trim() || "Speaker",
        text: clean(s.text.trim()),
        startMs: Math.max(0, s.startMs),
        endMs: Math.max(s.startMs, s.endMs),
      }));
  }

  const raw = clean(params.finalizedText.trim());
  if (!raw) return [];

  const rawLines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const totalDuration = Math.max(0, params.durationMs ?? 0);

  if (rawLines.length === 1 && !TS_PREFIX_RE.test(rawLines[0]!) && rawLines[0]!.length > 72) {
    const line = rawLines[0]!;
    let speaker = "Speaker";
    let body = line;
    const sp = SPEAKER_RE.exec(line);
    if (sp) {
      speaker = sp[1]!.trim();
      body = sp[2]!.trim();
    }
    const sentences = body
      .split(/(?<=[。！？.!?;；])\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length > 1) {
      const totalChars = sentences.reduce((acc, s) => acc + s.length, 0) || 1;
      const effectiveDuration = totalDuration > 0 ? totalDuration : sentences.length * 12_000;
      let acc = 0;
      return sentences.map((sentence, idx) => {
        const startMs = Math.round((acc / totalChars) * effectiveDuration);
        acc += sentence.length;
        const endMs = Math.max(startMs + 1000, Math.round((acc / totalChars) * effectiveDuration));
        return {
          segmentId: `seg-${idx + 1}`,
          ordinal: idx + 1,
          speaker,
          text: sentence,
          startMs,
          endMs,
        };
      });
    }
  }

  const parsed = rawLines
    .map((line) => {
      let startMs = 0;
      let body = line;
      const ts = TS_PREFIX_RE.exec(line);
      if (ts) {
        startMs = parseTsToMs(ts[1]!);
        body = ts[2]!.trim();
      }
      let speaker = "Speaker";
      let text = body;
      const sp = SPEAKER_RE.exec(body);
      if (sp) {
        speaker = sp[1]!.trim();
        text = sp[2]!.trim();
      }
      return { speaker, text, startMs, hasExplicitTs: Boolean(ts) };
    })
    .filter((item) => item.text.length > 0);

  const allZeroTs = parsed.every((p) => !p.hasExplicitTs) && parsed.length > 1;
  const stepMs = allZeroTs
    ? Math.max(5_000, Math.floor((totalDuration > 0 ? totalDuration : parsed.length * 15_000) / parsed.length))
    : 0;

  return parsed.map((p, idx) => {
    const startMs = p.hasExplicitTs ? p.startMs : idx * stepMs;
    const nextStart = parsed[idx + 1]?.hasExplicitTs ? parsed[idx + 1]?.startMs : undefined;
    const endMs =
      nextStart && nextStart > startMs
        ? nextStart
        : startMs + Math.min(15_000, Math.max(2_000, p.text.length * 120));
    return {
      segmentId: `seg-${idx + 1}`,
      ordinal: idx + 1,
      speaker: p.speaker,
      text: p.text,
      startMs,
      endMs,
    };
  });
}

function safeMermaidText(text: string): string {
  return text.replace(/["[\]()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Node";
}

function buildClientCanvas(
  templateId: TranscriptCanvasTemplateId,
  title: string,
  bullets: readonly CitedTranscriptInsightItem[],
  decisions: readonly CitedTranscriptInsightItem[],
  actionItems: readonly CitedTranscriptInsightItem[],
  risks: readonly CitedTranscriptInsightItem[],
): GeneratedTranscriptCanvas {
  const cleanTitle = title.trim() || "Transcript Board";
  if (bullets.length === 0) {
    return {
      templateId,
      title: cleanTitle,
      nodes: [{ id: "n0", label: cleanTitle, group: "root", x: 0, y: 0 }],
      edges: [],
      mermaid: `flowchart LR\n  n0["${safeMermaidText(cleanTitle)}"]`,
    };
  }

  const nodes: GeneratedTranscriptCanvas["nodes"] = [];
  const edges: GeneratedTranscriptCanvas["edges"] = [];

  if (templateId === "mind_map") {
    nodes.push({ id: "root", label: cleanTitle, group: "root", x: 0, y: 0 });
    bullets.slice(0, 8).forEach((b, idx) => {
      const id = `b${idx + 1}`;
      nodes.push({
        id,
        label: b.text,
        group: "branch",
        x: 340,
        y: (idx - 3) * 120,
        sourceSegmentId: b.segmentId,
        timestampMs: b.timestampMs,
      });
      edges.push({ from: "root", to: id });
    });
  } else if (templateId === "affinity_diagram") {
    const cols = [
      { key: "decisions", heading: "核心决策 / Decisions", x: 0, items: decisions.length > 0 ? decisions : bullets.slice(0, 2) },
      { key: "actions", heading: "行动待办 / Actions", x: 340, items: actionItems.length > 0 ? actionItems : bullets.slice(2, 4) },
      { key: "risks", heading: "风险与痛点 / Risks", x: 680, items: risks.length > 0 ? risks : bullets.slice(4, 6) },
    ];
    for (const col of cols) {
      const headId = `col_${col.key}`;
      nodes.push({ id: headId, label: col.heading, group: col.key, x: col.x, y: 0 });
      col.items.forEach((item, idx) => {
        const nid = `${col.key}_${idx + 1}`;
        nodes.push({
          id: nid,
          label: item.text,
          group: col.key,
          x: col.x,
          y: (idx + 1) * 130,
          sourceSegmentId: item.segmentId,
          timestampMs: item.timestampMs,
        });
        edges.push({ from: headId, to: nid });
      });
    }
  } else if (templateId === "action_board") {
    nodes.push({ id: "col_todo", label: "待推进 / To Do", group: "kanban", x: 0, y: 0 });
    nodes.push({ id: "col_done", label: "已确认共识 / Agreed", group: "kanban", x: 380, y: 0 });
    (actionItems.length > 0 ? actionItems : bullets.slice(0, 4)).forEach((a, idx) => {
      const id = `act_${idx + 1}`;
      nodes.push({
        id,
        label: `[${a.owner ?? "Owner"}] ${a.text}`,
        group: "actions",
        x: 0,
        y: (idx + 1) * 125,
        sourceSegmentId: a.segmentId,
        timestampMs: a.timestampMs,
      });
      edges.push({ from: "col_todo", to: id });
    });
    decisions.slice(0, 4).forEach((d, idx) => {
      const id = `dec_${idx + 1}`;
      nodes.push({
        id,
        label: d.text,
        group: "decisions",
        x: 380,
        y: (idx + 1) * 125,
        sourceSegmentId: d.segmentId,
        timestampMs: d.timestampMs,
      });
      edges.push({ from: "col_done", to: id });
    });
  } else if (templateId === "swot") {
    const quads = [
      { id: "q_s", label: "Strengths / 优势共识", x: 0, y: 0, items: decisions.slice(0, 2) },
      { id: "q_w", label: "Weaknesses / 现存短板", x: 380, y: 0, items: risks.slice(0, 2) },
      { id: "q_o", label: "Opportunities / 行动机会", x: 0, y: 340, items: actionItems.slice(0, 2) },
      { id: "q_t", label: "Threats / 外部风险", x: 380, y: 340, items: bullets.slice(-2) },
    ];
    for (const q of quads) {
      nodes.push({ id: q.id, label: q.label, group: "swot", x: q.x, y: q.y });
      q.items.forEach((it, idx) => {
        const nid = `${q.id}_${idx + 1}`;
        nodes.push({
          id: nid,
          label: it.text,
          group: q.id,
          x: q.x,
          y: q.y + (idx + 1) * 115,
          sourceSegmentId: it.segmentId,
          timestampMs: it.timestampMs,
        });
        edges.push({ from: q.id, to: nid });
      });
    }
  } else {
    bullets.slice(0, 8).forEach((b, idx) => {
      const id = `step_${idx + 1}`;
      nodes.push({
        id,
        label: b.text,
        group: templateId,
        x: idx * 300,
        y: 0,
        sourceSegmentId: b.segmentId,
        timestampMs: b.timestampMs,
      });
      if (idx > 0) edges.push({ from: `step_${idx}`, to: id });
    });
  }

  const dir = templateId === "mind_map" || templateId === "customer_journey" || templateId === "flowchart" ? "LR" : "TD";
  const lines = [`flowchart ${dir}`];
  for (const n of nodes) lines.push(`  ${n.id}["${safeMermaidText(n.label)}"]`);
  for (const e of edges) lines.push(`  ${e.from} --> ${e.to}`);

  return { templateId, title: cleanTitle, nodes, edges, mermaid: lines.join("\n") };
}

/**
 * Pure client-side offline/instant synthesis engine matching `PersonalTranscriptionSynthesisOutput` contract.
 * Guarantees 0ms responsiveness and full functionality in Guest / Local Offline Desktop editions.
 */
export function synthesizeLocalTranscriptFallback(params: {
  readonly sessionId: string;
  readonly title: string;
  readonly finalizedText: string;
  readonly durationMs?: number;
  readonly isLiveSnapshot?: boolean;
  readonly input?: SynthesizePersonalTranscriptionInput;
}): PersonalTranscriptionSynthesisOutput {
  const mode = params.input?.mode ?? "full_summary";
  const templateId = params.input?.templateId ?? "executive_brief";
  const canvasTemplateId = params.input?.canvasTemplateId ?? "mind_map";
  const redactPii = params.input?.redactPii ?? false;
  const locale = params.input?.locale ?? "zh-CN";
  const isZh = locale === "zh-CN";

  const segments = buildTimelineSegmentsFromFinalized({
    finalizedText: params.finalizedText,
    durationMs: params.durationMs,
    liveSegments: params.input?.liveSegments,
    redactPii,
  });

  const cacheKey = `tsyn_local_${simpleHash(`${params.sessionId}:${mode}:${templateId}:${canvasTemplateId}:${redactPii}:${segments.map((s) => s.text).join("|")}`)}`;

  if (segments.length === 0) {
    const emptyCanvas = buildClientCanvas(canvasTemplateId, params.title, [], [], [], []);
    return C.PersonalTranscriptionSynthesisOutput.parse({
      sessionId: params.sessionId,
      mode,
      engine: "deterministic",
      cacheKey,
      isLiveSnapshot: Boolean(params.isLiveSnapshot || mode === "live_pulse"),
      hasContent: false,
      templateId,
      totalDurationMs: params.durationMs ?? 0,
      oneLineDigest: isZh
        ? "暂无已定稿转写内容。完成或进行录音产出定稿段落后，将自动提炼实时脉搏与深度纪要。"
        : "No finalized transcript yet. Record or pause to generate structured insights.",
      segments: [],
      chapters: [],
      bullets: [],
      decisions: [],
      actionItems: [],
      risks: [],
      openQuestions: [],
      speakers: [],
      canvas: emptyCanvas,
      skillDeliverable: null,
      markdown: "> No finalized transcript content available yet.\n",
      actionsCsv: "\uFEFFsegment_id,timestamp,owner,action\n",
      citationCoveragePct: 100,
    });
  }

  const bullets: CitedTranscriptInsightItem[] = [];
  const decisions: CitedTranscriptInsightItem[] = [];
  const actionItems: CitedTranscriptInsightItem[] = [];
  const risks: CitedTranscriptInsightItem[] = [];
  const openQuestions: CitedTranscriptInsightItem[] = [];
  const speakerTurns = new Map<string, number>();

  for (const seg of segments) {
    speakerTurns.set(seg.speaker, (speakerTurns.get(seg.speaker) ?? 0) + 1);
    const ownerMatch = OWNER_RE.exec(seg.text);
    const owner = ownerMatch ? ownerMatch[1] : seg.speaker;
    const baseItem: CitedTranscriptInsightItem = {
      text: seg.text,
      segmentId: seg.segmentId,
      timestampMs: seg.startMs,
      owner,
      category: "bullet",
    };
    bullets.push(baseItem);
    if (DECISION_RE.test(seg.text)) {
      decisions.push({ ...baseItem, category: "decision" });
    } else if (ACTION_RE.test(seg.text)) {
      actionItems.push({ ...baseItem, category: "action" });
    }
    if (RISK_RE.test(seg.text)) {
      risks.push({ ...baseItem, category: "risk" });
    }
    if (QUESTION_RE.test(seg.text) && openQuestions.length < 4) {
      openQuestions.push({
        text: isZh ? `待确认问题：${seg.text}` : `Open question: ${seg.text}`,
        segmentId: seg.segmentId,
        timestampMs: seg.startMs,
        owner,
        category: "question",
      });
    }
  }

  for (const act of actionItems) {
    if (openQuestions.length >= 5) break;
    if (!DEADLINE_RE.test(act.text)) {
      openQuestions.push({
        text: isZh
          ? `建议追问截止时间与验收标准（@${act.owner ?? "责任人"}）：${act.text}`
          : `Clarify deadline & acceptance criteria (@${act.owner ?? "Owner"}): ${act.text}`,
        segmentId: act.segmentId,
        timestampMs: act.timestampMs,
        owner: act.owner,
        category: "question",
      });
    }
  }

  if (openQuestions.length === 0) {
    const last = segments[segments.length - 1]!;
    openQuestions.push({
      text: isZh
        ? `建议追问下一步负责人与具体时间节点：${last.text.slice(0, 68)}`
        : `Clarify next-step owner and timeline for: ${last.text.slice(0, 76)}`,
      segmentId: last.segmentId,
      timestampMs: last.startMs,
      owner: last.speaker,
      category: "question",
    });
  }

  const greetingRe = /^(?:各位好|大家好|你好|您好|早上好|下午好|晚上好|嗨|喂|hi|hello|hey|good morning|good afternoon|good evening)(?:\s+everyone|\s+team|\s+all)?$/i;
  const chapterSize = segments.length <= 4 ? 2 : segments.length <= 12 ? 3 : Math.ceil(segments.length / 5);
  const chapters: TranscriptTopicChapter[] = [];
  for (let i = 0; i < segments.length; i += chapterSize) {
    const slice = segments.slice(i, i + chapterSize);
    const first = slice[0]!;
    const last = slice[slice.length - 1]!;
    const clauses = first.text
      .split(/[，。！？,.!?;；]/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    const titleClause =
      clauses.find((c) => c.length >= 4 && !greetingRe.test(c)) ||
      clauses[0] ||
      `${isZh ? "议题" : "Topic"} ${chapters.length + 1}`;
    chapters.push({
      chapterId: `chap-${chapters.length + 1}`,
      title: titleClause.length > 26 ? `${titleClause.slice(0, 26)}…` : titleClause,
      summary: slice.slice(0, 2).map((s) => s.text).join(" ").slice(0, 140),
      startMs: first.startMs,
      endMs: Math.max(first.startMs, last.endMs),
      segmentId: first.segmentId,
      segmentCount: slice.length,
    });
  }

  const speakers = Array.from(speakerTurns.entries())
    .map(([speaker, turns]) => ({
      speaker,
      turns,
      sharePct: Math.round((turns / segments.length) * 100),
    }))
    .sort((a, b) => b.turns - a.turns);

  const totalDurationMs = Math.max(
    params.durationMs ?? 0,
    segments[segments.length - 1]?.endMs ?? 0,
  );

  const isLive = Boolean(params.isLiveSnapshot || mode === "live_pulse");
  const leadTopic = chapters[0]?.title ?? params.title;
  const oneLineDigest = isZh
    ? `${isLive ? "【实时脉搏】" : "【核心结论】"}围绕「${leadTopic}」共沉淀 ${segments.length} 段定稿原声，识别出 ${decisions.length} 项决策、${actionItems.length} 项行动待办与 ${risks.length} 项风险痛点。`
    : `${isLive ? "[Live Pulse]" : "[Executive Digest]"} Synthesized ${segments.length} segments around "${leadTopic}" (${decisions.length} decisions, ${actionItems.length} actions, ${risks.length} risks).`;

  const canvas = buildClientCanvas(canvasTemplateId, params.title, bullets, decisions, actionItems, risks);

  const mdLines = [
    "---",
    `title: ${params.title}`,
    `sessionId: ${params.sessionId}`,
    `template: ${templateId}`,
    "---",
    "",
    `# ${params.title}`,
    "",
    `> ${oneLineDigest}`,
    "",
    isZh ? "## 核心要点" : "## Key Points",
    ...bullets.slice(0, 10).map((b) => `- ${formatTranscriptTimestamp(b.timestampMs)} (${b.owner ?? "Speaker"}): ${b.text}`),
  ];
  if (decisions.length > 0) {
    mdLines.push("", isZh ? "## 关键决策" : "## Decisions");
    for (const d of decisions) mdLines.push(`- ${formatTranscriptTimestamp(d.timestampMs)} ${d.text}`);
  }
  if (actionItems.length > 0) {
    mdLines.push("", isZh ? "## 行动待办" : "## Action Items");
    for (const a of actionItems) mdLines.push(`- [ ] ${formatTranscriptTimestamp(a.timestampMs)} (@${a.owner ?? "Owner"}) ${a.text}`);
  }
  if (risks.length > 0) {
    mdLines.push("", isZh ? "## 风险与痛点" : "## Risks & Pain Points");
    for (const r of risks) mdLines.push(`- ${formatTranscriptTimestamp(r.timestampMs)} ${r.text}`);
  }
  mdLines.push("", `## Canvas (${canvas.templateId})`, "```mermaid", canvas.mermaid, "```");

  const csvRows = ["segment_id,timestamp,owner,action"];
  for (const a of actionItems) {
    const safeCell = (v: string) => {
      const guarded = /^[=+\-@]/.test(v) ? `'${v}` : v;
      return /[",\n\r]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
    };
    csvRows.push(
      [a.segmentId, formatTranscriptTimestamp(a.timestampMs), a.owner ?? "Unassigned", a.text]
        .map(safeCell)
        .join(","),
    );
  }

  let skillDeliverable: TranscriptSkillDeliverable | null = null;
  if (mode === "skill_brief" || params.input?.skillId) {
    const skillId = params.input?.skillId ?? "transcript-skill";
    const skillName = params.input?.skillName ?? (isZh ? "智能技能提炼" : "Skill Synthesis");
    const skillMd = [
      `# ${skillName} · ${params.title}`,
      "",
      `> ${oneLineDigest}`,
      "",
      isZh ? "## 结构化提炼成果" : "## Structured Deliverable",
      ...bullets.slice(0, 8).map((b) => `- ${formatTranscriptTimestamp(b.timestampMs)} ${b.text}`),
      ...(actionItems.length > 0
        ? ["", isZh ? "## 下一步行动" : "## Next Actions", ...actionItems.map((a) => `- [ ] ${formatTranscriptTimestamp(a.timestampMs)} (@${a.owner ?? "Owner"}) ${a.text}`)]
        : []),
    ].join("\n");
    skillDeliverable = {
      skillId,
      skillName,
      title: `${skillName} · ${params.title}`,
      markdown: `${skillMd}\n`,
      highlights: (decisions.length > 0 ? decisions : bullets).slice(0, 4),
      invocationHash: simpleHash(`${skillId}:${cacheKey}`),
      redactedPii: redactPii,
    };
  }

  return C.PersonalTranscriptionSynthesisOutput.parse({
    sessionId: params.sessionId,
    mode,
    engine: "deterministic",
    cacheKey,
    isLiveSnapshot: isLive,
    hasContent: true,
    templateId,
    totalDurationMs,
    oneLineDigest,
    segments,
    chapters,
    bullets,
    decisions,
    actionItems,
    risks,
    openQuestions,
    speakers,
    canvas,
    skillDeliverable,
    markdown: `${mdLines.join("\n")}\n`,
    actionsCsv: `\uFEFF${csvRows.join("\n")}\n`,
    citationCoveragePct: 100,
  });
}
