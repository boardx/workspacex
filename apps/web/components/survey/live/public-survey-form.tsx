"use client";
import { mergePageErrors, pageForItems, surveyQuestionPages } from "@/lib/survey/question-pages";
import { useI18n } from "@/lib/i18n/provider";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { displaySurveyRuntimeError } from "@/lib/survey/display-runtime-error";
import { surveyRuntimeMessages } from "@/lib/survey/runtime-error-copy";
import { displaySurveyMessage, type SurveyDisplayMessage } from "@/lib/survey/display-message";
import { displaySurveyAnswerMessage } from "@/lib/survey/display-answer-message";
import * as React from "react";
import { CalendarClock, CircleCheck, Flag, Shield, UserRound } from "lucide-react";
import type { survey } from "@repo/contracts";
import type { SurveyCollectionSettings } from "@repo/contracts/survey-source";
import { SurveySubmissionInputSchema } from "@repo/contracts/survey-runtime";
import {
  isSurveyAnswerEmpty,
  isSurveyPageElement,
  validateSurveyAnswer,
  visibleSurveyQuestions,
  type SurveyAnswerValue,
} from "@repo/contracts/survey-question-types";
import { guestAwareSurveyRequest as surveyRequest } from "@/lib/survey-guest-runtime";
import { ApiError, apiUrl } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useSurveyUnsavedNavigation } from "@/lib/survey/use-unsaved-navigation";
import { mayIdentifyParticipant } from "@/lib/survey/identifying-fields";
import { participantFieldIssues } from "@/lib/survey/participant-fields";
import { AnswerReview } from "./answer-review";
import { SurveyQuestionRenderer } from "./question-renderer";
import type { SurveyUpload, SurveyRemoveUpload } from "./question-material";
import { SurveySuccessMarkdown } from './success-markdown';
type Published = Partial<SurveyCollectionSettings> & {
  id: string;
  title: string;
  questions: survey.SurveyWorkflowQuestion[];
  version: number;
  expiresAt: string;
  alreadySubmitted?: boolean;
  anonymity?: survey.SurveyAnonymity;
};
export function PublicSurveyForm({ token }: { token: string }) {
  // A link change must never carry another publication's answers or upload session.
  return <SurveySession key={token} token={token} />;
}

function SurveySession({ token }: { token: string }) {
  const { t, locale } = useI18n();
  const [data, setData] = React.useState<Published | null>(null);
  const [answers, setAnswers] = React.useState<
    Record<string, SurveyAnswerValue>
  >({});
  const [cleared, setCleared] = React.useState<{ id: string; value: SurveyAnswerValue; hadErrors: boolean }>();
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [error, setError] = React.useState<Error | SurveyDisplayMessage | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [pendingMaterialOperations, setPendingMaterialOperations] = React.useState(0);
  const [receipt, setReceipt] = React.useState<{ answered: number; skipped: number; replayed: boolean }>();
  const done = !!receipt || !!data?.alreadySubmitted;
  const lastEdited = React.useRef<string>();
  const submitFailure = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    if (error && !busy) submitFailure.current?.focus();
  }, [error, busy]);
  const confirmation = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (receipt) confirmation.current?.focus();
  }, [receipt]);
  const [marked, setMarked] = React.useState<Set<string>>(() => new Set());
  const [offline, setOffline] = React.useState(false);
  React.useEffect(() => {
    const disconnected = () => setOffline(true);
    const connected = () => setOffline(false);
    setOffline(navigator.onLine === false);
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", connected);
    return () => {
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", connected);
    };
  }, []);
  const dirty = pendingMaterialOperations > 0 || Object.values(answers).some(value => !isSurveyAnswerEmpty(value));
  useSurveyUnsavedNavigation(!done && dirty, t("survey.public.leave"));
  const [page, setPage] = React.useState(0);
  const [singleStep, setSingleStep] = React.useState(false);
  const [submissionId] = React.useState(() => crypto.randomUUID());
  const uploadSession = React.useRef<Promise<string>>();
  const uploadToken = React.useRef<string>();
  const [attachmentNames, setAttachmentNames] = React.useState<Record<string, string>>({});
  const started = React.useRef(0);
  const previousAttempt = React.useRef<{ content: string; durationSeconds: number }>();
  const locked = React.useRef(false);
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    void surveyRequest<Published>(
      `/public/surveys/${encodeURIComponent(token)}`,
      { sessionToken: null },
    )
      .then((value) => {
        if (active) {
          started.current = performance.now();
          setData(value);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e : { key: "survey.runtimeError.network" });
      });
    return () => {
      active = false;
    };
  }, [token, loadAttempt]);
  const visible = visibleSurveyQuestions(data?.questions ?? [], answers);
  const pages = surveyQuestionPages(visible, singleStep);
  const questions = visible.filter(q => !isSurveyPageElement(q));
  const numbers = new Map(questions.map((q, index) => [q.id, index + 1]));
  const completed = new Set(questions.filter(q =>
    !isSurveyAnswerEmpty(answers[q.id]) && !validateSurveyAnswer(q, answers[q.id]).length,
  ).map(q => q.id));
  const required = questions.filter(q => q.required);
  const missing = required.filter(q => !completed.has(q.id));
  const remaining = missing.length;
  const invalidQuestions = questions.filter(q => errors[q.id]?.length);
  const flagged = questions.filter(q => marked.has(q.id));
  const currentPage = Math.min(page, pages.length - 1);
  const stepQuestion = singleStep && pages[currentPage]?.find(q => !isSurveyPageElement(q));
  const [returnPoint, setReturnPoint] = React.useState<{ index: number; ids: Set<string> }>();
  const originalPage = returnPoint ? pages.findIndex(items => items.some(q => returnPoint.ids.has(q.id))) : -1;
  const returnPage = originalPage >= 0 ? originalPage : Math.min(returnPoint?.index ?? currentPage, pages.length - 1);
  const returnQuestion = singleStep && pages[returnPage]?.find(q => numbers.has(q.id));
  const pageBody = React.useRef<HTMLFieldSetElement>(null);
  const pageIndicator = React.useRef<HTMLParagraphElement>(null);
  const focusAfterNavigation = React.useRef<{ questionId?: string }>();
  React.useEffect(() => {
    const destination = focusAfterNavigation.current;
    if (!destination) return;
    const target = destination.questionId ? document.getElementById(`answer-${destination.questionId}`) : null;
    (target ?? pageIndicator.current)?.focus({ preventScroll: true });
    (target ?? pageBody.current)?.scrollIntoView?.({ block: target ? "center" : "start" });
    focusAfterNavigation.current = undefined;
  }, [currentPage, singleStep]);

  function navigatePage(next: number, questionId?: string) {
    setCleared(undefined);
    setReturnPoint(undefined);
    focusAfterNavigation.current = { questionId };
    setPage(next);
  }

  async function getUploadToken() {
    if (!uploadSession.current)
      uploadSession.current = surveyRequest<{ uploadSessionToken: string }>(
        `/public/surveys/${encodeURIComponent(token)}/upload-sessions`,
        { method: "POST", sessionToken: null, body: { submissionId } },
      )
        .then((result) => {
          uploadToken.current = result.uploadSessionToken;
          return result.uploadSessionToken;
        })
        .catch((err) => {
          uploadSession.current = undefined;
          throw err;
        });
    return uploadSession.current;
  }
  const upload: SurveyUpload = async (file, questionId) => {
    setPendingMaterialOperations((n) => n + 1);
    try {
      const session = await getUploadToken();
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(
        apiUrl(
          `/public/surveys/${encodeURIComponent(token)}/upload-sessions/${encodeURIComponent(session)}/questions/${encodeURIComponent(questionId)}/attachments`,
        ),
        { method: "POST", body },
      );
      if (!response.ok) throw new Error(t("studioSuite.survey.uploadFailed"));
      const result = (await response.json()) as {
        attachmentId: string;
        name: string;
      };
      if (typeof result?.attachmentId !== "string" || !result.attachmentId.trim() ||
          typeof result.name !== "string" || !result.name.trim()) {
        throw new Error(t("studioSuite.survey.uploadFailed"));
      }
      setAttachmentNames(current => ({ ...current, [result.attachmentId]: result.name }));
      return { id: result.attachmentId, name: result.name };
    } finally {
      setPendingMaterialOperations((n) => n - 1);
    }
  };
  const removeUpload: SurveyRemoveUpload = async (id, questionId) => {
    setPendingMaterialOperations(n => n + 1);
    try {
      const session = await getUploadToken();
      await surveyRequest(
        `/public/surveys/${encodeURIComponent(token)}/upload-sessions/${encodeURIComponent(session)}/questions/${encodeURIComponent(questionId)}/attachments/${encodeURIComponent(id)}`,
        { method: "DELETE", sessionToken: null },
      );
    } finally {
      setPendingMaterialOperations(n => n - 1);
    }
  };
  function focusQuestion(question: survey.SurveyWorkflowQuestion, edit = false, value = answers[question.id]) {
    if (question.id !== cleared?.id) setCleared(undefined);
    const targetPage = pages.findIndex(items => items.some(q => q.id === question.id));
    if (edit && targetPage >= 0 && targetPage !== currentPage) {
      setReturnPoint({ index: currentPage, ids: new Set(pages[currentPage]!.map(q => q.id)) });
    }
    lastEdited.current = question.id;
    if (targetPage >= 0) setPage(targetPage);
    requestAnimationFrame(() => {
      const invalid = participantFieldIssues(question, value).keys().next().value;
      const id = invalid ? `answer-${question.id}-${invalid}` : `answer-${question.id}`;
      const element = document.getElementById(id);
      element?.scrollIntoView?.({ block: "center" });
      // A comma-separated selector returns the first DOM match, even before the checked option.
      const control = edit ? element?.querySelector<HTMLElement>("input:checked:enabled")
        ?? element?.querySelector<HTMLElement>("textarea:enabled, select:enabled, input:enabled:not([type=hidden]):not([type=search])") : null;
      (control ?? element)?.focus({ preventScroll: true });
    });
  }
  function nextFlag() {
    const items = pages[currentPage]!;
    const anchor = items.find(q => q.id === lastEdited.current) ?? stepQuestion;
    const first = items.find(q => numbers.has(q.id));
    const after = anchor ? numbers.get(anchor.id)! : first ? numbers.get(first.id)! - 1 : 0;
    const next = flagged.find(q => numbers.get(q.id)! > after) ?? flagged[0];
    if (next) focusQuestion(next, true);
  }
  const directoryTitle = locale === "en" ? "Question directory" : "题目目录";
  function directoryEntry(q: survey.SurveyWorkflowQuestion) {
    const state = [
      marked.has(q.id) && t("survey.public.marked"),
      errors[q.id]?.length && t("survey.public.needsCheck"),
    ].filter(Boolean);
    const status = completed.has(q.id) ? " ✓" : q.required ? " *" : "";
    return [`Q${numbers.get(q.id)} · ${q.title}${status}`, ...state].join(" · ");
  }
  function validate(items: survey.SurveyWorkflowQuestion[]) {
    const next: Record<string, string[]> = Object.fromEntries(
      items
        .filter((q) => !isSurveyPageElement(q))
        .map((q) => [q.id, validateSurveyAnswer(q, answers[q.id])])
        .filter(([, messages]) => (messages as string[]).length),
    );
    setErrors(previous => mergePageErrors(visible, items, previous, next));
    const first = items.find(q => next[q.id]?.length);
    if (first) {
      setError(null);
      focusQuestion(first);
      return false;
    }
    setError(null);
    return true;
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked.current || pendingMaterialOperations || !data) return;
    if (currentPage < pages.length - 1) {
      if (validate(pages[currentPage]!)) navigatePage(currentPage + 1);
      return;
    }
    if (offline || !validate(visible)) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const payload = {
        submissionId,
        ...(uploadToken.current ? { uploadSessionToken: uploadToken.current } : {}),
        // Undo re-inserts an object key. Keep the request in survey order even after a lost receipt.
        answers: questions
          .filter(({ id }) => Object.prototype.hasOwnProperty.call(answers, id))
          .map(({ id }) => ({ questionId: id, value: answers[id]! })),
      };
      // The server hashes the full request. Retrying after a lost receipt must
      // replay even the original duration, while corrected answers use a new time.
      const content = JSON.stringify(payload);
      if (previousAttempt.current?.content !== content) {
        previousAttempt.current = {
          content,
          durationSeconds: Math.min(
            SurveySubmissionInputSchema.shape.durationSeconds.removeDefault().maxValue ?? Infinity,
            Math.max(0, Math.floor((performance.now() - started.current) / 1000)),
          ),
        };
      }
      const result = await surveyRequest<{ replayed?: boolean }>(
        `/public/surveys/${encodeURIComponent(token)}/responses`,
        {
          method: "POST",
          sessionToken: null,
          body: { ...payload, durationSeconds: previousAttempt.current.durationSeconds },
        },
      );
      // Retain only counts from this submission's visible questions, never an answer or a receipt ID.
      setReceipt({
        answered: completed.size,
        skipped: questions.filter(q => !q.required && !completed.has(q.id)).length,
        replayed: result?.replayed === true,
      });
      previousAttempt.current = undefined;
      uploadSession.current = undefined;
      uploadToken.current = undefined;
      setAttachmentNames({});
      setAnswers({});
      setCleared(undefined);
      setMarked(new Set());
    } catch (err) {
      setError(err instanceof Error ? err : { key: "survey.public.submitFailed" });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const deadline = data?.expiresAt ? new Date(data.expiresAt) : null;
  const errorMessage = error instanceof Error
    ? displaySurveyRuntimeError(error, t, locale)
    : error && displaySurveyMessage(error, t, locale);
  const requiredStatus = !required.length
    ? t("survey.public.optional")
    : remaining
      ? t("survey.public.remaining", { count: remaining })
      : t("survey.public.requiredDone");

  return (
    <main className="min-h-screen bg-muted text-card-foreground sm:px-5 sm:py-8">
      <div className="mx-auto max-w-2xl break-words bg-card max-sm:min-h-screen sm:rounded-container sm:border sm:border-border">
        <header className="space-y-4 px-5 pb-5 pt-4 sm:px-9 sm:pt-7">
          <div className="flex items-center justify-between gap-3 text-13 font-medium">
            {data?.anonymity === "anonymous" && (
              <span className="inline-flex items-center gap-1.5">
                <Shield aria-hidden="true" className="size-4" />
                {t("survey.public.anonymous")}
              </span>
            )}
            {data?.anonymity === "identified" && (
              <span className="inline-flex items-center gap-1.5">
                <UserRound aria-hidden="true" className="size-4" />
                {t("survey.public.identified")}
              </span>
            )}
            <LanguageSwitcher className="ml-auto min-h-9" />
          </div>
          <h1 className="text-balance text-24 font-semibold tracking-tight">{data?.title ?? t("survey.public.title")}</h1>
          {data && !done && (
            <div className="space-y-2 text-13 text-muted-foreground">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {deadline && Number.isFinite(deadline.getTime()) && (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <CalendarClock aria-hidden="true" className="size-4" />
                    {t("survey.public.closes")}
                    <time dateTime={data.expiresAt}>
                      {deadline.toLocaleString(locale, {
                        year: "numeric", month: "short", day: "numeric",
                        hour: "2-digit", minute: "2-digit", timeZoneName: "short",
                      })}
                    </time>
                  </span>
                )}
                {data.responseLimitScope === "browser" && <span>{t("survey.public.limit")}</span>}
              </div>
              <p>{t("survey.public.privacy")}</p>
              {data.questions.filter(q => !isSurveyPageElement(q)).length > 1 && (
                <Button type="button" variant="outline" disabled={busy || !!pendingMaterialOperations}
                  onClick={() => {
                    const nextPages = surveyQuestionPages(visible, !singleStep);
                    setSingleStep(!singleStep);
                    if (stepQuestion) lastEdited.current = stepQuestion.id;
                    navigatePage(pageForItems(nextPages, pages[currentPage]!, lastEdited.current), stepQuestion ? stepQuestion.id : undefined);
                  }}>
                  {t(singleStep ? "survey.public.byPage" : "survey.public.singleStep")}
                </Button>
              )}
              {data.anonymity === "anonymous" && questions.some(mayIdentifyParticipant) && (
                <p className="text-warning">{t("survey.public.anonymousWarning")}</p>
              )}
            </div>
          )}
        </header>
        {done ? (
          <section ref={confirmation} tabIndex={-1} role="status" className="min-w-0 space-y-4 px-5 py-12 text-center text-16 sm:px-9">
            <CircleCheck aria-hidden="true" className="mx-auto size-10 text-primary" />
            <h2 className="text-18 font-semibold">{locale === "en" ? "Response submitted" : "答卷已提交"}</h2>
            {receipt ? (
              <div className="space-y-2 text-13 text-muted-foreground">
                {receipt.replayed && <p>{locale === "en"
                  ? "Your original response was received. This retry was not counted twice."
                  : "已收到原答卷，本次重试未重复计入。"}</p>}
                <p className="text-balance tabular-nums">{locale === "en"
                  ? `Answered ${receipt.answered} · Optional questions skipped ${receipt.skipped}`
                  : `本次已答 ${receipt.answered} 题 · 跳过 ${receipt.skipped} 道选答题`}</p>
              </div>
            ) : <p className="text-13 text-muted-foreground">{t("survey.public.previousSubmission")}</p>}
            <SurveySuccessMarkdown markdown={data?.successMessageMarkdown ?? t("survey.public.success")} />
          </section>
        ) : data ? (
          <form noValidate onSubmit={(event) => void submit(event)} onKeyDown={event => {
            const input = event.target;
            if (event.key === "Enter" && !event.nativeEvent.isComposing && input instanceof HTMLInputElement &&
              ["text", "number", "email", "tel", "url", "search", "date", "time", "datetime-local"].includes(input.type)) event.preventDefault();
          }}>
            <div className="sticky top-0 z-10 space-y-2 border-y border-border bg-card px-5 py-3 sm:px-9">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-13 tabular-nums">
                <p className="font-medium">{t("survey.public.completed", { answered: completed.size, total: questions.length })}</p>
                {!singleStep && pages.length === 1 && questions.length > 1 && (
                  <select aria-label={directoryTitle} value="" disabled={busy || !!pendingMaterialOperations}
                    className={cn("h-8 min-w-0 max-w-full cursor-pointer rounded-control border border-input bg-background px-2 text-13",
                      locale === "en" ? "w-44" : "w-24")}
                    onChange={event => {
                      const target = questions.find(q => q.id === event.target.value);
                      if (target) focusQuestion(target, true);
                    }}>
                    <option value="" disabled>{directoryTitle}</option>
                    {questions.map(q => <option key={q.id} value={q.id}>{directoryEntry(q)}</option>)}
                  </select>
                )}
                {flagged.length > 0 && (
                  <button type="button" className="inline-flex min-h-8 items-center gap-1 rounded-control px-1 text-accent-foreground transition-colors hover:bg-muted"
                    disabled={busy || !!pendingMaterialOperations} onClick={nextFlag}>
                    <Flag className="size-3.5 fill-current" aria-hidden />
                    {locale === "en" ? `Next flagged (${flagged.length})` : `下一处标记（${flagged.length}）`}
                  </button>
                )}
                <p className="text-muted-foreground">
                  {required.length > 0 && <span aria-hidden="true" className="mr-1">*</span>}
                  {missing[0] ? (
                    <button type="button" className="text-accent-foreground underline underline-offset-4"
                      title={locale === "en" ? "Go to the first incomplete required question" : "定位首道未完成的必答题"}
                      disabled={busy || !!pendingMaterialOperations}
                      onClick={() => focusQuestion(missing[0]!, true)}>
                      {requiredStatus}
                    </button>
                  ) : requiredStatus}
                </p>
              </div>
              {pages.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label={singleStep ? directoryTitle : t("survey.public.directory")} value={currentPage}
                    className="h-9 min-w-0 max-w-full rounded-control border border-input bg-background px-2 text-13"
                    disabled={busy || !!pendingMaterialOperations} onChange={e => navigatePage(Number(e.target.value))}>
                    {pages.map((items, index) => {
                      const q = singleStep && items.find(item => numbers.has(item.id));
                      return (
                        <option key={index} value={index}>
                          {q ? directoryEntry(q) : t("survey.public.pageOverview", {
                            page: index + 1,
                            count: items.filter(item => completed.has(item.id)).length,
                            total: items.filter(item => numbers.has(item.id)).length,
                          })}
                        </option>
                      );
                    })}
                  </select>
                  {returnPage !== currentPage && (
                    <Button type="button" size="sm" variant="outline" onClick={() => navigatePage(returnPage)}
                      disabled={busy || !!pendingMaterialOperations}>
                      {returnQuestion
                        ? (locale === "en" ? `Return to Q${numbers.get(returnQuestion.id)}` : `返回第 ${numbers.get(returnQuestion.id)} 题`)
                        : t("survey.public.returnPage", { page: returnPage + 1 })}
                    </Button>
                  )}
                </div>
              )}
              {!!pendingMaterialOperations && (
                <p aria-live="polite" className="text-13 text-muted-foreground">
                  {locale === "en" ? "Processing uploads. Navigation and submission will resume when ready." : "正在处理附件，完成后可以继续翻页或提交。"}
                </p>
              )}
              {offline && <p className="text-13 text-warning" role="alert">{t("survey.public.offline")}</p>}
              {questions.length > 0 && (
                <Progress label={t("survey.public.progress")} value={completed.size} max={questions.length} />
              )}
            </div>
            <fieldset ref={pageBody} disabled={busy} className="min-w-0 scroll-mt-36 px-5 sm:px-9">
              {(singleStep || pages.length > 1) && (
                <p ref={pageIndicator} tabIndex={-1} className="mt-5 text-13 font-medium text-muted-foreground" aria-live="polite">
                  {stepQuestion
                    ? t("survey.public.stepCount", { index: numbers.get(stepQuestion.id)!, count: questions.length })
                    : t("survey.public.page", { page: currentPage + 1, count: pages.length })}
                </p>
              )}
              <div className="divide-y divide-border">
                {(pages[currentPage] ?? []).map((question) => {
                  const number = numbers.get(question.id);
                  return (
                    <div key={question.id} className="flex min-w-0 items-start gap-2 py-6 sm:gap-4"
                      onFocusCapture={() => { if (cleared && cleared.id !== question.id) setCleared(undefined); }}>
                      {number !== undefined && (
                        <div className="flex shrink-0 flex-col items-center gap-1">
                        <span aria-hidden="true" className={cn(
                          "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-control px-1 text-12 font-semibold tabular-nums",
                          errors[question.id]?.length ? "bg-destructive text-destructive-foreground"
                            : completed.has(question.id) ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                        )}>
                          {number}
                        </span>
                        <Button type="button" size="icon" variant="ghost" className="size-8 text-muted-foreground"
                          aria-label={t(marked.has(question.id) ? "survey.public.unmark" : "survey.public.mark", { number })}
                          aria-pressed={marked.has(question.id)}
                          onClick={() => setMarked(previous => {
                            const next = new Set(previous);
                            if (next.has(question.id)) next.delete(question.id);
                            else next.add(question.id);
                            return next;
                          })}>
                          <Flag aria-hidden className={cn("size-4", marked.has(question.id) && "fill-primary text-primary")} />
                        </Button>
                        </div>
                      )}
                      <div className="min-w-0 flex-1 [&_input]:accent-primary [&_legend]:max-w-full max-sm:[&_input]:text-16 max-sm:[&_textarea]:text-16">
                        <SurveyQuestionRenderer
                          participant
                          question={question}
                          shuffleSeed={submissionId}
                          value={answers[question.id]}
                          errors={errors[question.id]?.map(message => displaySurveyAnswerMessage(question, message, t))}
                          upload={upload}
                          attachmentNames={attachmentNames}
                          removeUpload={removeUpload}
                          onPreparationChange={active => setPendingMaterialOperations(count => count + (active ? 1 : -1))}
                          onChange={(value) => {
                            setCleared(undefined);
                            lastEdited.current = question.id;
                            setAnswers(current => ({ ...current, [question.id]: value }));
                            if (errors[question.id]?.length) {
                              const messages = validateSurveyAnswer(question, value);
                              setErrors(current => ({ ...current, [question.id]: messages }));
                            }
                          }}
                        />
                        {!isSurveyAnswerEmpty(answers[question.id]) &&
                          !["file", "signature"].includes(question.type) && (singleStep || !question.required) && (
                            <Button type="button" variant="ghost" size="sm" className="mt-2 text-muted-foreground"
                              aria-describedby={`answer-title-${question.id}`}
                              onClick={() => {
                                lastEdited.current = question.id;
                                setCleared({ id: question.id, value: answers[question.id]!, hadErrors: !!errors[question.id]?.length });
                                setAnswers(current => {
                                  const next = { ...current };
                                  delete next[question.id];
                                  return next;
                                });
                                setErrors(current => ({ ...current, [question.id]: [] }));
                                document.getElementById(`answer-${question.id}`)?.focus();
                              }}>
                              {t(!singleStep && ["single", "image_single", "scale", "nps", "rating", "slider", "ranking", "matrix_single", "matrix_scale"].includes(question.type)
                                ? "survey.public.clearChoice" : "survey.public.clearAnswer")}
                            </Button>
                          )}
                        {cleared?.id === question.id && (
                          <Button type="button" variant="ghost" size="sm" className="mt-2 text-accent-foreground"
                            aria-describedby={`answer-title-${question.id}`}
                            onClick={() => {
                              const messages = cleared.hadErrors || errors[question.id]?.length
                                ? validateSurveyAnswer(question, cleared.value) : [];
                              setAnswers(current => ({ ...current, [question.id]: cleared.value }));
                              setErrors(current => ({ ...current, [question.id]: messages }));
                              setCleared(undefined);
                              focusQuestion(question, true, cleared.value);
                            }}>
                            {locale === "en" ? "Undo clear" : "撤销清除"}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {!!invalidQuestions.length && (
                <div role="alert" className="space-y-2 py-3 text-13 text-destructive">
                  <p>{t("survey.public.checkAnswers")}</p>
                  <div className="flex flex-wrap gap-2">
                    {invalidQuestions.map(question => (
                      <Button key={question.id} type="button" variant="outline" disabled={!!pendingMaterialOperations} onClick={() => focusQuestion(question)}>
                        {t("survey.public.jump", { number: numbers.get(question.id)! })}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {error && (
                <p ref={submitFailure} tabIndex={-1} role="alert" className="pb-4 text-13 text-destructive">
                  {errorMessage}
                  <span className="mt-1 block text-muted-foreground">
                    {locale === "en"
                      ? "Your answers are still on this page. Keep it open and do not refresh."
                      : "回答仍保留在本页，请勿刷新或关闭。"}
                    {error instanceof Error && error.message === surveyRuntimeMessages.network && !(error.cause instanceof ApiError) &&
                      (locale === "en" ? " Submit again when you reconnect." : "网络恢复后可再次提交。")}
                  </span>
                </p>
              )}
              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border py-5">
                <AnswerReview questions={questions} answers={answers} names={attachmentNames} completed={completed} marked={marked}
                  disabled={busy || !!pendingMaterialOperations} onNavigate={q => focusQuestion(q, true)} />
                {currentPage > 0 && (
                  <Button type="button" size="lg" variant="outline" className="mr-auto"
                    onClick={() => navigatePage(currentPage - 1)} disabled={!!pendingMaterialOperations}>
                    {t(singleStep ? "survey.public.previousQuestion" : "survey.public.previous")}
                  </Button>
                )}
                {currentPage < pages.length - 1 ? (
                  <Button variant="primary" type="submit" size="lg" className="max-sm:flex-1" disabled={!!pendingMaterialOperations}>
                    {t(singleStep ? "survey.public.nextQuestion" : "survey.public.next")}
                  </Button>
                ) : (
                  <Button variant="primary" type="submit" size="lg" className="max-sm:flex-1" aria-busy={busy} disabled={offline || busy || !!pendingMaterialOperations}>
                    {busy ? t("survey.public.submitting") : t("survey.public.submit")}
                  </Button>
                )}
              </div>
            </fieldset>
          </form>
        ) : error ? (
          <div className="space-y-4 px-5 pb-8 sm:px-9">
            <p role="alert" className="text-14 text-destructive">{errorMessage}</p>
            <Button type="button" size="lg" variant="outline" onClick={() => {
              setError(null);
              setLoadAttempt(attempt => attempt + 1);
            }}>{t("survey.public.retry")}</Button>
          </div>
        ) : (
          <p className="px-5 pb-8 text-14 text-muted-foreground sm:px-9">{t("survey.public.loading")}</p>
        )}
      </div>
    </main>
  );
}
