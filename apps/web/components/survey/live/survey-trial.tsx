"use client";

import * as React from "react";
import { ArrowRight, CheckCircle2, CircleAlert, Pencil, Clock3, LockKeyhole, Monitor, Smartphone, Tablet } from "lucide-react";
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
import { participantFieldIssues } from "@/lib/survey/participant-fields";
import { mergePageErrors, pageForItems, surveyQuestionPages } from "@/lib/survey/question-pages";
import { surveyQuestionTypeLabel } from "@/lib/survey/question-display";
import { assessPublishReadiness } from "@/lib/survey/publish-readiness";
import { scenarioIntroduction } from "@/lib/survey/scenario-intro";
import { SurveyQuestionRenderer } from "./question-renderer";
import type { SurveyAppearance } from "@repo/contracts/survey-runtime";
import { cn } from "@/lib/utils";
import { CoverBody, SurveyLogo, appearanceStyle, initialAppearance, coverBackground } from "./survey-appearance";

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
  const numbers = new Map(questions.filter(q => !isSurveyPageElement(q)).map((q, i) => [q.id, i + 1]));
  for (const q of visible) {
    const value = answers[q.id];
    if (!q.config?.jumpTo?.length || isSurveyAnswerEmpty(value) || validateSurveyAnswer(q, value).length) continue;
    const selected = surveySelectedValues(q, value);
    const jump = q.config.jumpTo.find(rule => selected.includes(rule.optionId));
    if (!jump) continue;
    const target = index.get(jump.targetId) ?? -1;
    for (let i = index.get(q.id)! + 1; i < target; i++) byId.set(questions[i]!.id, numbers.get(q.id) ?? q.order);
  }
  return byId;
}

export function SurveyTrial({ device, onDevice, questions, surveyTitle, appearance, summary, singleStep = false, onExit }: Preview & {
  questions: Question[];
  surveyTitle?: string;
  appearance?: SurveyAppearance;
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
  const lastEdited = React.useRef<string>();
  const [target, setTarget] = React.useState<{ id: string; field?: string }>();
  const visible = visibleSurveyQuestions(questions, answers);
  const firstQuestion = visible.find(q => !isSurveyPageElement(q));
  const introduction = scenarioIntroduction(firstQuestion);
  const headingSummary = summary || introduction;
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
  const eligible = visible.filter(q => !isSurveyPageElement(q) && !material(q));
  const answered = eligible.filter(q => !isSurveyAnswerEmpty(answers[q.id]) && !validateSurveyAnswer(q, answers[q.id]).length);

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
    (complete || intro ? scroller.current : indicator.current ?? heading.current)?.focus({ preventScroll: true });
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [complete, focused, intro]);
  React.useLayoutEffect(() => {
    if (!target) return;
    const id = `answer-${target.id}`;
    const field = target.field && document.getElementById(`${id}-${target.field}`);
    const element = field || document.getElementById(id);
    element?.focus();
    element?.scrollIntoView?.({ block: "center" });
    setTarget(undefined);
  }, [target]);
  function visit(q: Question, invalid = false) {
    const pageIndex = pages.findIndex(group => group.includes(q));
    if (pageIndex < 0) return;
    setComplete(false);
    setIntro(false);
    setPage(pageIndex);
    lastEdited.current = q.id;
    const field = invalid ? participantFieldIssues(q, answers[q.id]).keys().next().value : undefined;
    setTarget({ id: q.id, field });
  }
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
    setErrors(previous => mergePageErrors(visible, last ? visible : items, previous, invalid));
    if (first) visit(first, true);
    else if (last) setComplete(true);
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
    if (!complete && Object.values(answers).some(answer => !isSurveyAnswerEmpty(answer)) &&
        !window.confirm(locale === "en" ? "Discard these trial answers and start over?" : "清空本次试填回答并重新开始？")) return;
    lastEdited.current = undefined;
    setComplete(false);
    setAnswers({});
    setErrors({});
    setPage(0);
    setIntro(focused);
  }
  function switchMode() {
    const nextPages = surveyQuestionPages(visible, !focused);
    if (step && !intro) {
      lastEdited.current = step.id;
      setTarget({ id: step.id });
    }
    setIntro(!focused && current === 0 && !lastEdited.current);
    setFocused(!focused);
    navigate(pageForItems(nextPages, items, lastEdited.current));
  }
  function clearAnswer(q: Question) {
    lastEdited.current = q.id;
    setAnswers(previous => {
      const next = { ...previous };
      delete next[q.id];
      return next;
    });
    setErrors(previous => ({ ...previous, [q.id]: [] }));
    document.getElementById(`answer-${q.id}`)?.focus();
  }

  const cover = appearance ?? initialAppearance(surveyTitle);
  const title = surveyTitle || t("survey.design.untitledSurvey");
  const pathId = React.useId();
  const completedIds = new Set(answered.map(q => q.id));
  const remaining = eligible.filter(q => q.required && !completedIds.has(q.id));
  const path = (
    <ol aria-label={t("survey.design.trialRoute")} className="survey-scrollbar max-h-64 divide-y divide-border overflow-auto overscroll-contain">
      {fields.map((q, index) => {
        const name = q.title || t("survey.design.untitledQuestion");
        const active = !intro && step === q;
        const shown = visibleSet.has(q);
        const statusId = `${pathId}-${index}`;
        const status = completedIds.has(q.id) ? (locale === "en" ? "Answered" : "已答") :
          errors[q.id]?.length ? (locale === "en" ? "Check answer" : "需检查") : "";
        const description = [q.required && t("survey.design.required"), status].filter(Boolean).join(" · ");
        const edit = t("survey.design.editFromTrial", { title: name });
        const jump = locale === "en" ? `Go to question ${index + 1}: ${name}` : `定位第 ${index + 1} 题，${name}`;
        return (
          <li key={q.id} ref={active ? activeStep : undefined} aria-current={active ? "step" : undefined}
            className={cn("flex items-center gap-1 rounded-control pr-1 text-13",
              active && "bg-accent font-medium text-accent-foreground ring-1 ring-inset ring-accent-foreground")}>
            <button type="button" disabled={!shown} aria-label={jump} aria-describedby={description ? statusId : undefined} title={shown ? jump : undefined}
              className="min-h-10 min-w-0 flex-1 break-words rounded-control px-2 py-2 text-left transition-colors hover:enabled:text-accent-foreground hover:enabled:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:text-muted-foreground"
              onClick={() => visit(q)}>
              {description && <span hidden id={statusId}>{description}</span>}
              {index + 1}. {name}
              {q.required && <span className="ml-1 text-accent-foreground" aria-label={t("survey.design.required")}>*</span>}
            </button>
            {!shown ? <span className="max-w-[42%] text-right text-12 text-muted-foreground">
              {skipped.has(q.id) ? t("survey.design.trialSkipped", { index: skipped.get(q.id)! }) : t("survey.design.trialHidden")}
            </span> : completedIds.has(q.id) ? (
              <CheckCircle2 aria-hidden className="size-4 shrink-0 text-success" />
            ) : errors[q.id]?.length ? (
              <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
            ) : null}
            <button type="button" aria-label={edit} title={edit} onClick={() => onExit(q.id)}
              className="grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <Pencil aria-hidden className="size-3.5" />
            </button>
          </li>
        );
      })}
    </ol>
  );
  return (
    <section aria-label={t("survey.design.trial")} style={appearanceStyle(appearance)} data-survey-theme={cover.theme}
      className={cn("flex min-h-0 flex-1 flex-col bg-muted/30 lg:h-full lg:overflow-hidden", appearance && "wx-light text-card-foreground")}>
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
          {!intro && !complete && fields.length > 0 && <Button type="button" variant="ghost" onClick={restart}>{t("survey.design.restartTrial")}</Button>}
          <Button type="button" variant="outline" onClick={() => onExit()}>{t("survey.design.exitTrial")}</Button>
        </div>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col items-stretch justify-center gap-4 p-2 sm:p-5 lg:flex-row">
        <div ref={scroller} tabIndex={-1} className={`relative survey-scrollbar mx-auto w-full min-w-0 overflow-y-auto bg-background shadow-sm ${device === "mobile" ? "max-w-sm rounded-3xl border-4 border-border" : device === "tablet" ? "max-w-2xl rounded-container border border-border" : "max-w-4xl rounded-container border border-border"}`}>
          <div className="flex min-h-full flex-col gap-5 break-words px-5 pt-6">
            <header className={focused && !intro && !complete ? "sr-only" :
              cn("-mx-5 -mt-6 overflow-hidden border-b border-border px-5 py-5 sm:px-9 sm:py-6", coverBackground(cover))}>
              <SurveyLogo logo={cover.logo} />
              <CoverBody appearance={cover}>
                <div className="space-y-2">
                {intro && estimatedSeconds !== null && <p className="flex items-center gap-2 text-13 text-muted-foreground">
                  <Clock3 aria-hidden className="size-4" />
                  {t("survey.public.trialTime", { count: Math.ceil(estimatedSeconds / 60) })}
                </p>}
                <h1 className="break-words text-20 font-semibold tracking-tight sm:text-24">{title}</h1>
                {headingSummary && <p className="whitespace-pre-wrap text-14 text-muted-foreground">{headingSummary}</p>}
                {!complete && !focused && <p className="text-12 text-muted-foreground">{t("survey.design.trialInstructions")}</p>}
                </div>
              </CoverBody>
            </header>
            {visible.some(material) && <p className="text-12 text-muted-foreground">{t("survey.design.trialMaterials")}</p>}
            {complete ? (
              <section aria-label={t("survey.design.trialResult")} className="space-y-4 pb-5">
                <h2 className="text-16 font-semibold">{t("survey.design.trialResult")}</h2>
                <p className="text-13 text-muted-foreground">{t("survey.design.trialLocal", { count: answered.length })}</p>
                <dl className="divide-y divide-border">
                  {eligible.map(q => (
                    <div key={q.id} className="space-y-1 break-words py-3">
                      <dt className="flex items-center justify-between gap-2 text-13 text-muted-foreground">
                        <span className="min-w-0">{q.title}</span>
                        <button type="button" className="shrink-0 text-accent-foreground underline underline-offset-4"
                          aria-label={locale === "en" ? `Edit answer to ${q.title}` : `修改回答，${q.title}`}
                          onClick={() => visit(q)}>{locale === "en" ? "Edit" : "修改"}</button>
                      </dt>
                      <dd className="whitespace-pre-wrap text-14">{isSurveyAnswerEmpty(answers[q.id]) ? t("survey.public.unanswered") : reviewAnswer(q)}</dd>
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
                  </div>
                )}
                {!!eligible.length && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-12 tabular-nums text-muted-foreground">
                      <span>{t("survey.public.completed", { answered: answered.length, total: eligible.length })}</span>
                      {remaining[0] && <button type="button" className="min-h-7 text-accent-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                        onClick={() => visit(remaining[0]!)}>
                        {t("survey.public.remaining", { count: remaining.length })}
                      </button>}
                    </div>
                    <Progress value={answered.length} max={eligible.length} label={t("survey.public.progress")} className="[&>div]:bg-accent-foreground" />
                  </div>
                )}
                {items.length ? items.map(q => (
                  <div key={q.id} className={focused ? "min-w-0 [&>fieldset>legend]:text-18 [&>fieldset>legend]:font-semibold" : "min-w-0 [overflow-wrap:anywhere]"}>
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
                      showDescription={q !== firstQuestion || !introduction || introduction !== headingSummary}
                      errors={errors[q.id]?.map(message => displaySurveyAnswerMessage(q, message, t))}
                      onChange={value => {
                        lastEdited.current = q.id;
                        setAnswers(previous => ({ ...previous, [q.id]: value }));
                        if (errors[q.id]?.length) {
                          setErrors(previous => ({ ...previous, [q.id]: validateSurveyAnswer(q, value) }));
                        }
                      }} />
                    {!focused && !material(q) && !isSurveyAnswerEmpty(answers[q.id]) && (
                      <Button type="button" size="sm" variant="ghost" aria-describedby={`answer-title-${q.id}`}
                        className="mt-2 text-muted-foreground" onClick={() => clearAnswer(q)}>{t("survey.public.clearAnswer")}</Button>
                    )}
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
            <p className="text-12 text-muted-foreground">{locale === "en" ? "Select a title to jump. Use the pencil to return to the editor." : "点题干可定位，点铅笔返回设计并编辑。"}</p>
            {path}
          </aside>
        )}
      </div>
    </section>
  );
}
