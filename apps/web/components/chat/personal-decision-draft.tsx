"use client";

import * as React from "react";
import Link from "next/link";
import {
  ChevronDown, ChevronUp, Compass, GitBranch, MessageSquareText,
  Scale, Send, ShieldAlert, Table2,
} from "lucide-react";
import { organizationClaimHref } from "@/lib/brain-view";
import { OrganizationDecisionReference } from "./organization-decision-reference";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";

type DecisionMode = "guided" | "instant";
type DecisionFrameworkId = "two-way-door" | "weighted-matrix" | "pre-mortem" | "thread-context";

interface DecisionFramework {
  readonly id: DecisionFrameworkId;
  readonly icon: React.ComponentType<{ className?: string }>;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly protocolZh: string;
  readonly protocolEn: string;
}

const DECISION_FRAMEWORKS: readonly DecisionFramework[] = [
  {
    id: "two-way-door",
    icon: GitBranch,
    titleZh: "双向门 · 可逆性评估",
    titleEn: "Two-Way Door & Reversibility",
    descZh: "区分不可逆/可逆决定，设计 7 天最小试错实验",
    descEn: "Classify one-way vs. two-way doors & design a 7-day reversible test",
    protocolZh:
      "决策策略：双向门可逆性评估（Amazon 决策法）。请先判断该决定属于「不可逆单向门」还是「可逆双向门」，评估最坏情况的止损边界，并给出一个 7 天内低成本可逆验证实验。",
    protocolEn:
      "Decision strategy: Two-Way Door / Reversibility assessment. Classify whether this is a one-way or two-way door, define the downside stop-loss boundary, and propose a low-cost 7-day reversible experiment.",
  },
  {
    id: "weighted-matrix",
    icon: Table2,
    titleZh: "多维加权对比矩阵",
    titleEn: "Weighted Decision Matrix",
    descZh: "提炼 4–5 个关键维度量化打分，标出核心分歧",
    descEn: "Score options across 4–5 weighted criteria and highlight trade-offs",
    protocolZh:
      "决策策略：多维加权对比矩阵。请提炼 4–5 个决定性维度并分配权重（合计 100%），用 Markdown 表格对每个备选方案逐项打分（1–10 分）并计算加权总分，明确指出决定胜负的关键分歧点。",
    protocolEn:
      "Decision strategy: Weighted Decision Matrix. Define 4–5 decisive criteria with weights summing to 100%, score every option (1–10) in a Markdown table with weighted totals, and call out the decisive trade-offs.",
  },
  {
    id: "pre-mortem",
    icon: ShieldAlert,
    titleZh: "事前验尸 · 风险排雷",
    titleEn: "Pre-Mortem Risk Audit",
    descZh: "假设 6 个月后失败，倒推 3 大致命隐患与对冲",
    descEn: "Assume failure in 6 months and work backward to mitigate top 3 risks",
    protocolZh:
      "决策策略：事前验尸（Pre-Mortem）。请先假设 6 个月后这个决定彻底失败，倒推最可能的 3 个致命根因、早期预警信号以及可落地的风险对冲预案，最后给出是否推进的明确建议。",
    protocolEn:
      "Decision strategy: Pre-Mortem Risk Audit. Assume this decision failed 6 months from now; work backward to identify the top 3 fatal causes, early warning signals, and concrete mitigations before giving a clear go/no-go recommendation.",
  },
  {
    id: "thread-context",
    icon: MessageSquareText,
    titleZh: "基于当前对话直接拍板",
    titleEn: "Decide from Current Thread",
    descZh: "自动汇总本轮已聊背景与资料，一键输出结论",
    descEn: "Synthesize this conversation & attached sources into a final call",
    protocolZh:
      "决策策略：基于当前对话上下文综合拍板。请直接综合本对话中已经讨论的全部背景、约束与右侧已上传材料，无需让我重复背景，直接给出清晰的方案对比、唯一推荐结论与立刻可执行的下一步。",
    protocolEn:
      "Decision strategy: Synthesize current thread context. Use all prior messages and attached materials in this thread without asking me to repeat context, then deliver a concise comparison, a single clear recommendation, and the immediate next step.",
  },
];

export function PersonalDecisionDraft({
  disabled, inputDraft, onDraft, onSend, focusComposer,
}: {
  disabled: boolean;
  inputDraft: string;
  onDraft: (draft: string) => void;
  onSend?: (draft: string) => void;
  focusComposer: () => void;
}) {
  const { t, locale } = useI18n();
  const isEn = locale === "en";
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<DecisionMode>("guided");
  const [frameworkId, setFrameworkId] = React.useState<DecisionFrameworkId>("two-way-door");
  const [question, setQuestion] = React.useState("");
  const [options, setOptions] = React.useState("");
  const [criteria, setCriteria] = React.useState("");
  const [showOptional, setShowOptional] = React.useState(false);
  const reference = React.useContext(OrganizationDecisionReference);
  const shared = reference?.result.status === "ready" ? reference.result : null;
  const returnToComposer = React.useRef(false);

  const selectedFramework = DECISION_FRAMEWORKS.find((f) => f.id === frameworkId) ?? DECISION_FRAMEWORKS[0]!;
  const isThreadContextMode = frameworkId === "thread-context";
  const effectiveQuestion = question.trim() || (isThreadContextMode
    ? (isEn
      ? "Synthesize the current conversation and help me make the final decision."
      : "请综合当前对话的全部信息与材料，帮我做出最终决策。")
    : "");

  const buildStructuredDraft = () => {
    const modeProtocol = mode === "guided"
      ? (isEn
        ? "Execution mode: Interactive Co-Pilot. First check if any critical constraint, success metric, or red line is missing—if so, ask at most 2–3 sharp multiple-choice clarifying questions before finalizing; if information is sufficient, deliver the full decision analysis directly."
        : "执行模式：先追问、再决策（交互式引导）。请先判断当前信息是否缺少决定性的约束、底线或成功指标：若缺少，先提出不超过 2–3 个带选项的高杠杆澄清问题等我确认后再给最终结论；若信息已充分，直接给出完整决策分析。")
      : (isEn
        ? "Execution mode: Instant Full Analysis. Do not pause for clarifying questions—explicitly state any assumptions and deliver the complete decision analysis immediately."
        : "执行模式：直接输出完整决策方案。请不要反问等待，明确列出你的合理假设并立即输出完整的决策分析与明确推荐。");

    return [
      t("chatDecision.questionDraft", { value: effectiveQuestion }),
      isEn ? selectedFramework.protocolEn : selectedFramework.protocolZh,
      modeProtocol,
      options.trim() ? t("chatDecision.optionsDraft", { value: options.trim() }) : "",
      criteria.trim() ? t("chatDecision.criteriaDraft", { value: criteria.trim() }) : "",
      t("chatDecision.evidence"),
      t("chatDecision.answer"),
      inputDraft.trim() ? t("chatDecision.existingDraft", { value: inputDraft }) : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  };

  const resetAndClose = (shouldFocusComposer: boolean) => {
    setQuestion("");
    setOptions("");
    setCriteria("");
    returnToComposer.current = shouldFocusComposer;
    setOpen(false);
  };

  const canSubmit = Boolean(effectiveQuestion) && !disabled;

  const handleUseDraft = () => {
    if (!canSubmit) return;
    onDraft(buildStructuredDraft());
    resetAndClose(true);
  };

  const handleSendDirect = () => {
    if (!canSubmit) return;
    const draft = buildStructuredDraft();
    if (onSend) {
      onSend(draft);
      resetAndClose(false);
    } else {
      onDraft(draft);
      resetAndClose(true);
    }
  };

  return (
    <div className="space-y-1">
      {reference?.result.status === "loading" ? <p role="status" className="text-12">{t("chatDecision.referenceLoading")}</p> : null}
      {reference?.result.status === "unavailable" ? <p role="status" className="text-12">{t("chatDecision.referenceUnavailable")}</p> : null}
      {reference?.result.status === "failed" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-12">{t("chatDecision.referenceFailed")}</p>
          <Button size="xs" variant="outline" onClick={reference.retry}>{t("ui.retry")}</Button>
        </div>
      ) : null}
      {shared ? (
        <p className="text-12 text-muted-foreground">
          {t("chatDecision.referenceReady")} <Link href={organizationClaimHref(shared.id)} className="underline">{t("brain.review.open")}</Link>
        </p>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            data-testid="chat-decision-trigger"
            className="gap-1.5 text-muted-foreground transition-colors duration-fast hover:text-foreground"
          >
            <Scale aria-hidden className="h-3.5 w-3.5" />
            <span>{t("chatDecision.start")}</span>
          </Button>
        </DialogTrigger>
        <DialogContent
          className="max-w-xl overflow-y-auto"
          data-testid="chat-decision-dialog"
          onCloseAutoFocus={(event) => {
            if (!returnToComposer.current) return;
            event.preventDefault();
            returnToComposer.current = false;
            focusComposer();
          }}
        >
          <div className="space-y-1">
            <DialogTitle className="flex items-center gap-2 text-16 font-semibold">
              <Scale aria-hidden className="h-4 w-4 text-primary" />
              <span>{t("chatDecision.start")}</span>
            </DialogTitle>
            <DialogDescription className="text-12 text-muted-foreground">
              {isEn
                ? "Choose a decision strategy and describe what you're weighing in one sentence—or let AI decide directly from this conversation."
                : "选择决策策略并用一句话说明你在纠结的事，AI 会先帮你厘清关键约束，或直接基于当前对话给出可落地的拍板建议。"}
            </DialogDescription>
          </div>

          {/* 1. Execution Mode Toggle */}
          <div className="flex items-center justify-between gap-2 rounded-control border border-border-subtle bg-muted/40 p-1">
            <button
              type="button"
              data-testid="decision-mode-guided"
              onClick={() => setMode("guided")}
              className={`flex-1 rounded-md px-3 py-1.5 text-12 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                mode === "guided"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isEn ? "Guided Q&A First (Recommended)" : "先追问澄清 · 再拍板（推荐）"}
            </button>
            <button
              type="button"
              data-testid="decision-mode-instant"
              onClick={() => setMode("instant")}
              className={`flex-1 rounded-md px-3 py-1.5 text-12 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                mode === "instant"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isEn ? "Instant Full Matrix" : "直接输出完整决策方案"}
            </button>
          </div>

          {/* 2. Strategy Cards */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={isEn ? "Decision strategy" : "决策策略"}>
            {DECISION_FRAMEWORKS.map((fw) => {
              const Icon = fw.icon;
              const active = fw.id === frameworkId;
              return (
                <button
                  key={fw.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`decision-framework-${fw.id}`}
                  onClick={() => setFrameworkId(fw.id)}
                  className={`flex items-start gap-2.5 rounded-card border p-2.5 text-left transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? "border-primary bg-primary/5 shadow-sm"
                      : "border-border-subtle bg-card hover:border-border hover:bg-muted/30"
                  }`}
                >
                  <span
                    className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md ${
                      active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                    }`}
                    aria-hidden
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-12 font-semibold text-foreground">
                      {isEn ? fw.titleEn : fw.titleZh}
                    </span>
                    <span className="mt-0.5 block text-11 leading-snug text-muted-foreground">
                      {isEn ? fw.descEn : fw.descZh}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {shared ? (
            <div className="space-y-2 rounded-card border border-border bg-muted/30 p-3 text-13">
              <p className="break-words">{shared.statement}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(question.trim()) || disabled}
                onClick={() => setQuestion(t("chatDecision.referenceQuestion", { statement: shared.statement.slice(0, 480) }))}
              >
                {t("chatDecision.referenceUse")}
              </Button>
            </div>
          ) : null}

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              handleSendDirect();
            }}
          >
            <label className="block space-y-1 text-13 font-medium text-foreground">
              <span>{t("chatDecision.question")}</span>
              <textarea
                required={!isThreadContextMode}
                rows={2}
                maxLength={600}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && canSubmit) {
                    event.preventDefault();
                    handleSendDirect();
                  }
                }}
                placeholder={
                  isThreadContextMode
                    ? (isEn
                      ? "Optional: add a specific focus (or leave blank to decide directly from this thread)"
                      : "可选：补充你最关心的侧重点（留空将直接基于当前对话一键决策）")
                    : (isEn
                      ? "Describe what you need to decide in one sentence…"
                      : "用一句话描述你要拍板的事，例如：下季度先做企业私有化还是先推 SaaS？")
                }
                className="block w-full rounded-control border border-border bg-background p-2.5 text-13 font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            {!isThreadContextMode ? (
              <div className="flex flex-wrap items-center gap-1.5" data-testid="decision-quick-examples">
                <span className="text-11 text-muted-foreground">{isEn ? "Examples:" : "一键填入示例："}</span>
                {(isEn
                  ? [
                      { id: "tech", label: "Architecture Choice", q: "Should we adopt local-first SQLite sync or cloud-only storage for our desktop client?" },
                      { id: "prio", label: "Roadmap Priority", q: "Next quarter, should our 5-person team prioritize enterprise privatization or self-serve SaaS?" },
                      { id: "buy", label: "Build vs. Buy", q: "Should we build an in-house OCR & knowledge graph pipeline or buy a third-party API?" },
                    ]
                  : [
                      { id: "tech", label: "产品/技术选型", q: "桌面客户端应优先采用端侧 SQLite 本地优先架构，还是纯云端存储方案？" },
                      { id: "prio", label: "研发优先级排序", q: "下季度 5 人研发团队应优先攻坚企业私有化交付，还是先把标准化 SaaS 自助转化跑通？" },
                      { id: "buy", label: "自研 vs 采购", q: "核心文档 OCR 与知识图谱抽取管线应该基于开源模型自研，还是采购第三方商业 API？" },
                    ]
                ).map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    data-testid={`decision-example-${ex.id}`}
                    onClick={() => setQuestion(ex.q)}
                    className="rounded-full border border-border-subtle bg-muted/40 px-2.5 py-0.5 text-11 text-muted-foreground transition-colors duration-fast hover:border-primary/50 hover:bg-primary/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Collapsible optional constraints (kept in DOM for accessibility & quick fill) */}
            <div className="rounded-control border border-border-subtle bg-muted/20 px-3 py-2">
              <button
                type="button"
                onClick={() => setShowOptional((v) => !v)}
                className="flex w-full items-center justify-between text-12 font-medium text-muted-foreground transition-colors duration-fast hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Compass aria-hidden className="h-3.5 w-3.5" />
                  {isEn ? "Add known options & constraints (optional)" : "补充已知备选方案与约束红线（可选，留空由 AI 自动发散）"}
                </span>
                {showOptional ? <ChevronUp aria-hidden className="h-3.5 w-3.5" /> : <ChevronDown aria-hidden className="h-3.5 w-3.5" />}
              </button>
              <div className={showOptional ? "mt-2.5 grid gap-2.5 sm:grid-cols-2" : "sr-only"}>
                <label className="block space-y-1 text-12 font-medium text-foreground">
                  <span>{t("chatDecision.options")}</span>
                  <textarea
                    rows={2}
                    maxLength={600}
                    value={options}
                    onChange={(event) => setOptions(event.target.value)}
                    placeholder={isEn ? "Option A / Option B…" : "方案 A / 方案 B…"}
                    className="block w-full rounded-control border border-border bg-background p-2 text-12 font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
                <label className="block space-y-1 text-12 font-medium text-foreground">
                  <span>{t("chatDecision.criteria")}</span>
                  <textarea
                    rows={2}
                    maxLength={600}
                    value={criteria}
                    onChange={(event) => setCriteria(event.target.value)}
                    placeholder={isEn ? "Budget, deadline, red lines…" : "预算、周期、团队人力或红线…"}
                    className="block w-full rounded-control border border-border bg-background p-2 text-12 font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-11 text-muted-foreground">
                {isEn ? "⌘/Ctrl + Enter to start" : "快捷键 ⌘/Ctrl + Enter 直接启动"}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!canSubmit}
                  data-testid="chat-decision-use-draft"
                  onClick={handleUseDraft}
                >
                  {t("chatDecision.useDraft")}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!canSubmit}
                  data-testid="chat-decision-send-now"
                  className="gap-1.5"
                >
                  <Send aria-hidden className="h-3.5 w-3.5" />
                  <span>
                    {isThreadContextMode
                      ? (isEn ? "Decide from Thread" : "基于当前对话立即决策")
                      : (isEn ? "Start Decision Analysis" : "启动决策引擎")}
                  </span>
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
