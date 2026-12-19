"use client";
import { useId, useRef } from "react";
import { displaySurveyRuntimeError } from "@/lib/survey/display-runtime-error";
import { surveyRuntimeMessages } from "@/lib/survey/runtime-error-copy";
import { useI18n } from "@/lib/i18n/provider";
import { SURVEY_COLLECTION_DEFAULT_DAYS, surveyCollectionDeadline } from "@repo/contracts/survey-collection-window";
import { SurveyPublishInputSchema } from "@repo/contracts/survey-runtime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function localInput(value: Date) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function quickDeadline(starts: string, days: number) {
  const start = Math.max(starts ? Date.parse(starts) : 0, Date.now());
  const end = surveyCollectionDeadline(new Date(start), days);
  return Number.isFinite(end.getTime()) ? localInput(end) : null;
}

export function collectionScheduleInput(starts: string, expires: string): { startsAt?: string; expiresAt?: string } {
  const start = starts ? new Date(starts) : null;
  const end = expires ? new Date(expires) : null;
  if ((start && !Number.isFinite(start.getTime())) || (end && !Number.isFinite(end.getTime()))) {
    throw new Error(surveyRuntimeMessages.invalidDates);
  }
  const schedule = { ...(start ? { startsAt: start.toISOString() } : {}), ...(end ? { expiresAt: end.toISOString() } : {}) };
  if (!SurveyPublishInputSchema.safeParse({ expectedVersion: 1, ...schedule }).success) {
    throw new Error(surveyRuntimeMessages.endAfterStart);
  }
  if (start && localInput(start) !== starts.slice(0, 16) || end && localInput(end) !== expires.slice(0, 16)) {
    throw new Error(surveyRuntimeMessages.invalidDates);
  }
  if ((end ?? surveyCollectionDeadline(start ?? new Date())).getTime() <= Date.now()) throw new Error(surveyRuntimeMessages.endFuture);
  return schedule;
}

export function collectionScheduleError(starts: string, expires: string): Error | undefined {
  if (!starts && !expires) return;
  try {
    collectionScheduleInput(starts, expires);
  } catch (cause) {
    return cause instanceof Error ? cause : new Error(surveyRuntimeMessages.invalidDates);
  }
}

export function CollectionScheduleFields({ starts, expires, onStartChange, onEndChange, disabled, error }: {
  starts: string; expires: string; onStartChange: (value: string) => void; onEndChange: (value: string) => void; disabled: boolean; error?: Error;
}) {
  const { t, locale } = useI18n();
  const errorId = useId();
  const endField = useRef<HTMLInputElement>(null);
  const inverted = starts && expires && Date.parse(expires) <= Date.parse(starts);
  function applyDeadline(days: number) {
    const end = quickDeadline(starts, days);
    if (end) onEndChange(end);
  }
  const preview = expires ? new Date(expires) : surveyCollectionDeadline(starts ? new Date(starts) : new Date());
  return <fieldset disabled={disabled} aria-label={t("survey.workspace.schedule")} className="grid gap-3 sm:grid-cols-2">
    <label className="block text-12">{t("survey.workspace.startLabel")}<Input aria-label={t("survey.workspace.startTime")} type="datetime-local" value={starts} onChange={event => onStartChange(event.target.value)} />
    </label>
    <label className="block text-12">{t("survey.workspace.endLabel", { days: SURVEY_COLLECTION_DEFAULT_DAYS })}
      <Input ref={endField} aria-label={t("survey.workspace.endTime")} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} type="datetime-local" value={expires} onChange={event => onEndChange(event.target.value)} />
    </label>
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
      <span className="text-12 text-muted-foreground">{t("survey.workspace.quickWindow")}</span>
      {[1, 7, 14].map(days => {
        const selected = !error && expires === quickDeadline(starts, days);
        return <Button key={days} type="button" size="sm" variant={selected ? "primary" : "outline"}
          aria-pressed={selected} onClick={() => applyDeadline(days)}>{t("survey.workspace.days", { count: days })}</Button>;
      })}
      <Button type="button" size="sm" variant="ghost" disabled={!expires} onClick={() => onEndChange("")}>
        {t("survey.workspace.defaultWindow")}
      </Button>
      {starts && <Button type="button" size="sm" variant="ghost" onClick={() => {
        onStartChange("");
        endField.current?.focus();
      }}>{locale === "en" ? "Start immediately" : "恢复立即开始"}</Button>}
    </div>
    {!error && Number.isFinite(preview.getTime()) && (
      <p className="text-13 font-medium sm:col-span-2">{t("survey.workspace.previewDeadline", { date: preview.toLocaleString(locale) })}</p>
    )}
    <p className="text-12 text-muted-foreground sm:col-span-2">{t("survey.workspace.scheduleTimezone", { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</p>
    {error && <p id={errorId} role="alert" className="text-12 text-destructive sm:col-span-2">{displaySurveyRuntimeError(error, t, locale)}</p>}
    {error && inverted && <Button type="button" size="sm" variant="outline" className="justify-self-start sm:col-span-2"
      onClick={() => {
        applyDeadline(SURVEY_COLLECTION_DEFAULT_DAYS);
        endField.current?.focus();
      }}>
      {Date.parse(starts) < Date.now()
        ? (locale === "en" ? `Close ${SURVEY_COLLECTION_DEFAULT_DAYS} days from now` : `从现在起 ${SURVEY_COLLECTION_DEFAULT_DAYS} 天后截止`)
        : (locale === "en" ? `Close after ${SURVEY_COLLECTION_DEFAULT_DAYS} days` : `截止改为开始后 ${SURVEY_COLLECTION_DEFAULT_DAYS} 天`)}
    </Button>}
  </fieldset>;
}
