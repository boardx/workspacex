"use client";

import * as React from "react";
import { ArrowRight, Clock3, FileText, LockKeyhole, Monitor, Smartphone, Tablet } from "lucide-react";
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
import { Progress } from "@/components/ui/progress";
import { useI18n } from "@/lib/i18n/provider";
import { displaySurveyAnswerMessage } from "@/lib/survey/display-answer-message";
import { pageForItems, surveyQuestionPages } from "@/lib/survey/question-pages";
import { surveyQuestionTypeLabel } from "@/lib/survey/question-display";
import { assessPublishReadiness } from "@/lib/survey/publish-readiness";
import { SurveyQuestionRenderer } from "./question-renderer";
import { SurveyCitrus, hasCitrusCover } from "./survey-citrus";

const deviceIcons = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };
type Device = keyof typeof deviceIcons;
type Preview = { device: Device; onDevice: (device: Device) => void };

export function DevicePicker({ device, onDevice, compact }: Preview & { compact?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap justify-center gap-1">
      {(["desktop", "tablet", "mobile"] as const).map(size => {
        const Icon = deviceIcons[size];
        const label = t(`survey.design.${size}`);
        return (
          <Button key={size} type="button" size={compact ? "icon" : "sm"} aria-label={label} title={label} variant={device === size ? "secondary" : "ghost"}
            aria-pressed={device === size} onClick={() => onDevice(size)}>
            <Icon aria-hidden className="size-4" />{!compact && label}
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

export function SurveyTrial({ device, onDevice, questions, surveyTitle, summary, singleStep = false, onExit }: Preview & {
  questions: Question[];
  surveyTitle?: string;
  summary?: string;
  singleStep?: boolean;
  onExit: (questionId?: string) => void;
}) {
  const { t, locale } = useI18n();
  const [answers, setAnswers] = React.useState<Record<string, SurveyAnswerValue>>({});
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [page, setPage] = React.useState(0);
  const [focused, setFocused] = React.useState(singleStep);
  const [intro, setIntro] = React.useState(singleStep);
  const [complete, setComplete] = React.useState(false);
  const heading = React.useRef<HTMLHeadingElement>(null);
  const indicator = React.useRef<HTMLParagraphElement>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const activeStep = React.useRef<HTMLLIElement>(null);
  const firstError = React.useRef<string | null>(null);
  const visible = visibleSurveyQuestions(questions, answers);
  const visibleSet = new Set(visible);
  const skipped = skippedBy(questions, visible, answers);
  const pages = surveyQuestionPages(visible, focused);
  const current = Math.min(page, pages.length - 1);
  const items = pages[current]!;
  const last = current === pages.length - 1;
  const fields = questions.filter(q => !isSurveyPageElement(q));
  const step = focused && items.find(q => !isSurveyPageElement(q));
  const stepIndex = step ? fields.indexOf(step) + 1 : 0;
  const { estimatedSeconds } = assessPublishReadiness({ questions, blockers: [] });
  const answered = visible.filter(q => !isSurveyPageElement(q) && !material(q) && !isSurveyAnswerEmpty(answers[q.id]));

  React.useLayoutEffect(() => {
    // Scroll only the route list. On narrow screens it sits below the question.
    const item = activeStep.current;
    const list = item?.parentElement;
    if (!item || !list) return;
    const row = item.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [stepIndex, intro, complete]);
  React.useLayoutEffect(() => {
    if (!firstError.current) {
      (complete || intro ? scroller.current : indicator.current ?? heading.current)?.focus({ preventScroll: true });
      if (scroller.current) scroller.current.scrollTop = 0;
    }
  }, [complete, focused, intro]);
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
    setIntro(focused);
  }
  function switchMode() {
    const nextPages = surveyQuestionPages(visible, !focused);
    setIntro(!focused && current === 0 && !answered.length);
    setFocused(!focused);
    navigate(pageForItems(nextPages, items));
  }
  function clearAnswer(q: Question) {
    setAnswers(previous => {
      const next = { ...previous };
      delete next[q.id];
      return next;
    });
    setErrors(previous => ({ ...previous, [q.id]: [] }));
    document.getElementById(`answer-${q.id}`)?.focus();
  }

  const title = surveyTitle || t("survey.design.untitledSurvey");
  const path = (
    <ol aria-label={t("survey.design.trialRoute")} className="max-h-64 divide-y divide-border overflow-auto">
      {fields.map(q => {
        const name = q.title || t("survey.design.untitledQuestion");
        const active = !intro && step === q;
        return (
          <li key={q.id} ref={active ? activeStep : undefined} aria-current={active ? "step" : undefined}
            className={`flex items-center justify-between gap-2 rounded-control px-2 ${active ? "bg-accent font-medium text-accent-foreground" : ""}`}>
            <button type="button" aria-label={t("survey.design.editFromTrial", { title: name })}
              className="min-w-0 break-words py-2 text-left transition-colors hover:text-accent-foreground hover:underline" onClick={() => onExit(q.id)}>
              {q.order}. {name}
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
  );
  return (
    <section aria-label={t("survey.design.trial")} className="flex min-h-0 flex-1 flex-col bg-muted/30 lg:h-full lg:overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-3">
        <div>
          <h2 ref={heading} tabIndex={-1} className="text-16 font-semibold">{t("survey.design.trialMode")}</h2>
          <p className="text-12 text-muted-foreground">{t("survey.design.trialHint")}</p>
        </div>
        <DevicePicker device={device} onDevice={onDevice} />
        <div className="flex flex-wrap gap-2">
          {!complete && fields.length > 0 && (
            <Button type="button" variant="ghost" onClick={switchMode}>
              {t(focused ? "survey.public.byPage" : "survey.public.singleStep")}
            </Button>
          )}
          {focused && !intro && !complete && <Button type="button" variant="ghost" onClick={restart}>{t("survey.design.restartTrial")}</Button>}
          <Button type="button" variant="outline" onClick={() => onExit()}>{t("survey.design.exitTrial")}</Button>
        </div>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col items-stretch justify-center gap-4 p-2 sm:p-5 lg:flex-row">
        <div ref={scroller} tabIndex={-1} className={`relative survey-scrollbar mx-auto w-full min-w-0 overflow-y-auto bg-background shadow-sm ${device === "mobile" ? "max-w-sm rounded-3xl border-4 border-border" : device === "tablet" ? "max-w-2xl rounded-container border border-border" : "max-w-4xl rounded-container border border-border"}`}>
          <div className="flex min-h-full flex-col gap-5 break-words px-5 pt-6">
            {intro && !complete && (hasCitrusCover(title) ? (
              <div className="-mx-5 -mt-6 flex justify-center overflow-hidden bg-warning-tint">
                <SurveyCitrus className="h-52 w-full object-contain" />
              </div>
            ) : (
              <div className="flex min-h-36 items-center justify-center rounded-container bg-accent text-accent-foreground">
                <FileText aria-hidden className="size-10" />
              </div>
            ))}
            <header className={focused && !intro && !complete ? "sr-only" : "space-y-2 border-b border-border pb-5"}>
              {intro && estimatedSeconds !== null && <p className="flex items-center gap-2 text-13 text-muted-foreground">
                <Clock3 aria-hidden className="size-4" />
                {t("survey.public.trialTime", { count: Math.ceil(estimatedSeconds / 60) })}
              </p>}
              <h1 className="break-words text-20 font-semibold tracking-tight sm:text-24">{title}</h1>
              {summary && <p className="whitespace-pre-wrap text-14 text-muted-foreground">{summary}</p>}
              {!complete && !focused && <p className="text-12 text-muted-foreground">{t("survey.design.trialInstructions")}</p>}
            </header>
            {visible.some(material) && <p className="text-12 text-muted-foreground">{t("survey.design.trialMaterials")}</p>}
            {complete ? (
              <section aria-label={t("survey.design.trialResult")} className="space-y-4 pb-5">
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
            ) : intro ? (
              <>
                <p className="flex items-start gap-2 text-13 leading-relaxed text-muted-foreground">
                  <LockKeyhole aria-hidden className="mt-0.5 size-4 shrink-0" />{t("survey.public.trialPrivacy")}
                </p>
                <div className="mt-auto border-t border-border py-4">
                  <Button type="button" variant="primary" size="lg" className="w-full"
                    onClick={() => setIntro(false)}>
                    {t("survey.public.trialStart")}<ArrowRight className="size-4" aria-hidden />
                  </Button>
                </div>
              </>
            ) : (
              <>
                {!focused && fields.length > 0 && (
                  <details className="rounded-control border border-border px-3 text-13">
                    <summary className="cursor-pointer py-3 font-medium">{t("survey.design.trialRoute")}</summary>
                    {path}
                  </details>
                )}
                {(pages.length > 1 || focused) && (
                  <div className="space-y-3">
                    <p ref={indicator} tabIndex={-1} className="flex justify-between gap-3 text-12 text-muted-foreground" aria-live="polite">
                      {step && step.chapterId !== "general" && <span className="font-medium text-accent-foreground">{step.chapterId}</span>}
                      {step ? t("survey.public.stepCount", { index: stepIndex, count: fields.length })
                        : t("survey.design.pageCount", { page: current + 1, total: pages.length })}
                    </p>
                    {step && <Progress value={stepIndex} max={fields.length} label={t("survey.public.progress")} className="[&>div]:bg-accent-foreground" />}
                  </div>
                )}
                {items.length ? items.map(q => (
                  <div key={q.id} className={focused ? "min-w-0 [&>fieldset>legend]:text-18 [&>fieldset>legend]:font-semibold" : "min-w-0"}>
                    {step === q && (
                      <div className="mb-2 flex min-h-7 flex-wrap items-center gap-2 text-12 text-muted-foreground">
                        {surveyQuestionTypeLabel(q.config?.preset ?? q.type, t)}
                        {q.required && <span className="rounded-control bg-warning-tint px-1.5 py-0.5 text-warning-tint-foreground">{t("survey.design.required")}</span>}
                        {!material(q) && !isSurveyAnswerEmpty(answers[q.id]) && (
                          <Button type="button" size="sm" variant="ghost" className="ml-auto text-accent-foreground" onClick={() => clearAnswer(q)}>
                            {t("survey.public.clearAnswer")}
                          </Button>
                        )}
                      </div>
                    )}
                    <SurveyQuestionRenderer question={q} value={answers[q.id]} participant showRequiredMark={!focused}
                      errors={errors[q.id]?.map(message => displaySurveyAnswerMessage(q, message, t))}
                      onChange={value => {
                        setAnswers(previous => ({ ...previous, [q.id]: value }));
                        if (errors[q.id]?.length) {
                          setErrors(previous => ({ ...previous, [q.id]: validateSurveyAnswer(q, value) }));
                        }
                      }} />
                  </div>
                )) : <p className="py-16 text-center text-13 text-muted-foreground">{t("survey.design.trialEmpty")}</p>}
                {items.length > 0 && (
                  <div className="sticky bottom-0 mt-auto flex flex-wrap gap-3 border-t border-border bg-background py-4">
                    {(current > 0 || focused) && (
                      <Button type="button" size="lg" variant="outline" onClick={() => current ? navigate(current - 1) : setIntro(true)}>
                        {t(!focused ? "survey.design.previousPage" : current ? "survey.public.previousQuestion" : "survey.public.trialBack")}
                      </Button>
                    )}
                    <Button type="button" size="lg" variant="primary" onClick={advance}
                      className="flex-1">
                      {t(last ? "survey.design.finishTrial" : focused ? "survey.public.nextQuestion" : "survey.design.nextPage")}
                      {!last && <ArrowRight className="size-4" aria-hidden />}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        {focused && !complete && !!fields.length && (
          <aside className="w-full space-y-3 self-start rounded-container border border-border bg-background p-4 text-13 lg:w-72 lg:shrink-0">
            <h2 className="text-16 font-semibold">{t("survey.design.trialRoute")}</h2>
            <p className="text-12 text-muted-foreground">{t("survey.design.trialHint")}</p>
            {path}
          </aside>
        )}
      </div>
    </section>
  );
}
