"use client";

import * as React from "react";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  BrainCircuit,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HelpCircle,
  LayoutGrid,
  MessageSquarePlus,
  Quote,
  RefreshCw,
  Sparkles,
  Wand2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";
import type { LinkedTranscriptBoard } from "@/lib/transcript-whiteboard-bridge";
import {
  TranscriptFollowUpAndQaPanel,
  TranscriptPyramidBriefCard,
  TranscriptRoiAndGovernanceBar,
} from "@/components/rec/transcript-executive-copilot-cards";
import {
  formatTranscriptTimestamp,
  synthesizeLocalTranscriptFallback,
  type PersonalTranscriptionSegment,
  type PersonalTranscriptionSynthesisOutput,
  type TranscriptCanvasTemplateId,
  type TranscriptSkillDeliverable,
  type TranscriptSummaryTemplateId,
} from "@/lib/transcript-local-synthesis";

export type SynthesisStudioTab = "pulse" | "summary" | "skills" | "canvas";

export type SummaryTemplateKey = TranscriptSummaryTemplateId;
export type CanvasTemplateKey = TranscriptCanvasTemplateId;

export interface SynthesisSkillOption {
  skillId: string;
  name: string;
  description: string;
  orgId: string;
  tags: string[];
  enabled: boolean;
  recommendedScore?: number;
  mountableInChat?: boolean;
}

const SUMMARY_TEMPLATE_META: ReadonlyArray<{
  readonly id: SummaryTemplateKey;
  readonly label: string;
  readonly labelZh: string;
}> = [
  { id: "executive_brief", label: "Executive Brief", labelZh: "高管摘要" },
  { id: "action_items", label: "Action Items", labelZh: "行动待办" },
  { id: "decision_log", label: "Decision Log", labelZh: "决策日志" },
  { id: "interview_insights", label: "Interview Insights", labelZh: "访谈洞察" },
  { id: "workshop_synthesis", label: "Workshop Synthesis", labelZh: "工作坊共创综合" },
  { id: "bilingual_summary", label: "Bilingual", labelZh: "中英双语摘要" },
];

const CANVAS_TEMPLATE_META: ReadonlyArray<{
  readonly id: CanvasTemplateKey;
  readonly label: string;
  readonly labelZh: string;
  readonly desc: string;
  readonly descZh: string;
}> = [
  { id: "mind_map", label: "Mind Map", labelZh: "思维导图", desc: "Topic branches radiating from session core", descZh: "围绕核心议题发散的主题分支" },
  { id: "affinity_diagram", label: "Affinity Diagram", labelZh: "亲和图聚类", desc: "Cluster decisions, actions & risks", descZh: "自动聚类决策、行动与风险项" },
  { id: "swot", label: "SWOT Matrix", labelZh: "SWOT 战略矩阵", desc: "4-quadrant strategic assessment", descZh: "优势、劣势、机会与威胁四象限评估" },
  { id: "customer_journey", label: "Customer Journey", labelZh: "用户旅程地图", desc: "Sequential experience & friction stages", descZh: "按阶段梳理体验节点与摩擦痛点" },
  { id: "action_board", label: "Action Board", labelZh: "行动看板", desc: "Owner-assigned Kanban execution cards", descZh: "带责任人的可执行看板卡片" },
  { id: "flowchart", label: "Flowchart", labelZh: "业务流程图", desc: "Process & decision sequence flow", descZh: "关键流程与决策分叉路径图" },
];

/** Multi-org tenant-isolated WorkspaceX Skill filter for Transcript Synthesis Studio. */
export function filterSynthesisSkills(
  catalog: readonly SynthesisSkillOption[],
  options: { orgId: string; query?: string },
): SynthesisSkillOption[] {
  const q = options.query?.trim().toLowerCase() ?? "";
  const out: SynthesisSkillOption[] = [];
  for (const s of catalog) {
    if (!s.enabled) continue;
    if (s.orgId !== "platform" && s.orgId !== options.orgId) continue;
    if (q) {
      const hay = `${s.name} ${s.description} ${s.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(s);
  }
  return out;
}

export interface TranscriptSynthesisStudioProps {
  orgId: string;
  locale?: "zh-CN" | "en-US" | string;
  sessionId?: string;
  sessionToken?: string | null;
  title: string;
  finalizedText: string;
  durationMs?: number;
  liveSegments?: readonly PersonalTranscriptionSegment[];
  synthesis?: PersonalTranscriptionSynthesisOutput | null;
  synthesizing?: boolean;
  enableLivePulse?: boolean;
  isRecording?: boolean;
  autoPulseEnabled?: boolean;
  onToggleAutoPulse?: () => void;
  onRefreshSynthesis?: () => void;
  initialSummaryTemplate?: SummaryTemplateKey;
  initialCanvasTemplate?: CanvasTemplateKey;
  onSummaryTemplateChange?: (templateId: SummaryTemplateKey) => void;
  onCanvasTemplateChange?: (templateId: CanvasTemplateKey) => void;
  skills: SynthesisSkillOption[];
  skillsLoading?: boolean;
  skillDeliverable?: TranscriptSkillDeliverable | null;
  runningSkillId?: string | null;
  openingChatSkillId?: string | null;
  onJumpToTimestamp?: (timestampMs: number) => void;
  onRunSkill: (skillId: string, options: { redactPii: boolean }) => void;
  onOpenSkillInChat?: (skillId: string, options: { redactPii: boolean }) => void;
  onCreateCanvas: (templateId: CanvasTemplateKey, mermaid: string) => void;
  creatingCanvas?: boolean;
  linkedBoards?: readonly LinkedTranscriptBoard[];
  askingQuestion?: boolean;
  onAskQuestion?: (question: string) => void;
  onExportMarkdown?: (markdown: string) => void;
  onExportActionsCsv?: (csv: string) => void;
}

function groupBadgeTone(group: string): "neutral" | "success" | "warning" | "danger" {
  if (group === "decisions" || group === "q_s") return "success";
  if (group === "actions" || group === "q_o") return "warning";
  if (group === "risks" || group === "q_w" || group === "q_t") return "danger";
  return "neutral";
}

/**
 * Post-Transcript & Live Pulse Intelligence Studio:
 * Live Pulse (optional 4th tab in live workspace), Smart Summary, Run WorkspaceX Skills & Canvas Whiteboard Bridge.
 */
export function TranscriptSynthesisStudio(props: TranscriptSynthesisStudioProps) {
  const i18n = useI18n();
  const isZh = props.locale
    ? props.locale === "zh-CN"
    : i18n.hasProvider
      ? i18n.locale === "zh-CN"
      : false;

  const [activeTab, setActiveTab] = useState<SynthesisStudioTab>(() =>
    props.enableLivePulse && props.isRecording ? "pulse" : "summary",
  );
  const [summaryTemplate, setSummaryTemplate] = useState<SummaryTemplateKey>(
    props.initialSummaryTemplate ?? "executive_brief",
  );
  const [canvasTemplate, setCanvasTemplate] = useState<CanvasTemplateKey>(
    props.initialCanvasTemplate ?? "mind_map",
  );
  const [showMermaidCode, setShowMermaidCode] = useState(false);
  const [skillQuery, setSkillQuery] = useState("");
  const [redactPii, setRedactPii] = useState(false);
  const [distilling, setDistilling] = useState(false);
  const [distilledCount, setDistilledCount] = useState<number | null>(null);
  const [copiedDeliverable, setCopiedDeliverable] = useState(false);
  const [showVerbatimQuotes, setShowVerbatimQuotes] = useState(false);
  const [selectedOwnerFilter, setSelectedOwnerFilter] = useState<string>("all");
  const [localQuestion, setLocalQuestion] = useState<string>("");

  const wasRecordingRef = React.useRef(Boolean(props.isRecording));
  React.useEffect(() => {
    if (props.enableLivePulse && props.isRecording && !wasRecordingRef.current) {
      setActiveTab("pulse");
    }
    wasRecordingRef.current = Boolean(props.isRecording);
  }, [props.enableLivePulse, props.isRecording]);

  const computedFallback = useMemo(
    () =>
      synthesizeLocalTranscriptFallback({
        sessionId: props.sessionId ?? "local-session",
        title: props.title,
        finalizedText: props.finalizedText,
        durationMs: props.durationMs,
        isLiveSnapshot: props.isRecording,
        input: {
          mode: activeTab === "pulse" ? "live_pulse" : "full_summary",
          templateId: summaryTemplate,
          canvasTemplateId: canvasTemplate,
          redactPii,
          locale: isZh ? "zh-CN" : "en-US",
          ...(localQuestion ? { question: localQuestion } : {}),
          liveSegments: props.liveSegments ? [...props.liveSegments] : undefined,
        },
      }),
    [
      props.sessionId,
      props.title,
      props.finalizedText,
      props.durationMs,
      props.isRecording,
      props.liveSegments,
      activeTab,
      summaryTemplate,
      canvasTemplate,
      redactPii,
      localQuestion,
      isZh,
    ],
  );

  const baseActiveSynthesis =
    props.synthesis &&
    props.synthesis.templateId === summaryTemplate &&
    props.synthesis.canvas.templateId === canvasTemplate &&
    props.synthesis.hasContent === computedFallback.hasContent
      ? props.synthesis
      : computedFallback;

  const activeSynthesis = useMemo(
    () =>
      localQuestion && !baseActiveSynthesis.qaAnswer && computedFallback.qaAnswer
        ? { ...baseActiveSynthesis, qaAnswer: computedFallback.qaAnswer }
        : baseActiveSynthesis,
    [localQuestion, baseActiveSynthesis, computedFallback.qaAnswer],
  );

  const hasText = activeSynthesis.hasContent;

  const visibleSkills = useMemo(
    () => filterSynthesisSkills(props.skills, { orgId: props.orgId, query: skillQuery }),
    [props.skills, props.orgId, skillQuery],
  );

  const activeDeliverable = props.skillDeliverable ?? activeSynthesis.skillDeliverable;

  const tabDefinitions = useMemo(() => {
    const base: Array<{ readonly id: SynthesisStudioTab; readonly label: string }> = [
      { id: "summary", label: isZh ? "智能摘要" : "Summary" },
      { id: "skills", label: isZh ? "调用技能" : "Run Skills" },
      { id: "canvas", label: isZh ? "画布模板" : "Canvas Templates" },
    ];
    if (!props.enableLivePulse) return base;
    return [
      { id: "pulse" as const, label: isZh ? "实时脉搏" : "Live Pulse" },
      ...base,
    ];
  }, [props.enableLivePulse, isZh]);

  function selectSummaryTemplate(next: SummaryTemplateKey) {
    setSummaryTemplate(next);
    props.onSummaryTemplateChange?.(next);
  }

  function selectCanvasTemplate(next: CanvasTemplateKey) {
    setCanvasTemplate(next);
    props.onCanvasTemplateChange?.(next);
  }

  const structuredBrainPayload = useMemo(() => {
    if (!hasText) return "";
    const parts: string[] = [
      activeSynthesis.executiveBrief.governingThought || activeSynthesis.oneLineDigest,
    ];
    if (activeSynthesis.executiveBrief.situation) {
      parts.push(`S: ${activeSynthesis.executiveBrief.situation}`);
    }
    if (activeSynthesis.executiveBrief.complication) {
      parts.push(`C: ${activeSynthesis.executiveBrief.complication}`);
    }
    if (activeSynthesis.executiveBrief.resolution) {
      parts.push(`R: ${activeSynthesis.executiveBrief.resolution}`);
    }
    for (const d of activeSynthesis.decisions.slice(0, 5)) {
      parts.push(`[${d.priority ?? "P1"}] ${formatTranscriptTimestamp(d.timestampMs)} ${d.text}`);
    }
    for (const a of activeSynthesis.actionItems.slice(0, 5)) {
      parts.push(
        `[${a.priority ?? "P1"}] ${formatTranscriptTimestamp(a.timestampMs)} @${a.owner ?? "Owner"}${a.dueWindow ? ` (${a.dueWindow})` : ""}: ${a.text}`,
      );
    }
    for (const r of activeSynthesis.risks.slice(0, 4)) {
      parts.push(`[${(r.raidCategory ?? "risk").toUpperCase()}] ${formatTranscriptTimestamp(r.timestampMs)} ${r.text}`);
    }
    for (const h of activeSynthesis.hmwQuestions.slice(0, 3)) {
      parts.push(`${formatTranscriptTimestamp(h.timestampMs)} ${h.text}`);
    }
    if (parts.length <= 1) {
      for (const b of activeSynthesis.bullets.slice(0, 4)) {
        parts.push(`${formatTranscriptTimestamp(b.timestampMs)} ${b.text}`);
      }
    }
    return parts.join("\n");
  }, [hasText, activeSynthesis]);

  const distinctOwners = useMemo(() => {
    const set = new Set<string>();
    for (const a of activeSynthesis.actionItems) {
      if (a.owner && a.owner !== "Speaker") set.add(a.owner);
    }
    for (const d of activeSynthesis.decisions) {
      if (d.owner && d.owner !== "Speaker") set.add(d.owner);
    }
    return Array.from(set);
  }, [activeSynthesis.actionItems, activeSynthesis.decisions]);

  React.useEffect(() => {
    function handleAltTab(event: KeyboardEvent) {
      if (!event.altKey || event.metaKey || event.ctrlKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      const idx = Number(event.key) - 1;
      if (idx >= 0 && idx < tabDefinitions.length) {
        event.preventDefault();
        setActiveTab(tabDefinitions[idx]!.id);
      }
    }
    window.addEventListener("keydown", handleAltTab);
    return () => window.removeEventListener("keydown", handleAltTab);
  }, [tabDefinitions]);

  return (
    <section
      data-testid="rec-synthesis-studio"
      aria-label={isZh ? "转写智能提炼工作台" : "Transcript Synthesis Studio"}
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-sm sm:p-5"
    >
      <header className="flex flex-col gap-3 border-b border-border pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles aria-hidden className="size-4 shrink-0 text-primary" />
              <h2 className="text-16 font-semibold text-foreground">
                {isZh ? "转写智能提炼工作台" : "Transcript Synthesis Studio"}
              </h2>
              {props.isRecording && (
                <Badge tone="warning">
                  {isZh ? "实时增量中" : "Live Sync"}
                </Badge>
              )}
              {activeSynthesis.engine === "llm" && (
                <Badge tone="success">AI</Badge>
              )}
            </div>
            <p className="mt-1 text-12 text-muted-foreground">
              {isZh
                ? "仅基于已确认定稿文本提炼摘要、生成可编辑白板画布或调用组织技能（自动排除临时流式字）。"
                : "Synthesizes confirmed transcript only—excluding unfinalized interim words—into summaries, Canvas boards, and Skills."}
            </p>
          </div>
          {props.onRefreshSynthesis && hasText && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="rec-pulse-refresh"
              disabled={Boolean(props.synthesizing)}
              onClick={props.onRefreshSynthesis}
            >
              <RefreshCw aria-hidden className={`size-3.5 ${props.synthesizing ? "motion-safe:animate-spin" : ""}`} />
              {isZh ? "立即提炼" : "Refresh"}
            </Button>
          )}
        </div>

        <nav
          role="tablist"
          aria-label={isZh ? "转写提炼模式" : "Synthesis studio modes"}
          className="flex flex-wrap items-center gap-1.5"
        >
          {tabDefinitions.map((tab) => (
            <Button
              key={tab.id}
              type="button"
              role="tab"
              size="sm"
              variant={activeTab === tab.id ? "primary" : "secondary"}
              aria-selected={activeTab === tab.id}
              data-testid={`rec-synthesis-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </nav>
      </header>

      {!hasText ? (
        <div
          data-testid="rec-synthesis-empty"
          className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-8 text-center"
        >
          <Activity aria-hidden className="size-6 text-muted-foreground" />
          <p className="text-13 text-muted-foreground">
            {isZh
              ? "暂无定稿转写内容。开始录音产出定稿句或完成校对后，即可实时追踪议题、生成画布看板或调用技能。"
              : "No finalized transcript yet. Finish or pause recording to summarize, run Skills, or build a Canvas board."}
          </p>
        </div>
      ) : (
        <>
          <TranscriptRoiAndGovernanceBar synthesis={activeSynthesis} isZh={isZh} />

          {activeTab === "pulse" && (
            <div data-testid="rec-pulse-panel" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
                <span className="text-12 text-muted-foreground">
                  {isZh
                    ? `已跟踪 ${activeSynthesis.segments.length} 段定稿原声 · 引用覆盖率 ${activeSynthesis.citationCoveragePct}%`
                    : `Tracking ${activeSynthesis.segments.length} confirmed segments · ${activeSynthesis.citationCoveragePct}% cited`}
                </span>
                {props.onToggleAutoPulse && (
                  <Button
                    type="button"
                    size="xs"
                    variant={props.autoPulseEnabled ? "primary" : "outline"}
                    data-testid="rec-pulse-auto-toggle"
                    onClick={props.onToggleAutoPulse}
                  >
                    {props.autoPulseEnabled
                      ? isZh ? "自动脉搏已开启" : "Auto Pulse On"
                      : isZh ? "自动脉搏已暂停" : "Auto Pulse Off"}
                  </Button>
                )}
              </div>

              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-12 font-medium text-foreground">{activeSynthesis.oneLineDigest}</p>
              </div>

              {activeSynthesis.chapters.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-12 font-semibold text-muted-foreground">
                    {isZh ? "实时议题时间线" : "Live Topic Chapters"}
                  </h3>
                  <ul data-testid="rec-pulse-chapters" className="flex flex-col gap-2">
                    {activeSynthesis.chapters.map((chap) => (
                      <li
                        key={chap.chapterId}
                        className="flex items-start gap-2 rounded-lg border border-border bg-background p-2.5 text-12"
                      >
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          onClick={() => props.onJumpToTimestamp?.(chap.startMs)}
                          className="shrink-0 font-mono"
                        >
                          {formatTranscriptTimestamp(chap.startMs)}
                        </Button>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-foreground">{`${isZh ? "议题" : "Topic"} · ${chap.title}`}</p>
                          <p className="mt-0.5 text-12 text-muted-foreground">{`${isZh ? "要点：" : "Notes: "}${chap.summary}`}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(activeSynthesis.decisions.length > 0 || activeSynthesis.actionItems.length > 0) && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-12 font-semibold text-muted-foreground">
                    {isZh ? "实时捕捉的决策与行动项" : "Captured Decisions & Action Items"}
                  </h3>
                  <ul data-testid="rec-pulse-actions" className="flex flex-col gap-2">
                    {activeSynthesis.decisions.map((d, idx) => (
                      <li key={`dec-${idx}`} className="flex items-start gap-2 rounded-lg border border-border bg-background p-2.5 text-12">
                        <Badge tone="success">{isZh ? "决策" : "Decision"}</Badge>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => props.onJumpToTimestamp?.(d.timestampMs)}
                          className="shrink-0 font-mono"
                        >
                          {formatTranscriptTimestamp(d.timestampMs)}
                        </Button>
                        <span className="min-w-0 flex-1 text-foreground">
                          {`${d.owner ?? "Speaker"}: ${d.text}`}
                        </span>
                      </li>
                    ))}
                    {activeSynthesis.actionItems.map((a, idx) => (
                      <li key={`act-${idx}`} className="flex items-start gap-2 rounded-lg border border-border bg-background p-2.5 text-12">
                        <Badge tone="warning">{a.owner ? `@${a.owner}` : isZh ? "待办" : "Action"}</Badge>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => props.onJumpToTimestamp?.(a.timestampMs)}
                          className="shrink-0 font-mono"
                        >
                          {formatTranscriptTimestamp(a.timestampMs)}
                        </Button>
                        <span className="min-w-0 flex-1 text-foreground">
                          {`${a.owner ?? "Speaker"}: ${a.text}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeSynthesis.openQuestions.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-1.5 text-12 font-semibold text-muted-foreground">
                    <HelpCircle aria-hidden className="size-3.5 text-primary" />
                    {isZh ? "建议追问与待澄清提示" : "Suggested Follow-up Prompts"}
                  </h3>
                  <ul data-testid="rec-pulse-questions" className="flex flex-col gap-2">
                    {activeSynthesis.openQuestions.map((q, idx) => (
                      <li key={`q-${idx}`} className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-2.5 text-12">
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          onClick={() => props.onJumpToTimestamp?.(q.timestampMs)}
                          className="shrink-0 font-mono"
                        >
                          {formatTranscriptTimestamp(q.timestampMs)}
                        </Button>
                        <span className="min-w-0 flex-1 text-foreground">{q.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {activeTab === "summary" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5">
                {SUMMARY_TEMPLATE_META.map((tpl) => (
                  <Button
                    key={tpl.id}
                    type="button"
                    size="xs"
                    variant={summaryTemplate === tpl.id ? "primary" : "outline"}
                    onClick={() => selectSummaryTemplate(tpl.id)}
                  >
                    {isZh ? tpl.labelZh : tpl.label}
                  </Button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p data-testid="active-summary-template" className="text-12 text-muted-foreground">
                  {isZh
                    ? `当前模板：${summaryTemplate} · 引用 ${activeSynthesis.segments.length} 段原声锚点`
                    : `Active template: ${summaryTemplate} · ${activeSynthesis.segments.length} cited segments`}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="synthesis-distill-to-brain"
                    disabled={distilling}
                    onClick={() => {
                      setDistilling(true);
                      void distillModuleInsightsToBrain({
                        sourceKind: "transcript",
                        sourceRef: props.sessionId ?? `rec-${props.title}`,
                        sourceTitle: props.title,
                        text: structuredBrainPayload || props.finalizedText,
                        sessionToken: props.sessionToken,
                      })
                        .then((res) => {
                          if (res.ok) setDistilledCount(res.claimsWritten);
                        })
                        .finally(() => setDistilling(false));
                    }}
                  >
                    <BrainCircuit aria-hidden className="size-3.5" />
                    {distilling
                      ? isZh ? "沉淀中…" : "Saving…"
                      : distilledCount !== null
                        ? isZh ? `已沉淀 ${distilledCount} 条至大脑` : `Saved ${distilledCount} to Brain`
                        : isZh ? "沉淀结论至大脑" : "Save to Brain"}
                  </Button>
              {props.onExportActionsCsv && (activeSynthesis.actionItems.length > 0 || activeSynthesis.risks.length > 0) && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="rec-export-actions-csv"
                      onClick={() => props.onExportActionsCsv?.(activeSynthesis.actionsCsv)}
                    >
                      <FileSpreadsheet aria-hidden className="size-3.5" />
                      {isZh ? "导出 RAID/待办 CSV" : "RAID & Actions CSV"}
                    </Button>
                  )}
                  {props.onExportMarkdown && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="rec-export-summary-md"
                      onClick={() => props.onExportMarkdown?.(activeSynthesis.markdown)}
                    >
                      <Download aria-hidden className="size-3.5" />
                      {isZh ? "导出高管备忘录 .md" : "Export Markdown"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant={showVerbatimQuotes ? "primary" : "outline"}
                    data-testid="rec-toggle-verbatim"
                    onClick={() => setShowVerbatimQuotes((prev) => !prev)}
                  >
                    <Quote aria-hidden className="size-3.5" />
                    {showVerbatimQuotes
                      ? isZh ? "收起原话引文" : "Hide Verbatim"
                      : isZh ? "核验原话引文" : "Verify Quotes"}
                  </Button>
                </div>
              </div>

              <TranscriptPyramidBriefCard
                synthesis={activeSynthesis}
                isZh={isZh}
                onJumpToTimestamp={props.onJumpToTimestamp}
              />

              <TranscriptFollowUpAndQaPanel
                synthesis={activeSynthesis}
                isZh={isZh}
                asking={props.askingQuestion}
                onAskQuestion={(q) => {
                  setLocalQuestion(q);
                  props.onAskQuestion?.(q);
                }}
                onJumpToTimestamp={props.onJumpToTimestamp}
              />

              <div
                data-testid="rec-summary-digest"
                className="rounded-lg border border-border bg-muted/40 p-3 text-12 leading-5 text-foreground"
              >
                {activeSynthesis.oneLineDigest}
              </div>

              {(activeSynthesis.speakers.length > 1 || distinctOwners.length > 1) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {activeSynthesis.speakers.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeSynthesis.speakers.map((sp) => (
                        <Badge key={sp.speaker} tone="neutral">
                          {sp.speaker} · {sp.sharePct}%
                        </Badge>
                      ))}
                    </div>
                  )}
                  {distinctOwners.length > 1 && (
                    <div data-testid="rec-owner-filter-bar" className="flex flex-wrap items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant={selectedOwnerFilter === "all" ? "secondary" : "ghost"}
                        data-testid="rec-owner-filter-all"
                        onClick={() => setSelectedOwnerFilter("all")}
                      >
                        {isZh ? "全部责任人" : "All Owners"}
                      </Button>
                      {distinctOwners.slice(0, 5).map((owner) => (
                        <Button
                          key={owner}
                          type="button"
                          size="xs"
                          variant={selectedOwnerFilter === owner ? "secondary" : "ghost"}
                          onClick={() =>
                            setSelectedOwnerFilter((cur) => (cur === owner ? "all" : owner))
                          }
                        >
                          {`@${owner}`}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <ul data-testid="summary-bullets" className="flex max-h-96 flex-col gap-2 overflow-y-auto pr-1">
                {(() => {
                  const decisionMap = new Map(activeSynthesis.decisions.map((d) => [d.segmentId, d]));
                  const actionMap = new Map(activeSynthesis.actionItems.map((a) => [a.segmentId, a]));
                  const riskMap = new Map(activeSynthesis.risks.map((r) => [r.segmentId, r]));
                  const baseItems =
                    summaryTemplate === "action_items" && activeSynthesis.actionItems.length > 0
                      ? activeSynthesis.actionItems
                      : summaryTemplate === "decision_log" && activeSynthesis.decisions.length > 0
                        ? activeSynthesis.decisions
                        : summaryTemplate === "interview_insights" && activeSynthesis.risks.length > 0
                          ? [...activeSynthesis.risks, ...activeSynthesis.bullets.filter((b) => !riskMap.has(b.segmentId))]
                          : activeSynthesis.bullets;

                  const items =
                    selectedOwnerFilter === "all"
                      ? baseItems
                      : baseItems.filter((it) => it.owner === selectedOwnerFilter);

                  return items.slice(0, 14).map((seg, idx) => {
                    const decItem = decisionMap.get(seg.segmentId);
                    const actItem = actionMap.get(seg.segmentId);
                    const riskItem = riskMap.get(seg.segmentId);
                    const priority = actItem?.priority ?? decItem?.priority ?? riskItem?.priority ?? seg.priority;
                    const dueWindow = actItem?.dueWindow ?? seg.dueWindow;
                    const raidCat = riskItem?.raidCategory ?? seg.raidCategory;

                    return (
                      <li
                        key={`${seg.segmentId}-${idx}`}
                        className="flex flex-col gap-1.5 rounded-lg border border-border bg-background p-3 text-12"
                      >
                        <div className="flex items-start gap-2">
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            onClick={() => props.onJumpToTimestamp?.(seg.timestampMs)}
                            className="shrink-0 font-mono"
                          >
                            {formatTranscriptTimestamp(seg.timestampMs)}
                          </Button>
                          <p className="min-w-0 flex-1 text-foreground">
                            <span className="mr-1.5 inline-flex flex-wrap items-center gap-1 align-middle">
                              {priority && (
                                <Badge tone={priority === "P0" ? "danger" : priority === "P1" ? "warning" : "neutral"}>
                                  {priority}
                                </Badge>
                              )}
                              {decItem && <Badge tone="success">{isZh ? "决策" : "Decision"}</Badge>}
                              {actItem && (
                                <Badge tone="warning">
                                  {actItem.owner ? `@${actItem.owner}` : isZh ? "待办" : "Action"}
                                </Badge>
                              )}
                              {dueWindow && (
                                <Badge tone="neutral">{`${isZh ? "截止 " : "Due "}${dueWindow}`}</Badge>
                              )}
                              {riskItem && (
                                <Badge tone="danger">
                                  {raidCat
                                    ? raidCat.toUpperCase()
                                    : isZh
                                      ? "痛点"
                                      : "Risk"}
                                </Badge>
                              )}
                            </span>
                            <span>{`${seg.owner ?? "Speaker"}: ${seg.text}`}</span>
                          </p>
                        </div>
                        {showVerbatimQuotes && seg.verbatimQuote && (
                          <p
                            data-testid={`rec-verbatim-quote-${idx}`}
                            className="ml-14 rounded border-l-2 border-primary/50 bg-muted/30 px-2.5 py-1 text-11 text-muted-foreground"
                          >
                            {`${isZh ? "原话核验：" : "Verbatim Proof: "}「${seg.verbatimQuote}」`}
                          </p>
                        )}
                      </li>
                    );
                  });
                })()}
              </ul>
            </div>
          )}

          {activeTab === "skills" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Input
                  aria-label={isZh ? "搜索技能" : "Search skills"}
                  type="search"
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                  placeholder={isZh ? "搜索 WorkspaceX 技能…" : "Search WorkspaceX Skills..."}
                  className="h-9 min-w-44 flex-1 text-12"
                />
                <label className="flex cursor-pointer items-center gap-2 text-12 text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={redactPii}
                    onChange={(e) => setRedactPii(e.target.checked)}
                    className="rounded-sm border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  {isZh ? "调用技能前自动脱敏 PII" : "Redact PII before invoking Skill"}
                </label>
              </div>

              {props.skillsLoading ? (
                <div data-testid="rec-skills-loading" className="flex flex-col gap-2 motion-safe:animate-pulse">
                  <div className="h-16 rounded-lg bg-muted" />
                  <div className="h-16 rounded-lg bg-muted" />
                </div>
              ) : visibleSkills.length === 0 ? (
                <div
                  data-testid="rec-skills-empty"
                  className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center"
                >
                  <Wand2 aria-hidden className="size-5 text-muted-foreground" />
                  <p className="text-12 text-muted-foreground">
                    {skillQuery.trim()
                      ? isZh ? "没有匹配的技能，请尝试更换搜索词。" : "No matching Skills found."
                      : isZh
                        ? "当前组织暂无已启用的技能。前往技能中心启用或创建技能后，可在此一键提炼或带入对话。"
                        : "No enabled Skills in this organization yet. Open Skill Center to enable or author Skills."}
                  </p>
                  <Button asChild size="xs" variant="outline">
                    <Link href="/skill">{isZh ? "前往技能中心" : "Open Skill Center"}</Link>
                  </Button>
                </div>
              ) : (
                <ul className="grid grid-cols-1 gap-2.5">
                  {visibleSkills.slice(0, 12).map((sk) => (
                    <li
                      key={sk.skillId}
                      className="flex flex-col justify-between gap-2.5 rounded-lg border border-border bg-background p-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-13 font-medium text-foreground">{sk.name}</p>
                          {(sk.recommendedScore ?? 0) > 0 && (
                            <Badge tone="success">{isZh ? "智能推荐" : "Recommended"}</Badge>
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-12 text-muted-foreground">{sk.description}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="primary"
                          data-testid={`run-skill-${sk.skillId}`}
                          disabled={props.runningSkillId === sk.skillId}
                          onClick={() => props.onRunSkill(sk.skillId, { redactPii })}
                        >
                          {props.runningSkillId === sk.skillId
                            ? isZh ? "生成中…" : "Running…"
                            : isZh ? "运行技能" : "Run Skill"}
                        </Button>
                        {props.onOpenSkillInChat && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            data-testid={`chat-skill-${sk.skillId}`}
                            disabled={props.openingChatSkillId === sk.skillId}
                            onClick={() => props.onOpenSkillInChat?.(sk.skillId, { redactPii })}
                          >
                            <MessageSquarePlus aria-hidden className="size-3.5" />
                            {props.openingChatSkillId === sk.skillId
                              ? isZh ? "跳转中…" : "Opening…"
                              : isZh ? "进对话深加工" : "In Chat"}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {activeDeliverable && (
                <div
                  data-testid="rec-skill-deliverable"
                  className="flex flex-col gap-2.5 rounded-lg border border-primary/40 bg-muted/30 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="success">{activeDeliverable.skillName}</Badge>
                      {activeDeliverable.redactedPii && (
                        <Badge tone="neutral">{isZh ? "已脱敏" : "PII Redacted"}</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          void navigator.clipboard?.writeText(activeDeliverable.markdown).then(() => {
                            setCopiedDeliverable(true);
                            window.setTimeout(() => setCopiedDeliverable(false), 1500);
                          });
                        }}
                      >
                        {copiedDeliverable ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
                        {copiedDeliverable ? (isZh ? "已复制" : "Copied") : (isZh ? "复制结果" : "Copy")}
                      </Button>
                      {props.onExportMarkdown && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => props.onExportMarkdown?.(activeDeliverable.markdown)}
                        >
                          <Download aria-hidden className="size-3.5" />
                          .md
                        </Button>
                      )}
                    </div>
                  </div>
                  <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3 font-sans text-12 leading-5 text-foreground">
                    {activeDeliverable.markdown}
                  </pre>
                </div>
              )}
            </div>
          )}

          {activeTab === "canvas" && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {CANVAS_TEMPLATE_META.map((tpl) => (
                  <Button
                    key={tpl.id}
                    type="button"
                    variant={canvasTemplate === tpl.id ? "secondary" : "outline"}
                    data-testid={`canvas-tpl-${tpl.id}`}
                    onClick={() => selectCanvasTemplate(tpl.id)}
                    className={`flex h-auto flex-col items-start justify-start gap-0.5 p-2.5 text-left whitespace-normal ${
                      canvasTemplate === tpl.id ? "border border-primary ring-1 ring-primary" : ""
                    }`}
                  >
                    <span className="text-12 font-semibold text-foreground">
                      {isZh ? tpl.labelZh : tpl.label}
                    </span>
                    <span className="text-11 text-muted-foreground">
                      {isZh ? tpl.descZh : tpl.desc}
                    </span>
                  </Button>
                ))}
              </div>

              <div
                data-testid="rec-canvas-visual-preview"
                className="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/30 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-12 font-medium text-foreground">
                    <LayoutGrid aria-hidden className="size-3.5 text-primary" />
                    {isZh
                      ? `可视化画布预览（${activeSynthesis.canvas.nodes.length} 张便签 · ${activeSynthesis.canvas.edges.length} 条连线）`
                      : `Visual Board Preview (${activeSynthesis.canvas.nodes.length} cards · ${activeSynthesis.canvas.edges.length} links)`}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setShowMermaidCode((v) => !v)}
                  >
                    {showMermaidCode
                      ? isZh ? "收起 Mermaid 源码" : "Hide Mermaid"
                      : isZh ? "查看 Mermaid 源码" : "View Mermaid"}
                  </Button>
                </div>

                <div className="grid max-h-60 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                  {activeSynthesis.canvas.nodes.map((node, idx) => (
                    <div
                      key={node.id}
                      className="flex flex-col gap-1 rounded-md border border-border bg-card p-2.5 text-12 shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <Badge tone={groupBadgeTone(node.group)}>{node.group}</Badge>
                        {node.timestampMs !== undefined && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => props.onJumpToTimestamp?.(node.timestampMs!)}
                            className="h-5 px-1.5 font-mono text-11"
                          >
                            {formatTranscriptTimestamp(node.timestampMs)}
                          </Button>
                        )}
                      </div>
                      <p className="line-clamp-3 text-foreground">
                        {`#${idx + 1} ${node.label}`}
                      </p>
                    </div>
                  ))}
                </div>

                <pre
                  data-testid="canvas-mermaid-preview"
                  className={`${showMermaidCode ? "block" : "sr-only"} overflow-x-auto rounded-md border border-border bg-background p-2.5 text-11 text-muted-foreground`}
                >
                  {activeSynthesis.canvas.mermaid}
                </pre>
              </div>

              {props.linkedBoards && props.linkedBoards.length > 0 && (
                <div data-testid="rec-linked-boards" className="flex flex-col gap-1.5">
                  <span className="text-11 font-medium text-muted-foreground">
                    {isZh ? "本场录音已生成的白板" : "Linked Whiteboards"}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {props.linkedBoards.map((board) => (
                      <Button key={board.boardId} asChild size="xs" variant="outline">
                        <Link href={board.url}>
                          <ExternalLink aria-hidden className="size-3" />
                          <span className="max-w-48 truncate">{board.title}</span>
                        </Link>
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  data-testid="rec-create-whiteboard"
                  disabled={Boolean(props.creatingCanvas)}
                  onClick={() =>
                    props.onCreateCanvas(canvasTemplate, activeSynthesis.canvas.mermaid)
                  }
                >
                  <LayoutGrid aria-hidden className="size-4" />
                  {props.creatingCanvas
                    ? isZh ? "正在生成白板…" : "Creating Whiteboard…"
                    : isZh ? "在白板中打开共创" : "Create Canvas Board"}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
