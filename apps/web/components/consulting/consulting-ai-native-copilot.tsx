"use client";

import * as React from "react";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  MessageSquareText,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  analyzeConsultingBoardReasoning,
  runInteractiveAiReasoningTurn,
  type AiCoDesignMessage,
  type AiCouncilCritique,
} from "./consulting-ai-reasoning-engine";

export interface ConsultingAiNativeCopilotProps {
  readonly isZh: boolean;
  readonly projectTitle: string;
  readonly sectorName: string;
  readonly sectorGuardrail: string;
  readonly activeTemplate: CIB.StandardizedIoTemplateSpec;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
  readonly aiPermitted: boolean;
  readonly busy: boolean;
  readonly aiPrompt: string;
  readonly onAiPromptChange: (next: string) => void;
  readonly onRunAiAction: (
    mode: "draft_from_board" | "challenge_conflict" | "counterexample_non_ai",
  ) => void;
  readonly onApplyProposalToBoard: (
    proposal: AiCouncilCritique["proposedSticky"],
  ) => void;
  readonly onFocusStickyIds: (ids: readonly string[]) => void;
  readonly onOpenFullWhiteboard: () => void;
  readonly onCloseDrawer?: () => void;
}

export function ConsultingAiNativeCopilot({
  isZh,
  projectTitle,
  sectorName,
  sectorGuardrail,
  activeTemplate,
  stickies,
  edges,
  aiPermitted,
  busy,
  aiPrompt,
  onAiPromptChange,
  onRunAiAction,
  onApplyProposalToBoard,
  onFocusStickyIds,
  onOpenFullWhiteboard,
  onCloseDrawer,
}: ConsultingAiNativeCopilotProps) {
  const [activeTab, setActiveTab] = React.useState<"guide" | "council" | "chat">(
    "guide",
  );
  const [showTrace, setShowTrace] = React.useState(false);
  const [chatInput, setChatInput] = React.useState("");
  const [messages, setMessages] = React.useState<AiCoDesignMessage[]>([]);

  const reasoning = React.useMemo(
    () =>
      analyzeConsultingBoardReasoning({
        isZh,
        projectTitle,
        sectorName,
        sectorGuardrail,
        template: activeTemplate,
        stickies,
        edges,
      }),
    [
      isZh,
      projectTitle,
      sectorName,
      sectorGuardrail,
      activeTemplate,
      stickies,
      edges,
    ],
  );

  React.useEffect(() => {
    setMessages([]);
  }, [activeTemplate.templateId]);

  const handleSendChat = (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || !aiPermitted) return;
    const userMsg: AiCoDesignMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: clean,
    };
    const reply = runInteractiveAiReasoningTurn({
      isZh,
      prompt: clean,
      sectorName,
      sectorGuardrail,
      stageTitle: isZh ? activeTemplate.title.zh : activeTemplate.title.en,
      stickies: stickies.filter(
        (s) => s.templateId === activeTemplate.templateId,
      ),
    });
    setMessages((prev) => [...prev, userMsg, reply]);
    setChatInput("");
    setActiveTab("chat");
  };

  const handleGuidedNextAction = () => {
    const kind = reasoning.nextAction.actionKind;
    if (kind === "resolve_conflict") {
      if (reasoning.nextAction.targetStickyId) {
        onFocusStickyIds([reasoning.nextAction.targetStickyId]);
      }
      onRunAiAction("challenge_conflict");
      return;
    }
    if (kind === "add_non_ai_baseline") {
      onRunAiAction("counterexample_non_ai");
      return;
    }
    onRunAiAction("draft_from_board");
  };

  return (
    <aside
      data-testid="consulting-ai-native-copilot"
      className="flex h-full flex-col rounded-container border border-border bg-card shadow-sm"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-control bg-primary text-primary-foreground">
            <BrainCircuit className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-13 font-semibold text-card-foreground">
              {isZh ? "AI 原生架构师 · 推理引导" : "AI-Native Architect"}
            </h2>
            <p className="text-11 text-muted-foreground">
              {isZh
                ? `方案完备度 ${reasoning.readinessScore}/100 · 持续感知白板`
                : `Readiness ${reasoning.readinessScore}/100 · Live Graph`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone={reasoning.readinessScore >= 80 ? "success" : "ai"}>
            {reasoning.readinessScore}%
          </Badge>
          {onCloseDrawer && (
            <button
              type="button"
              aria-label={isZh ? "收起 AI 引导面板" : "Collapse AI panel"}
              data-testid="close-ai-drawer-btn"
              onClick={onCloseDrawer}
              className="inline-flex h-7 w-7 items-center justify-center rounded-pill text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 gap-1 border-b border-border bg-muted/40 p-1.5">
        <button
          type="button"
          data-testid="ai-tab-guide"
          onClick={() => setActiveTab("guide")}
          className={cn(
            "inline-flex items-center justify-center gap-1 rounded-control px-2 py-1.5 text-11 font-medium transition-colors",
            activeTab === "guide"
              ? "bg-card text-card-foreground shadow-sm"
              : "text-muted-foreground hover:text-card-foreground",
          )}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isZh ? "推理引导" : "Guide"}</span>
        </button>
        <button
          type="button"
          data-testid="ai-tab-council"
          onClick={() => setActiveTab("council")}
          className={cn(
            "inline-flex items-center justify-center gap-1 rounded-control px-2 py-1.5 text-11 font-medium transition-colors",
            activeTab === "council"
              ? "bg-card text-card-foreground shadow-sm"
              : "text-muted-foreground hover:text-card-foreground",
          )}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isZh ? "三方会诊" : "Council"}</span>
        </button>
        <button
          type="button"
          data-testid="ai-tab-chat"
          onClick={() => setActiveTab("chat")}
          className={cn(
            "inline-flex items-center justify-center gap-1 rounded-control px-2 py-1.5 text-11 font-medium transition-colors",
            activeTab === "chat"
              ? "bg-card text-card-foreground shadow-sm"
              : "text-muted-foreground hover:text-card-foreground",
          )}
        >
          <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isZh ? "架构对话" : "Co-Design"}</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {!aiPermitted ? (
          <div
            data-testid="stage6-human-only-banner"
            className="rounded-card border border-destructive bg-muted p-3 text-12 text-destructive"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isZh
                  ? "第 6 步独立接管期：AI 推理已物理锁止"
                  : "Stage 6 Solo Takeover: AI Locked"}
              </span>
            </div>
            <p className="mt-1 text-muted-foreground">
              {isZh
                ? "为验证客户团队具备脱离 AI 与顾问的独立运维能力，本阶段严禁调用 AI 自动生成。"
                : "AI generation is disabled during solo handover verification."}
            </p>
          </div>
        ) : null}

        {activeTab === "guide" && (
          <>
            {/* Proactive Next Best Action (1 Clear Apple Primary Action) */}
            <div
              data-testid="ai-guided-next-action"
              className="rounded-card border border-border bg-muted/50 p-3 transition-all duration-base"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-11 font-semibold text-primary">
                  <span
                    aria-hidden="true"
                    className="inline-block h-1.5 w-1.5 animate-pulse rounded-pill bg-primary"
                  />
                  {isZh ? "AI 主动引导 · 推荐动作" : "Recommended Next Action"}
                </span>
              </div>
              <p className="mt-1.5 text-13 font-semibold text-card-foreground">
                {reasoning.nextAction.headline}
              </p>
              <p className="mt-1 text-12 leading-relaxed text-muted-foreground">
                {reasoning.nextAction.rationale}
              </p>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={busy || !aiPermitted}
                data-testid="ai-guided-next-cta"
                onClick={handleGuidedNextAction}
                className="mt-2.5 w-full gap-1.5 text-12 transition-transform duration-base hover:-translate-y-0.5"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{reasoning.nextAction.ctaLabel}</span>
              </Button>
            </div>

            {/* Compact Secondary Tools (zero redundant full-width CTA) */}
            <div className="space-y-2 rounded-card border border-border bg-card p-2.5">
              <span className="block text-11 font-medium text-muted-foreground">
                {isZh ? "快捷推演工具" : "Quick Tools"}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || !aiPermitted}
                  data-testid="btn-ai-draft-board"
                  onClick={() => onRunAiAction("draft_from_board")}
                  className="h-7 px-2 text-11"
                >
                  {isZh ? "起草草稿" : "Draft"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || !aiPermitted}
                  data-testid="btn-ai-challenge-conflict"
                  onClick={() => onRunAiAction("challenge_conflict")}
                  className="h-7 px-2 text-11"
                >
                  {isZh ? "查冲突" : "Conflicts"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || !aiPermitted}
                  data-testid="btn-ai-counterexample"
                  onClick={() => onRunAiAction("counterexample_non_ai")}
                  className="h-7 px-2 text-11"
                >
                  {isZh ? "非 AI 反例" : "Non-AI"}
                </Button>
              </div>
              <Input
                value={aiPrompt}
                onChange={(e) => onAiPromptChange(e.target.value)}
                disabled={busy || !aiPermitted}
                placeholder={
                  isZh
                    ? "补充 AI 关注方向（可选）..."
                    : "Optional focus direction..."
                }
                className="h-8 text-12"
              />
            </div>

            {/* Transparent 4-Step Chain of Thought */}
            <div className="rounded-card border border-border bg-card p-2.5">
              <button
                type="button"
                onClick={() => setShowTrace((v) => !v)}
                className="flex w-full items-center justify-between text-12 font-semibold text-card-foreground"
              >
                <span className="inline-flex items-center gap-1.5">
                  <BrainCircuit className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {isZh ? "实时推理链（Plan → Reason → Act）" : "Live Reasoning Chain"}
                </span>
                {showTrace ? (
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                )}
              </button>
              {showTrace && (
                <ol
                  data-testid="ai-reasoning-chain"
                  className="mt-2 space-y-2 border-t border-border pt-2"
                >
                  {reasoning.reasoningSteps.map((step) => (
                    <li
                      key={step.id}
                      className="rounded-control bg-muted/40 p-2 text-11"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-card-foreground">
                          {step.title}
                        </span>
                        <Badge
                          tone={
                            step.status === "pass"
                              ? "success"
                              : step.status === "warn"
                                ? "attention"
                                : "ai"
                          }
                        >
                          {step.status === "pass"
                            ? isZh
                              ? "通过"
                              : "OK"
                            : step.status === "warn"
                              ? isZh
                                ? "待补"
                                : "Gap"
                              : isZh
                                ? "建议"
                                : "Act"}
                        </Badge>
                      </div>
                      <p className="mt-1 leading-relaxed text-muted-foreground">
                        {step.detail}
                      </p>
                      {step.citedStickyIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onFocusStickyIds(step.citedStickyIds)}
                          className="mt-1 text-11 font-medium text-primary transition-colors hover:underline"
                        >
                          {isZh
                            ? `定位白板引用（${step.citedStickyIds.length} 贴）→`
                            : `Focus cited stickies (${step.citedStickyIds.length}) →`}
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {/* Socratic Design Questions */}
            <div className="space-y-1.5">
              <p className="text-11 font-semibold text-muted-foreground">
                {isZh
                  ? "苏格拉底式追问（点击让 AI 深度推演）"
                  : "Socratic Prompts (Click to Reason)"}
              </p>
              {reasoning.socraticQuestions.map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={!aiPermitted}
                  data-testid={`ai-socratic-q-${idx}`}
                  onClick={() => handleSendChat(q)}
                  className="w-full rounded-control border border-border bg-card p-2 text-left text-11 leading-relaxed text-card-foreground transition-colors hover:bg-muted"
                >
                  {q}
                </button>
              ))}
            </div>
          </>
        )}

        {activeTab === "council" && (
          <div data-testid="ai-council-panel" className="space-y-2.5">
            <p className="text-11 leading-relaxed text-muted-foreground">
              {isZh
                ? "三位专家并行审视当前白板，每条建议均可一键贴入白板并自动连接上游依据："
                : "3 expert perspectives auditing the live whiteboard. Apply any critique to the board in 1 click:"}
            </p>
            {reasoning.council.map((item) => (
              <div
                key={item.roleId}
                data-testid={`ai-council-card-${item.roleId}`}
                className="rounded-card border border-border bg-muted/30 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-12 font-semibold text-card-foreground">
                    {item.roleName}
                  </span>
                  <Badge
                    tone={
                      item.verdict === "strong"
                        ? "success"
                        : item.verdict === "risk"
                          ? "danger"
                          : "attention"
                    }
                  >
                    {item.roleBadge}
                  </Badge>
                </div>
                <p className="mt-1.5 text-12 font-medium text-card-foreground">
                  {item.headline}
                </p>
                <p className="mt-1 text-11 leading-relaxed text-muted-foreground">
                  {item.reasoning}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || !aiPermitted}
                  data-testid={`council-apply-${item.roleId}`}
                  onClick={() => onApplyProposalToBoard(item.proposedSticky)}
                  className="mt-2 h-7 w-full gap-1 text-11"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isZh ? "采纳并贴上白板自动连线" : "Apply to Whiteboard"}
                  </span>
                </Button>
              </div>
            ))}
          </div>
        )}

        {activeTab === "chat" && (
          <div data-testid="ai-codesign-chat" className="flex flex-col gap-2.5">
            <div className="flex flex-wrap gap-1.5">
              {[
                isZh ? "不用 AI 怎么做最简单？" : "Simplest Non-AI approach?",
                isZh ? "模拟高峰期红线压测" : "Peak load redline stress test",
                isZh ? "按麦肯锡金字塔重构输出" : "Restructure via McKinsey Pyramid",
              ].map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={!aiPermitted}
                  data-testid={`ai-chat-chip-${idx}`}
                  onClick={() => handleSendChat(chip)}
                  className="rounded-pill border border-border bg-muted/60 px-2.5 py-1 text-11 text-card-foreground transition-colors hover:bg-muted"
                >
                  {chip}
                </button>
              ))}
            </div>

            {messages.length === 0 ? (
              <div className="rounded-card border border-dashed border-border p-4 text-center text-12 text-muted-foreground">
                {isZh
                  ? "点击上方推理问题或直接提问，AI 架构师将结合白板证据推演并生成可直接落板的便利贴方案。"
                  : "Ask any architecture or consulting question to co-design directly onto the whiteboard."}
              </div>
            ) : (
              <div className="space-y-2.5">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      "rounded-card p-2.5 text-12 leading-relaxed",
                      msg.role === "user"
                        ? "ml-6 bg-primary text-primary-foreground"
                        : "border border-border bg-muted/40 text-card-foreground",
                    )}
                  >
                    {msg.reasoningTrace && msg.reasoningTrace.length > 0 && (
                      <div className="mb-1.5 space-y-0.5 rounded-control bg-card/80 px-2 py-1.5 text-11 text-muted-foreground">
                        {msg.reasoningTrace.map((t, i) => (
                          <div key={i} className="flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-primary" />
                            <span>{t}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="whitespace-pre-line">{msg.content}</p>
                    {msg.proposal && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={busy || !aiPermitted}
                        data-testid="ai-chat-apply-proposal"
                        onClick={() => onApplyProposalToBoard(msg.proposal!)}
                        className="mt-2 h-7 w-full gap-1 text-11"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {isZh
                            ? "将此推演贴上白板并自动连线"
                            : "Post Proposal to Whiteboard"}
                        </span>
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form
              className="flex items-center gap-1.5 pt-1"
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat(chatInput);
              }}
            >
              <Input
                data-testid="ai-chat-input"
                value={chatInput}
                disabled={busy || !aiPermitted}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={
                  isZh ? "向 AI 架构师提问或要求推演..." : "Ask AI Architect..."
                }
                className="h-8 text-12"
              />
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={busy || !aiPermitted || !chatInput.trim()}
                data-testid="ai-chat-send-btn"
                className="h-8 shrink-0 px-2.5"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </form>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-border px-3.5 py-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          data-testid="btn-open-full-whiteboard"
          onClick={onOpenFullWhiteboard}
          className="h-8 w-full gap-1.5 text-12"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isZh ? "同步并在全屏白板续编" : "Open in Full Whiteboard"}</span>
        </Button>
      </div>
    </aside>
  );
}
