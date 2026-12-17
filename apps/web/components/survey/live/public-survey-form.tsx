"use client";
import { surveyQuestionPages } from "@/lib/survey/question-pages";
import { useI18n } from "@/lib/i18n/provider";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { displaySurveyRuntimeError } from "@/lib/survey/display-runtime-error";
import { displaySurveyMessage, type SurveyDisplayMessage } from "@/lib/survey/display-message";
import { displaySurveyAnswerMessage } from "@/lib/survey/display-answer-message";
import * as React from "react";
import type { survey } from "@repo/contracts";
import { SurveySubmissionInputSchema } from "@repo/contracts/survey-runtime";
import {
  validateSurveyAnswer,
  visibleSurveyQuestions,
  type SurveyAnswerValue,
} from "@repo/contracts/survey-question-types";
import { guestAwareSurveyRequest as surveyRequest } from "@/lib/survey-guest-runtime";
import { apiUrl } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { SurveyQuestionRenderer } from "./question-renderer";
import type { SurveyUpload, SurveyRemoveUpload } from "./question-material";
import { SurveySuccessMarkdown } from './success-markdown';
type Published = {
  id: string;
  title: string;
  questions: survey.SurveyWorkflowQuestion[];
  version: number;
  expiresAt: string;
  alreadySubmitted?: boolean;
  successMessageMarkdown?: string;
};
export function PublicSurveyForm({ token }: { token: string }) {
  const { t, locale } = useI18n();
  const [data, setData] = React.useState<Published | null>(null);
  const [answers, setAnswers] = React.useState<
    Record<string, SurveyAnswerValue>
  >({});
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [error, setError] = React.useState<Error | SurveyDisplayMessage | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [pendingMaterialOperations, setPendingMaterialOperations] = React.useState(0);
  const [done, setDone] = React.useState(false);
  const submittedHere = React.useRef(false);
  const confirmation = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (done && submittedHere.current) confirmation.current?.focus();
  }, [done]);
  const [page, setPage] = React.useState(0);
  const [submissionId] = React.useState(() => crypto.randomUUID());
  const uploadSession = React.useRef<Promise<string>>();
  const uploadToken = React.useRef<string>();
  const [attachmentNames, setAttachmentNames] = React.useState<Record<string, string>>({});
  const started = React.useRef(0);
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
          setDone(!!value.alreadySubmitted);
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
  const pages = surveyQuestionPages(visible);
  const hasValidationErrors = visible.some(question => errors[question.id]?.length);
  const currentPage = Math.min(page, pages.length - 1);
  const pageIndicator = React.useRef<HTMLParagraphElement>(null);
  const focusAfterNavigation = React.useRef(false);
  React.useEffect(() => {
    if (focusAfterNavigation.current) {
      pageIndicator.current?.focus();
      focusAfterNavigation.current = false;
    }
  }, [currentPage]);

  function navigatePage(next: number) {
    focusAfterNavigation.current = true;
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
  function validate(questions: survey.SurveyWorkflowQuestion[]) {
    const next: Record<string, string[]> = Object.fromEntries(
      questions
        .filter((q) => q.type !== "description" && q.type !== "page_break")
        .map((q) => [q.id, validateSurveyAnswer(q, answers[q.id])])
        .filter(([, messages]) => (messages as string[]).length),
    );
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      setError(null);
      const targetPage = pages.findIndex((items) =>
        items.some((q) => q.id === first),
      );
      if (targetPage >= 0) setPage(targetPage);
      requestAnimationFrame(() => {
        const question = questions.find((item) => item.id === first);
        if (!question) return;
        const key = question.type.startsWith("matrix_") ? "rows" : "fields";
        const value = answers[first];
        const parts = value && typeof value === "object" && !Array.isArray(value) ? value : {};
        const invalid = question.config?.[key]?.find(field => {
          const part = parts[field.id];
          const isolated = { ...question, required: field.required ?? question.required,
            config: { ...question.config, [key]: [field] } };
          return validateSurveyAnswer(isolated, part === undefined ? {} : { [field.id]: part }).length > 0;
        });
        const element = document.getElementById(invalid ? `answer-${first}-${invalid.id}` : `answer-${first}`);
        element?.scrollIntoView?.({ behavior: "smooth", block: "center" });
        element?.focus();
      });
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
    if (!validate(visible)) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const ids = new Set(
        visible
          .filter((q) => q.type !== "description" && q.type !== "page_break")
          .map((q) => q.id),
      );
      await surveyRequest(
        `/public/surveys/${encodeURIComponent(token)}/responses`,
        {
          method: "POST",
          sessionToken: null,
          body: {
            submissionId,
            ...(uploadToken.current
              ? { uploadSessionToken: uploadToken.current }
              : {}),
            answers: Object.entries(answers)
              .filter(([id]) => ids.has(id))
              .map(([questionId, value]) => ({ questionId, value })),
            durationSeconds: Math.min(
              SurveySubmissionInputSchema.shape.durationSeconds.removeDefault().maxValue ?? Infinity,
              Math.max(0, Math.floor((performance.now() - started.current) / 1000)),
            ),
          },
        },
      );
      submittedHere.current = true;
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err : { key: "survey.public.submitFailed" });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-muted px-4 py-10">
      <div className="mx-auto max-w-2xl rounded-xl border border-border bg-card p-6 sm:p-10">
        <div className="mb-4 flex justify-end"><LanguageSwitcher /></div>
        <h1 className="text-24 font-semibold">{data?.title ?? t("survey.public.title")}</h1>
        {(error || hasValidationErrors) && (
          <p role="alert" className="mt-4 text-12 text-destructive">
            {error instanceof Error ? displaySurveyRuntimeError(error, t, locale) : error ? displaySurveyMessage(error, t, locale) : t("survey.public.checkAnswers")}
          </p>
        )}
        {!data && error && (
          <Button type="button" variant="outline" onClick={() => {
            setError(null);
            setLoadAttempt(attempt => attempt + 1);
          }}>{t("survey.public.retry")}</Button>
        )}
        {done ? (
          <section ref={confirmation} tabIndex={-1} role="status" className="py-12 text-center text-16">
            <SurveySuccessMarkdown markdown={data?.successMessageMarkdown ?? t("survey.public.success")}/>
          </section>
        ) : data ? (
          <form noValidate onSubmit={(event) => void submit(event)}>
            <p className="mb-8 mt-3 text-12 text-muted-foreground">
              {t("survey.public.intro", { count: visible.filter(q => q.type !== "description" && q.type !== "page_break").length })}
            </p>
            {pages.length > 1 && (
              <p ref={pageIndicator} tabIndex={-1} className="mb-4 text-12" aria-live="polite">
                {t("survey.public.page", { page: currentPage + 1, count: pages.length })}
              </p>
            )}
            <fieldset disabled={busy} className="space-y-8">
              {(pages[currentPage] ?? []).map((question) => (
                <SurveyQuestionRenderer
                  key={question.id}
                  question={question}
                  shuffleSeed={submissionId}
                  value={answers[question.id]}
                  errors={errors[question.id]?.map(message => displaySurveyAnswerMessage(question, message, t))}
                  upload={upload}
                  attachmentNames={attachmentNames}
                  removeUpload={removeUpload}
                  onChange={(value) => {
                    setAnswers((current) => ({
                      ...current,
                      [question.id]: value,
                    }));
                    if (errors[question.id]?.length) {
                      const messages = validateSurveyAnswer(question, value);
                      setErrors(current => ({ ...current, [question.id]: messages }));
                    }
                  }}
                />
              ))}
              <div className="flex flex-wrap gap-3 max-sm:[&_button]:min-h-11">
                {currentPage > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => navigatePage(currentPage - 1)}
                  >
                    {t("survey.public.previous")}
                  </Button>
                )}
                {currentPage < pages.length - 1 ? (
                  <Button variant="primary" type="submit" disabled={!!pendingMaterialOperations}>
                    {t("survey.public.next")}
                  </Button>
                ) : (
                  <Button variant="primary" type="submit" aria-busy={busy} disabled={busy || !!pendingMaterialOperations}>
                    {busy ? t("survey.public.submitting") : t("survey.public.submit")}
                  </Button>
                )}
              </div>
            </fieldset>
          </form>
        ) : !error ? (
          <p className="py-8">{t("survey.public.loading")}</p>
        ) : null}
      </div>
    </main>
  );
}
