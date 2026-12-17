"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Send } from "lucide-react";
import { withProjectId } from "@/components/project/project-links";
import { ApiError } from "@/lib/api-client";
import {
  convertQuickDigitalInterview,
  loadQuickDigitalInterview,
  sendQuickDigitalInterviewMessage,
  startQuickDigitalInterview,
  type QuickDigitalInterview as QuickInterview,
} from "@/lib/itv-guest-runtime";
import { findMockDigitalExpert } from "@/lib/mock/digital-expert-personas";

export function QuickDigitalInterview(props: React.ComponentProps<typeof QuickInterviewSession>) {
  return <QuickInterviewSession key={JSON.stringify([props.interviewId, props.expertId])} {...props} />;
}

function QuickInterviewSession({
  interviewId,
  expertId,
  projectId,
}: {
  interviewId: string;
  expertId?: string;
  projectId?: string | null;
}) {
 const { t } = useI18n();
  const { push, replace } = useRouter();
  const [quick, setQuick] = React.useState<QuickInterview | null>(null);
  const messagesRef = React.useRef<HTMLElement>(null);
  const followingLatest = React.useRef(true);
  const composerRef = React.useRef<HTMLTextAreaElement>(null);
  const sendFailed = React.useRef(false);
  const [question, setQuestion] = React.useState("");
  const [error, setError] = React.useState("");
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  const [pendingAction, setPendingAction] = React.useState<"send" | "convert" | null>(null);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const busy = pendingAction !== null;
  const [startRequestId] = React.useState(() => crypto.randomUUID());

  React.useEffect(() => {
    if (interviewId === "new" && !expertId) {
      replace(withProjectId("/itv?tab=experts", projectId));
      return;
    }
    let active = true;
    const request = interviewId === "new" && expertId
      ? startQuickDigitalInterview(expertId, startRequestId)
      : loadQuickDigitalInterview(interviewId);

    request.then(
      (loaded) => {
        if (!active) return;
        if (interviewId === "new") replace(withProjectId(`/itv/quick/${loaded.interviewId}`, projectId));
        setQuick(loaded);
      },
      (cause) => active && setError(errorReason(cause)),
    );
    return () => { active = false; };
  }, [expertId, interviewId, projectId, replace, startRequestId, loadAttempt]);

  React.useLayoutEffect(() => {
    const area = messagesRef.current;
    if (area && followingLatest.current) area.scrollTop = area.scrollHeight;
  }, [quick, error]);

  async function send() {
    if (!quick || !question.trim() || busy) return;
    sendFailed.current = false;
    setPendingAction("send");
    setError("");
    try {
      setQuick(await sendQuickDigitalInterviewMessage(
        quick.interviewId,
        question,
        quick.version,
      ));
      setQuestion(current => current === question ? "" : current);
      if (document.activeElement === document.body) composerRef.current?.focus();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        try {
          const latest = await loadQuickDigitalInterview(quick.interviewId);
          if (mounted.current) setQuick(latest);
        } catch { /* Keep the existing conversation and unsent question available for retry. */ }
      }
      sendFailed.current = true;
      setError(errorReason(cause));
    } finally {
      setPendingAction(null);
    }
  }

  async function convert() {
    if (!quick || busy || question.trim()) return;
    sendFailed.current = false;
    setPendingAction("convert");
    setError("");
    try {
      const draft = await convertQuickDigitalInterview(quick);
      if (mounted.current) push(withProjectId(`/itv/${draft.interviewId}/setup`, projectId));
    } catch (cause) {
      setError(errorReason(cause));
      setPendingAction(null);
    }
  }

  if (error && !quick) return (
    <main data-testid="itv-quick-state" className="flex flex-1 flex-col items-center justify-center gap-4 p-10 text-sm">
      <p role="alert">{t("itv.quick.loadFailed", { detail: error })}</p>
      <button type="button" className="rounded-control border px-4 py-2" onClick={() => {
        setError("");
        setLoadAttempt(value => value + 1);
      }}>{t("itv.retry")}</button>
      <Link href={withProjectId("/itv?tab=experts", projectId)} className="text-primary underline">{t("itv.experts.back")}</Link>
    </main>
  );
  if (!quick) return <PageState text={t("itv.quick.loading")} />;
  const mockExpert = findMockDigitalExpert(quick.expert.expertId);

  return (
    <main data-testid="itv-quick-page" className="flex min-h-0 flex-1 flex-col bg-background">
      <header className="border-b border-border px-6 py-5 lg:px-10">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              data-testid="itv-quick-back"
              href={withProjectId("/itv?tab=experts", projectId)}
              className="inline-flex items-center gap-2 text-sm text-muted-foreground"
            >
              <ArrowLeft className="size-4" aria-hidden />
              {t("itv.experts.back")}
            </Link>
            <h1 className="mt-3 text-2xl font-semibold">{quick.expert.displayName}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {quick.expert.role} · {t("itv.quick.exploratoryChat")}
            </p>
          </div>
          <button
            data-testid="itv-convert-batch"
            aria-busy={pendingAction === "convert"}
            disabled={busy || Boolean(question.trim())}
            aria-describedby={question.trim() ? "quick-convert-draft-hint" : undefined}
            onClick={convert}
            className="whitespace-nowrap rounded-lg bg-primary px-5 py-3 text-sm font-medium text-primary-foreground shadow-sm disabled:bg-disabled disabled:text-disabled-foreground"
          >
            {pendingAction === "convert" ? t("itv.quick.converting") : t("itv.quick.convert")}
          </button>
          {question.trim() && <p id="quick-convert-draft-hint" className="text-xs text-muted-foreground">{t("itv.quick.conversionDraft")}</p>}
        </div>
      </header>

      <section
        ref={messagesRef}
        onScroll={event => {
          const area = event.currentTarget;
          followingLatest.current = area.scrollHeight - area.clientHeight - area.scrollTop <= 8;
        }}
        aria-label={t("itv.quick.messages")}
        className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 overflow-y-auto px-6 py-8"
      >
        {mockExpert && (
          <article
            data-testid="itv-quick-expert-intro"
            className="rounded-xl border border-primary/20 bg-primary/5 p-5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">{t("itv.quick.about")}</h2>
              <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-medium text-primary">{t("itv.experts.mock")}</span>
            </div>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">{mockExpert.bio}</p>
            <p className="mt-3 text-xs leading-6 text-muted-foreground">
              <span className="font-medium text-background-foreground">{t("itv.quick.advice")}</span>{mockExpert.typicalAdvice}
            </p>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">
              <span className="font-medium text-background-foreground">{t("itv.experts.useBoundary")}</span>{mockExpert.materialBoundary}
            </p>
          </article>
        )}
        {quick.messages.length === 0 ? (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {t("itv.quick.empty")}
          </p>
        ) : quick.messages.map((message) => (
          <article
            key={message.messageId}
            className={message.role === "user"
              ? "ml-auto max-w-full lg:max-w-2xl rounded-xl bg-primary px-4 py-3 text-primary-foreground"
              : "mr-auto max-w-full lg:max-w-2xl rounded-xl border border-border bg-card px-4 py-3"}
          >
            <p className="whitespace-pre-wrap break-words">{message.text}</p>
            {message.role === "assistant" && (
              <span className="mt-2 block text-xs text-muted-foreground">{t("itv.quick.exploratoryAnswer")}</span>
            )}
          </article>
        ))}
        {error && <p role="alert" className="text-sm text-destructive">{t("itv.quick.operationFailed", { detail: error })}</p>}
      </section>

      <div className="border-t border-border bg-background px-6 py-4">
        <div className="mx-auto flex max-w-4xl gap-3">
          <label className="sr-only" htmlFor="quick-question">{t("itv.quick.question")}</label>
          <textarea
            ref={composerRef}
            id="quick-question"
            aria-label={t("itv.quick.question")}
            value={question}
            onChange={(event) => { if (sendFailed.current) { setError(""); sendFailed.current = false; } setQuestion(event.target.value); }}
            className="min-h-20 flex-1 resize-none rounded-xl border border-border bg-background p-3"
            placeholder={t("itv.quick.placeholder")}
          />
          <button
            disabled={busy || !question.trim()}
            onClick={send}
            className="inline-flex h-12 items-center gap-2 self-end rounded-lg bg-primary px-5 text-sm text-primary-foreground shadow-sm disabled:bg-disabled disabled:text-disabled-foreground"
          >
            <Send className="size-4" aria-hidden />
            {pendingAction === "send" ? t("itv.sending") : t("itv.send")}
          </button>
        </div>
      </div>
    </main>
  );
}

function errorReason(cause: unknown) {
  if (cause instanceof ApiError) return cause.reasonCode ?? cause.message;
  if (cause instanceof Error) return cause.message;
  return "DEPENDENCY_UNAVAILABLE";
}

function PageState({ text }: { text: string }) {
  return (
    <main
      data-testid="itv-quick-state"
      className="flex flex-1 items-center justify-center p-10 text-sm text-muted-foreground"
    >
      {text}
    </main>
  );
}
