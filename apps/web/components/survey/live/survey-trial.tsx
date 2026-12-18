"use client";

import * as React from "react";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import {
  formatSurveyAnswer,
  isSurveyAnswerEmpty,
  isSurveyPageElement,
  SURVEY_OTHER_OPTION_ID,
  surveySelectedValues,
  surveyChoices,
  validateSurveyAnswer,
  visibleSurveyQuestions,
  type SurveyAnswerValue,
  type SurveyWorkflowQuestion as Question,
} from "@repo/contracts/survey-question-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { displaySurveyAnswerMessage } from "@/lib/survey/display-answer-message";
import { surveyQuestionPages } from "@/lib/survey/question-pages";
import { SurveyQuestionRenderer } from "./question-renderer";

const deviceIcons = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };
type Device = keyof typeof deviceIcons;
type Preview = { device: Device; onDevice: (device: Device) => void };

export function DevicePicker({ device, onDevice }: Preview) {
  const { t, locale } = useI18n();
  return (
    <div className="flex flex-wrap justify-center gap-1">
      {(["desktop", "tablet", "mobile"] as const).map(size => {
        const Icon = deviceIcons[size];
        return (
          <Button key={size} type="button" size="sm" variant="ghost" className={`px-1.5 sm:px-2.5 ${device === size ? "bg-card text-accent-foreground shadow-sm ring-1 ring-border" : ""}`}
            title={t(`survey.design.${size}`)} aria-pressed={device === size} onClick={() => onDevice(size)}>
            <Icon aria-hidden className="size-4" />
            <span className={locale === "en" ? "sr-only sm:not-sr-only lg:sr-only xl:not-sr-only" : undefined}>
              {t(`survey.design.${size}`)}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

const material = (q: Question) => q.type === "file" || q.type === "signature";

// Visibility always comes from the respondent contract. This lookup only explains skipped steps.
function skippedBy(questions: Question[], visible: Question[], answers: Record<string, SurveyAnswerValue>) {
  const byId = new Map<string, number>();
  const index = new Map(questions.map((q, i) => [q.id, i]));
  for (const q of visible) {
    const value = answers[q.id];
    if (!q.config?.jumpTo?.length || isSurveyAnswerEmpty(value) || validateSurveyAnswer(q, value).length) continue;
    const selected = surveySelectedValues(q, value);
    const jump = q.config.jumpTo.find(rule => selected.includes(rule.optionId));
    if (!jump) continue;
    const target = index.get(jump.targetId) ?? -1;
    for (let i = index.get(q.id)! + 1; i < target; i++) byId.set(questions[i]!.id, q.order);
  }
  return byId;
}

export function SurveyTrial({ device, onDevice, questions, surveyTitle, onExit }: Preview & {
  questions: Question[];
  surveyTitle?: string;
  onExit: (questionId?: string) => void;
}) {
  const { t, locale } = useI18n();
  const [answers, setAnswers] = React.useState<Record<string, SurveyAnswerValue>>({});
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [page, setPage] = React.useState(0);
  const [complete, setComplete] = React.useState(false);
  const heading = React.useRef<HTMLHeadingElement>(null);
  const indicator = React.useRef<HTMLParagraphElement>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const firstError = React.useRef<string | null>(null);
  const visible = visibleSurveyQuestions(questions, answers);
  const visibleSet = new Set(visible);
  const skipped = skippedBy(questions, visible, answers);
  const pages = surveyQuestionPages(visible);
  const current = Math.min(page, pages.length - 1);
  const items = pages[current]!;
  const last = current === pages.length - 1;
  const fields = questions.filter(q => !isSurveyPageElement(q));
  const answered = visible.filter(q => !isSurveyPageElement(q) && !material(q) && !isSurveyAnswerEmpty(answers[q.id]));

  React.useLayoutEffect(() => {
    if (!firstError.current) {
      (complete ? scroller.current : heading.current)?.focus({ preventScroll: true });
      if (scroller.current) scroller.current.scrollTop = 0;
    }
  }, [complete]);
  React.useLayoutEffect(() => {
    if (firstError.current) {
      const target = document.getElementById(`answer-${firstError.current}`);
      firstError.current = null;
      target?.focus();
      target?.scrollIntoView?.({ block: "center" });
    }
  }, [errors]);
  function navigate(next: number) {
    setPage(next);
    indicator.current?.focus({ preventScroll: true });
    if (scroller.current) scroller.current.scrollTop = 0;
  }
  function advance() {
    const invalid: Record<string, string[]> = {};
    let first: Question | undefined;
    for (const q of last ? visible : items) {
      if (isSurveyPageElement(q) || material(q)) continue;
      const messages = validateSurveyAnswer(q, answers[q.id]);
      if (messages.length) {
        invalid[q.id] = messages;
        first ??= q;
      }
    }
    setErrors(invalid);
    if (first) {
      const target = first;
      firstError.current = target.id;
      setPage(pages.findIndex(group => group.includes(target)));
    } else if (last) setComplete(true);
    else navigate(current + 1);
  }
  function reviewAnswer(question: Question) {
    const answer = answers[question.id];
    if (question.config?.other && typeof answer === "object" && !Array.isArray(answer) && answer.other) {
      const labels = new Map(surveyChoices(question).map(item => [item.id, item.label]));
      labels.set(SURVEY_OTHER_OPTION_ID, t("survey.design.other"));
      const selected = surveySelectedValues(question, answer).map(id => labels.get(id) ?? id);
      return [selected.join(locale === "en" ? ", " : "、"), answer.other].join(" · ");
    }
    return formatSurveyAnswer(question, answer);
  }
  function restart() {
    setComplete(false);
    setAnswers({});
    setErrors({});
    setPage(0);
  }

  return (
    <section aria-label={t("survey.design.trial")} className="flex min-h-0 flex-1 flex-col bg-muted/30 p-2 sm:p-5 lg:h-full lg:overflow-hidden">
      <div className="mx-auto flex w-full max-w-4xl shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-3">
        <div>
          <p className="text-12 font-medium text-muted-foreground">{t("survey.design.trialHint")}</p>
          <h2 ref={heading} tabIndex={-1} className="mt-1 text-18 font-semibold">{t("survey.design.trialMode")}</h2>
        </div>
        <DevicePicker device={device} onDevice={onDevice} />
        <Button type="button" variant="outline" onClick={() => onExit()}>{t("survey.design.exitTrial")}</Button>
      </div>
      <div ref={scroller} tabIndex={-1} className={`relative mx-auto w-full flex-1 overflow-y-auto survey-scrollbar bg-background px-4 py-6 ${device === "mobile" ? "max-w-sm" : device === "tablet" ? "max-w-2xl" : "max-w-4xl"}`}>
        <div className="mx-auto space-y-6">
          <header className="border-b border-border pb-5 text-center">
            <h1 className="break-words text-20 font-semibold tracking-tight sm:text-24">{surveyTitle || t("survey.design.untitledSurvey")}</h1>
            {!complete && <p className="mt-2 text-12 text-muted-foreground">{t("survey.design.trialInstructions")}</p>}
          </header>
          {visible.some(material) && <p className="text-12 text-muted-foreground">{t("survey.design.trialMaterials")}</p>}
          {complete ? (
            <section aria-label={t("survey.design.trialResult")} className="space-y-4">
              <h2 className="text-16 font-semibold">{t("survey.design.trialResult")}</h2>
              <p className="text-13 text-muted-foreground">{t("survey.design.trialLocal", { count: answered.length })}</p>
              <dl className="divide-y divide-border">
                {answered.map(q => (
                  <div key={q.id} className="space-y-1 break-words py-3">
                    <dt className="text-13 text-muted-foreground">{q.title}</dt>
                    <dd className="whitespace-pre-wrap text-14">{reviewAnswer(q)}</dd>
                  </div>
                ))}
              </dl>
              <Button type="button" onClick={restart}>{t("survey.design.restartTrial")}</Button>
            </section>
          ) : (
            <>
              {!!fields.length && (
                <details className="rounded-md border border-border px-3 text-13">
                  <summary className="cursor-pointer py-3 font-medium">{t("survey.design.trialRoute")}</summary>
                  <ol aria-label={t("survey.design.trialRoute")} className="max-h-64 divide-y divide-border overflow-auto">
                    {fields.map(q => {
                      const title = q.title || t("survey.design.untitledQuestion");
                      return (
                        <li key={q.id} className="flex items-center justify-between gap-2">
                          <button type="button" aria-label={t("survey.design.editFromTrial", { title })}
                            className="min-w-0 break-words py-2 text-left text-primary transition-colors hover:text-foreground hover:underline" onClick={() => onExit(q.id)}>
                            {q.order}. {title}
                          </button>
                          <span className="max-w-[50%] shrink-0 text-right text-12 text-muted-foreground">
                            {visibleSet.has(q) ? t("survey.design.trialShown")
                              : skipped.has(q.id) ? t("survey.design.trialSkipped", { index: skipped.get(q.id)! })
                              : t("survey.design.trialHidden")}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </details>
              )}
              {pages.length > 1 && (
                <p ref={indicator} tabIndex={-1} className="text-12 text-muted-foreground" aria-live="polite">
                  {t("survey.design.pageCount", { page: current + 1, total: pages.length })}
                </p>
              )}
              {items.length ? items.map(q => (
                <SurveyQuestionRenderer key={q.id} question={q} value={answers[q.id]}
                  errors={errors[q.id]?.map(message => displaySurveyAnswerMessage(q, message, t))}
                  onChange={value => {
                    setAnswers(previous => ({ ...previous, [q.id]: value }));
                    if (errors[q.id]?.length) {
                      setErrors(previous => ({ ...previous, [q.id]: validateSurveyAnswer(q, value) }));
                    }
                  }} />
              )) : <p className="py-16 text-center text-13 text-muted-foreground">{t("survey.design.trialEmpty")}</p>}
              {items.length > 0 && (
                <div className="flex flex-wrap gap-3 border-t border-border pt-5">
                  {current > 0 && (
                    <Button type="button" variant="outline" onClick={() => navigate(current - 1)}>
                      {t("survey.design.previousPage")}
                    </Button>
                  )}
                  <Button type="button" onClick={advance}>
                    {t(last ? "survey.design.finishTrial" : "survey.design.nextPage")}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
