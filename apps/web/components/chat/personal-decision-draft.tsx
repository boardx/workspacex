"use client";

import * as React from "react";
import Link from "next/link";
import { Scale, Send } from "lucide-react";
import { organizationClaimHref } from "@/lib/brain-view";
import { OrganizationDecisionReference } from "./organization-decision-reference";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

export function PersonalDecisionDraft({
  disabled, sendBlockedReason, inputDraft, onDraft, onSend, focusComposer, placement = "default",
}: {
  placement?: "default" | "shortcut" | "toolbar" | "menu";
  disabled: boolean;
  sendBlockedReason?: string;
  inputDraft: string;
  onDraft: (draft: string) => void;
  onSend?: (draft: string) => void;
  focusComposer: () => void;
}) {
  const { t, locale } = useI18n();
  const isEn = locale === "en";
  const [open, setOpen] = React.useState(false);
  const [question, setQuestion] = React.useState("");
  const [options, setOptions] = React.useState("");
  const [criteria, setCriteria] = React.useState("");
  const reference = React.useContext(OrganizationDecisionReference);
  const shared = reference?.result.status === "ready" ? reference.result : null;
  const returnToComposer = React.useRef(false);

  const isThreadContextMode = false;
  const effectiveQuestion = question.trim();

  const buildStructuredDraft = () => {
    const modeProtocol = isEn
      ? "Ask at most 2–3 sharp clarifying questions if key constraints are missing; otherwise recommend the best option and a reversible next step directly."
      : "若缺少关键约束，请先提出不超过 2–3 个直击要害的澄清问题；若信息已充分，请直接给出明确推荐方案与可逆的下一步。";

    return [
      t("chatDecision.questionDraft", { value: effectiveQuestion }),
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
    if (!canSubmit || sendBlockedReason) return;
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
            size={placement === "toolbar" ? "icon" : "sm"}
            variant="ghost"
            title={placement === "toolbar" ? t("chatDecision.start") : undefined}
            disabled={disabled}
            data-testid="chat-decision-trigger"
            className={cn(
              "gap-1.5 text-muted-foreground transition-colors duration-fast hover:text-card-foreground",
              placement === "shortcut" && "h-9 rounded-lg px-2 text-13 font-normal",
              placement === "menu" && "h-9 w-full justify-start gap-2.5 rounded-lg px-2.5 text-14 font-normal text-card-foreground",
            )}
          >
            <Scale aria-hidden className={placement === "default" ? "h-3.5 w-3.5" : "h-4 w-4"} />
            <span className={placement === "toolbar" ? "sr-only" : undefined}>
              {t(placement === "shortcut" ? "chatEntry.decision.short" : "chatDecision.start")}
            </span>
          </Button>
        </DialogTrigger>
        <DialogContent
          className="max-w-lg overflow-y-auto"
          data-testid="chat-decision-dialog"
          onCloseAutoFocus={(event) => {
            if (!returnToComposer.current && placement !== "menu") return;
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
                ? "Tell AI what you're deciding in one sentence. AI will ask 2–3 focused questions and recommend a clear next step."
                : "一句话说出你在纠结什么，AI 会先追问 2–3 个关键问题，再给出明确、可落地的建议。"}
            </DialogDescription>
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
            <label className="block space-y-1.5 text-13 font-medium text-foreground">
              <span className="sr-only">{t("chatDecision.question")}</span>
              <textarea
                required={!isThreadContextMode}
                rows={3}
                maxLength={600}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && canSubmit) {
                    event.preventDefault();
                    handleSendDirect();
                  }
                }}
                placeholder={
                  isEn
                    ? "What are you deciding? Press Enter to start…"
                    : "例如：下季度先做企业私有化，还是先推标准 SaaS？按 Enter 直接开始…"
                }
                className="block w-full rounded-control border border-border bg-background p-3 text-13 font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            {/* Minimal ChatGPT-style 1-click quick starters */}
            <div className="flex flex-wrap items-center gap-1.5" data-testid="decision-quick-examples">
              {(isEn
                ? [
                    { id: "tech", label: "Tech / Product Choice", q: "Should we adopt local-first SQLite sync or cloud-only storage?" },
                    { id: "prio", label: "Roadmap Priority", q: "Next quarter, should our team prioritize enterprise privatization or self-serve SaaS?" },
                    { id: "thread", label: "Decide from this chat", q: "Based on our conversation so far, summarize the options and give a clear recommendation." },
                  ]
                : [
                    { id: "tech", label: "技术 / 方案选型", q: "我们应该优先采用本地优先架构，还是纯云端方案？" },
                    { id: "prio", label: "优先级取舍", q: "下季度团队应该优先攻坚企业私有化，还是先跑通标准 SaaS？" },
                    { id: "thread", label: "基于当前对话直接拍板", q: "请结合我们刚才聊的背景与资料，直接梳理核心选项并给出明确的拍板建议。" },
                  ]
              ).map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  data-testid={`decision-example-${ex.id}`}
                  onClick={() => setQuestion(ex.q)}
                  className="rounded-full border border-border-subtle bg-muted/40 px-2.5 py-1 text-11 text-muted-foreground transition-colors duration-fast hover:border-primary/50 hover:bg-primary/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {ex.label}
                </button>
              ))}
            </div>

            {/* Keep optional fields accessible in sr-only for screen readers & backward test compatibility */}
            <div className="sr-only">
              <label>
                <span>{t("chatDecision.options")}</span>
                <textarea value={options} onChange={(event) => setOptions(event.target.value)} />
              </label>
              <label>
                <span>{t("chatDecision.criteria")}</span>
                <textarea value={criteria} onChange={(event) => setCriteria(event.target.value)} />
              </label>
            </div>

            {sendBlockedReason && <p role="status" className="text-12 text-muted-foreground">{sendBlockedReason}</p>}
            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!canSubmit}
                data-testid="chat-decision-use-draft"
                onClick={handleUseDraft}
                className="text-12 text-muted-foreground transition-colors duration-fast hover:text-foreground"
              >
                {t("chatDecision.useDraft")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!canSubmit || Boolean(sendBlockedReason)}
                data-testid="chat-decision-send-now"
                className="gap-1.5"
              >
                <Send aria-hidden className="h-3.5 w-3.5" />
                <span>{isEn ? "Ask AI" : "开始分析"}</span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
