"use client";

import * as React from "react";
import { useState } from "react";
import {
  Check,
  Clock,
  Copy,
  Lightbulb,
  Mail,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatTranscriptTimestamp,
  type CitedTranscriptInsightItem,
  type PersonalTranscriptionSynthesisOutput,
} from "@/lib/transcript-local-synthesis";

export function TranscriptRoiAndGovernanceBar(props: {
  readonly synthesis: PersonalTranscriptionSynthesisOutput;
  readonly isZh: boolean;
}) {
  const { synthesis, isZh } = props;
  const gov = synthesis.governance;
  const dyn = synthesis.meetingDynamics;

  const balanceText =
    dyn.balanceLabel === "balanced"
      ? isZh ? "均衡共创" : "Balanced"
      : dyn.balanceLabel === "moderate"
        ? isZh ? "参与适中" : "Moderate"
        : dyn.balanceLabel === "dominant"
          ? isZh ? "主导偏集中" : "Dominant"
          : isZh ? "单人陈述" : "Solo";

  return (
    <div
      data-testid="rec-trust-governance-bar"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-11 text-muted-foreground"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={synthesis.engine === "llm" ? "success" : "neutral"}>
          <Sparkles aria-hidden className="mr-1 size-3" />
          {synthesis.engine === "llm"
            ? `${gov.modelProvider === "dashscope" ? (isZh ? "百炼 " : "Bailian ") : ""}${gov.modelId} · ${gov.latencyMs}ms`
            : isZh
              ? "本地确定性引擎 · 离线可用"
              : "Local Deterministic Engine"}
        </Badge>
        <Badge tone="neutral">
          <ShieldCheck aria-hidden className="mr-1 size-3" />
          {isZh
            ? `原话锚定 ${gov.verifiedCitationsCount} 条 (${synthesis.citationCoveragePct}%)`
            : `${gov.verifiedCitationsCount} Verified Citations (${synthesis.citationCoveragePct}%)`}
        </Badge>
        {gov.rejectedHallucinationsCount > 0 && (
          <Badge tone="warning">
            {isZh
              ? `已拦截无依据推断 ${gov.rejectedHallucinationsCount} 条`
              : `${gov.rejectedHallucinationsCount} Ungrounded Filtered`}
          </Badge>
        )}
        {gov.piiRedactedCount > 0 && (
          <Badge tone="success">
            {isZh ? `PII 脱敏 ${gov.piiRedactedCount} 处` : `PII Redacted: ${gov.piiRedactedCount}`}
          </Badge>
        )}
        {synthesis.speakers.length > 1 && (
          <Badge tone={dyn.balanceLabel === "dominant" ? "warning" : "neutral"}>
            <Users aria-hidden className="mr-1 size-3" />
            {isZh
              ? `发言均衡度 ${dyn.participationBalanceScore}/100 · ${balanceText}`
              : `Inclusion ${dyn.participationBalanceScore}/100 · ${balanceText}`}
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 font-medium text-foreground">
          <Clock aria-hidden className="size-3 text-primary" />
          {isZh
            ? `预计节省整理 ~${dyn.estimatedMinutesSaved} 分钟`
            : `Est. ~${dyn.estimatedMinutesSaved}m saved`}
        </span>
        <span className="font-mono text-11 text-muted-foreground" title={`SHA-256: ${gov.transcriptSha256}`}>
          {`#${gov.transcriptSha256.slice(0, 8)}`}
        </span>
      </div>
    </div>
  );
}

export function TranscriptPyramidBriefCard(props: {
  readonly synthesis: PersonalTranscriptionSynthesisOutput;
  readonly isZh: boolean;
  readonly onJumpToTimestamp?: (timestampMs: number) => void;
}) {
  const { synthesis, isZh, onJumpToTimestamp } = props;
  const brief = synthesis.executiveBrief;
  const [showScqa, setShowScqa] = useState(true);

  if (!brief.governingThought) return null;

  return (
    <div
      data-testid="rec-pyramid-brief-card"
      className="flex flex-col gap-2.5 rounded-lg border border-primary/30 bg-background p-3 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Badge tone="success">
            {isZh ? "金字塔顶层结论" : "Governing Thought"}
          </Badge>
          <span className="text-11 text-muted-foreground">
            {isZh ? "结论先行 · SCQA 结构化叙事" : "Pyramid Principle · SCQA"}
          </span>
        </div>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => setShowScqa((prev) => !prev)}
        >
          {showScqa
            ? isZh ? "收起 SCQA" : "Hide SCQA"
            : isZh ? "展开 SCQA" : "Show SCQA"}
        </Button>
      </div>

      <p
        data-testid="rec-governing-thought"
        className="text-13 font-semibold leading-5 text-foreground"
      >
        {`${isZh ? "统领结论：" : "Core Takeaway: "}${brief.governingThought}`}
      </p>

      {showScqa && (brief.situation || brief.complication || brief.resolution) && (
        <div className="grid grid-cols-1 gap-2 rounded-md border border-border bg-muted/30 p-2.5 text-12 sm:grid-cols-3">
          {brief.situation && (
            <div className="flex flex-col gap-0.5">
              <span className="text-11 font-semibold text-muted-foreground">
                {isZh ? "S · 背景与基线" : "S · Situation"}
              </span>
              <p className="text-foreground">{`${isZh ? "基线：" : "Context: "}${brief.situation}`}</p>
            </div>
          )}
          {brief.complication && (
            <div className="flex flex-col gap-0.5">
              <span className="text-11 font-semibold text-muted-foreground">
                {isZh ? "C · 核心冲突与痛点" : "C · Complication"}
              </span>
              <p className="text-foreground">{`${isZh ? "挑战：" : "Tension: "}${brief.complication}`}</p>
            </div>
          )}
          {brief.resolution && (
            <div className="flex flex-col gap-0.5">
              <span className="text-11 font-semibold text-muted-foreground">
                {isZh ? "R · 拍板解法与分工" : "R · Resolution"}
              </span>
              <p className="text-foreground">{`${isZh ? "行动：" : "Plan: "}${brief.resolution}`}</p>
            </div>
          )}
        </div>
      )}

      {synthesis.hmwQuestions.length > 0 && (
        <div data-testid="rec-hmw-list" className="flex flex-col gap-1.5 border-t border-border pt-2">
          <span className="inline-flex items-center gap-1 text-11 font-semibold text-muted-foreground">
            <Lightbulb aria-hidden className="size-3.5 text-primary" />
            {isZh ? "IDEO HMW 设计与改进机会重构" : "IDEO How Might We (HMW) Opportunities"}
          </span>
          <div className="flex flex-col gap-1.5">
            {synthesis.hmwQuestions.slice(0, 3).map((hmw, idx) => (
              <div
                key={`hmw-${idx}`}
                className="flex items-start gap-2 rounded-md border border-border bg-muted/20 px-2.5 py-1.5 text-12"
              >
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onJumpToTimestamp?.(hmw.timestampMs)}
                  className="h-5 shrink-0 px-1.5 font-mono text-11"
                >
                  {formatTranscriptTimestamp(hmw.timestampMs)}
                </Button>
                <span className="min-w-0 flex-1 text-foreground">{hmw.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function TranscriptFollowUpAndQaPanel(props: {
  readonly synthesis: PersonalTranscriptionSynthesisOutput;
  readonly isZh: boolean;
  readonly asking?: boolean;
  readonly onAskQuestion?: (question: string) => void;
  readonly onJumpToTimestamp?: (timestampMs: number) => void;
}) {
  const { synthesis, isZh, asking, onAskQuestion, onJumpToTimestamp } = props;
  const [questionInput, setQuestionInput] = useState("");
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [followUpFormat, setFollowUpFormat] = useState<"im" | "email">("im");
  const [copiedFollowUp, setCopiedFollowUp] = useState(false);

  const followUpText =
    followUpFormat === "im"
      ? synthesis.followUpDraft.imMessage
      : `${isZh ? "邮件主题" : "Subject"}: ${synthesis.followUpDraft.emailSubject}\n\n${synthesis.followUpDraft.emailBody}`;

  function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setQuestionInput(trimmed);
    onAskQuestion?.(trimmed);
  }

  return (
    <div data-testid="rec-followup-qa-panel" className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-12 font-semibold text-foreground">
            <MessageSquare aria-hidden className="size-3.5 text-primary" />
            {isZh ? "向本场录音追问（原话锚定问答）" : "Ask This Recording (Verbatim-Grounded Q&A)"}
          </span>
          {(synthesis.followUpDraft.imMessage || synthesis.followUpDraft.emailBody) && (
            <Button
              type="button"
              size="xs"
              variant={showFollowUp ? "primary" : "outline"}
              data-testid="rec-followup-toggle"
              onClick={() => setShowFollowUp((prev) => !prev)}
            >
              <Mail aria-hidden className="size-3.5" />
              {isZh ? "一键会后跟进函" : "Follow-up Draft"}
            </Button>
          )}
        </div>

        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(questionInput);
          }}
        >
          <Input
            type="text"
            value={questionInput}
            onChange={(e) => setQuestionInput(e.target.value)}
            data-testid="rec-ask-input"
            aria-label={isZh ? "输入关于本场录音的问题" : "Ask a question about this recording"}
            placeholder={
              isZh
                ? "追问细节，例如：谁负责周五前交付？关键风险指标是多少？"
                : "Ask details, e.g., Who owns Friday's deliverable? What are the key risks?"
            }
            className="h-8 flex-1 text-12"
          />
          <Button
            type="submit"
            size="xs"
            variant="primary"
            data-testid="rec-ask-submit"
            disabled={!questionInput.trim() || Boolean(asking)}
          >
            <Send aria-hidden className="size-3.5" />
            {asking ? (isZh ? "检索中…" : "Asking…") : isZh ? "追问" : "Ask"}
          </Button>
        </form>

        {synthesis.openQuestions.length > 0 && !synthesis.qaAnswer && (
          <div className="flex flex-wrap items-center gap-1">
            {synthesis.openQuestions.slice(0, 2).map((oq: CitedTranscriptInsightItem, idx: number) => {
              const shortPrompt = oq.text.slice(0, 34);
              return (
                <Button
                  key={`suggest-q-${idx}`}
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid={`rec-suggest-q-${idx}`}
                  onClick={() => submitQuestion(oq.text)}
                  className="h-6 max-w-full truncate px-2 text-11 text-muted-foreground"
                >
                  {`${shortPrompt}${oq.text.length > 34 ? "…" : ""}`}
                </Button>
              );
            })}
          </div>
        )}

        {synthesis.qaAnswer && (
          <div
            data-testid="rec-ask-answer"
            className="flex flex-col gap-1.5 rounded-md border border-primary/30 bg-background p-2.5 text-12"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                {`${isZh ? "问：" : "Q: "}${synthesis.qaAnswer.question}`}
              </span>
              <Badge tone={synthesis.qaAnswer.engine === "llm" ? "success" : "neutral"}>
                {synthesis.qaAnswer.engine === "llm"
                  ? isZh ? "百炼语义回答" : "AI Grounded"
                  : isZh ? "原话检索定位" : "Verbatim Match"}
              </Badge>
            </div>
            <p className="leading-5 text-foreground">{`${isZh ? "答：" : "A: "}${synthesis.qaAnswer.answer}`}</p>
            {synthesis.qaAnswer.citations.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="text-11 text-muted-foreground">
                  {isZh ? "原话出处：" : "Sources:"}
                </span>
                {synthesis.qaAnswer.citations.map((cit, i) => (
                  <Button
                    key={`qa-cit-${i}`}
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => onJumpToTimestamp?.(cit.timestampMs)}
                    className="h-5 px-1.5 font-mono text-11"
                  >
                    {`${formatTranscriptTimestamp(cit.timestampMs)} ${cit.owner ?? ""}`}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {showFollowUp && followUpText && (
        <div
          data-testid="rec-followup-card"
          className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant={followUpFormat === "im" ? "primary" : "outline"}
                data-testid="rec-followup-mode-im"
                onClick={() => setFollowUpFormat("im")}
              >
                {isZh ? "IM 速发群简报" : "IM / Slack / Teams"}
              </Button>
              <Button
                type="button"
                size="xs"
                variant={followUpFormat === "email" ? "primary" : "outline"}
                data-testid="rec-followup-mode-email"
                onClick={() => setFollowUpFormat("email")}
              >
                {isZh ? "正式高管跟进邮件" : "Formal Client Email"}
              </Button>
            </div>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-testid="rec-copy-followup"
              onClick={() => {
                void navigator.clipboard?.writeText(followUpText).then(() => {
                  setCopiedFollowUp(true);
                  window.setTimeout(() => setCopiedFollowUp(false), 1600);
                });
              }}
            >
              {copiedFollowUp ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
              {copiedFollowUp ? (isZh ? "已复制跟进函" : "Copied") : (isZh ? "一键复制发送" : "Copy Draft")}
            </Button>
          </div>
          <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/30 p-2.5 font-sans text-12 leading-5 text-foreground">
            {followUpText}
          </pre>
        </div>
      )}
    </div>
  );
}
