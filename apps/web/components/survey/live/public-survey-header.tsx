import * as React from "react";
import type { SurveyAppearance } from "@repo/contracts/survey-runtime";
import { CoverBody, SurveyLogo, coverBackground, defaultAppearance, initialAppearance } from "./survey-appearance";
import { CalendarClock, Clock3, Globe2, ShieldCheck, UserRound } from "lucide-react";
import type { survey } from "@repo/contracts";
import type { SurveyCollectionSettings } from "@repo/contracts/survey-source";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { useI18n } from "@/lib/i18n/provider";
import { mayIdentifyParticipant } from "@/lib/survey/identifying-fields";
import { assessPublishReadiness } from "@/lib/survey/publish-readiness";
import { cn } from "@/lib/utils";

type HeaderData = Pick<Partial<SurveyCollectionSettings>, "responseLimitScope"> & {
  title: string;
  anonymity?: survey.SurveyAnonymity;
  appearance?: SurveyAppearance;
  expiresAt: string;
  questions: survey.SurveyWorkflowQuestion[];
};

function formatDeadline(value: string | undefined, locale: string) {
  if (!value) return;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return;
  const parts = new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
  }).formatToParts(date);
  const zone = parts.find(part => part.type === "timeZoneName")?.value;
  const local = parts.filter(part => part.type !== "timeZoneName").map(part => part.value).join("").replace(/\s+/g, " ").trim();
  return zone ? `${local} (${zone})` : local;
}

export function PublicSurveyHeader({ data, questions, introduction, done, preview = false }: {
  data: HeaderData | null;
  questions: survey.SurveyWorkflowQuestion[];
  introduction?: string;
  done: boolean;
  preview?: boolean;
}) {
  const { t, locale } = useI18n();
  const active = data !== null && !done;
  const estimate = React.useMemo(() => data
    ? assessPublishReadiness({ questions: data.questions, blockers: [] }).estimatedSeconds
    : null, [data]);
  const closeTime = React.useMemo(() => formatDeadline(data?.expiresAt, locale), [data?.expiresAt, locale]);
  const includesFiles = data?.questions.some(q => q.type === "file" || q.type === "signature");
  return (
    <header className={cn("relative overflow-hidden px-5 pb-5 pt-3 sm:rounded-t-container sm:px-9 sm:pb-6 sm:pt-4",
      (active || data?.appearance) && coverBackground(data?.appearance))}>
      <SurveyLogo logo={data?.appearance?.logo} />
      <div className="flex items-center justify-between gap-2 text-12 text-muted-foreground sm:text-13">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {data?.anonymity && (
            <span className="inline-flex items-center gap-1.5 font-medium text-accent-foreground">
              {data.anonymity === "anonymous"
                ? <ShieldCheck aria-hidden className="size-4" />
                : <UserRound aria-hidden className="size-4" />}
              {t(data.anonymity === "anonymous" ? "survey.public.anonymous" : "survey.public.identified")}
            </span>
          )}
          {active && estimate !== null && (
            <span className="inline-flex items-center gap-1.5">
              <Clock3 aria-hidden className="size-3.5" />
              {t("survey.public.trialTime", { count: Math.ceil(estimate / 60) })}
            </span>
          )}
        </div>
        {!preview && <div className="relative -mr-1 flex shrink-0 items-center">
          <Globe2 aria-hidden className="pointer-events-none absolute left-1 size-3.5" />
          <LanguageSwitcher className="min-h-9 cursor-pointer border-transparent bg-transparent pl-6 pr-0 text-muted-foreground" />
        </div>}
      </div>
      <CoverBody appearance={active ? data.appearance ?? initialAppearance(data.title) : { ...defaultAppearance, plain: true }}>
        <div className="mt-2 space-y-2">
          <h1 className="text-balance text-20 font-semibold tracking-tight min-[365px]:text-24 sm:text-30">
            {data?.title ?? t("survey.public.title")}
          </h1>
          {active && (
            <>
              {introduction && <p className="text-balance text-14 leading-relaxed">{introduction}</p>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-12 text-muted-foreground">
                {closeTime && (
                  <span className="inline-flex flex-wrap items-center gap-x-1.5">
                    <CalendarClock aria-hidden className="size-3.5" />
                    {t("survey.public.closes")}
                    <time dateTime={data.expiresAt}>{closeTime}</time>
                  </span>
                )}
                {data.responseLimitScope === "browser" && <span>{t("survey.public.limit")}</span>}
                <span>{t(includesFiles ? "survey.public.privacy" : "survey.public.answerPrivacy")}</span>
              </div>
              {data.anonymity === "anonymous" && questions.some(mayIdentifyParticipant) && (
                <p className="text-13 text-warning">{t("survey.public.anonymousWarning")}</p>
              )}
            </>
          )}
        </div>
      </CoverBody>
    </header>
  );
}
