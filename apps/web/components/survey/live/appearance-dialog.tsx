"use client";

import * as React from "react";
import Image from "next/image";
import { LayoutGrid, Palette } from "lucide-react";
import type { survey } from "@repo/contracts";
import type { SurveyAppearance } from "@repo/contracts/survey-runtime";
import { isSurveyPageElement, type SurveyAnswerValue, visibleSurveyQuestions } from "@repo/contracts/survey-question-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import { scenarioIntroduction } from "@/lib/survey/scenario-intro";
import { cn } from "@/lib/utils";
import { AppearanceEditor } from "./appearance-editor";
import { PublicSurveyHeader } from "./public-survey-header";
import { SurveyQuestionRenderer } from "./question-renderer";
import { appearanceStyle, initialAppearance, surveyThemes, SurveyLogo } from "./survey-appearance";
import { DevicePicker } from "./survey-trial";

type PreviewProps = {
  title: string;
  questions: survey.SurveyWorkflowQuestion[];
  anonymity?: survey.SurveyAnonymity;
  appearance: SurveyAppearance;
};

// This preview has no submit or upload port. Changing theme never resets the local answers.
function AppearancePreview({ title, questions, anonymity, appearance }: PreviewProps) {
  const { t } = useI18n();
  const [device, setDevice] = React.useState<"desktop" | "tablet" | "mobile">("desktop");
  const [answers, setAnswers] = React.useState<Record<string, SurveyAnswerValue>>({});
  const previewId = React.useId();
  const visible = visibleSurveyQuestions(questions, answers).filter(q => !isSurveyPageElement(q));
  const introduction = scenarioIntroduction(visible[0]);
  return (
    <div className="wx-light flex min-h-full flex-col text-card-foreground" style={appearanceStyle(appearance)}
      data-survey-theme={appearance.theme} aria-label={t("survey.appearance.preview")} role="region">
      <div className="sticky top-0 z-10 hidden justify-center border-b border-border bg-card p-1.5 md:flex">
        <DevicePicker compact device={device} onDevice={setDevice} />
      </div>
      <div className="px-2 py-3 lg:p-6">
        <div className={cn("mx-auto min-w-0 overflow-hidden break-words rounded-container border border-border bg-card shadow-sm",
          device === "mobile" ? "max-w-sm" : device === "tablet" ? "max-w-2xl" : "max-w-3xl")}>
          <PublicSurveyHeader data={{ title, questions, anonymity, appearance, expiresAt: "" }} questions={questions}
            introduction={introduction} done={false} preview />
          <div className="divide-y divide-border px-5">
            {visible.slice(0, 3).map((q, index) => (
              <div key={q.id} className="min-w-0 py-5 [container-type:inline-size]">
                <SurveyQuestionRenderer participant question={{ ...q, id: `${previewId}-${q.id}` }} questionNumber={index + 1}
                  showDescription={!introduction || index !== 0} value={answers[q.id]}
                  onChange={value => setAnswers(current => ({ ...current, [q.id]: value }))} />
              </div>
            ))}
            <p className="py-4 text-center text-12 text-muted-foreground">
              {Object.keys(answers).length > 0 && <Button type="button" size="sm" variant="outline" className="mx-auto mb-2 flex"
                onClick={() => setAnswers({})}>{t("survey.appearance.clearPreview")}</Button>}
              {t(!visible.length ? "survey.appearance.empty" : visible.length > 3 ? "survey.appearance.previewHint" : "survey.appearance.previewOnly")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ThemeGallery({ title, appearance, onPick }: Pick<PreviewProps, "title" | "appearance"> & {
  onPick: (next: SurveyAppearance) => void;
}) {
  const { t } = useI18n();
  const logo = appearance.logo;
  return (
    <div className="wx-light survey-scrollbar grid min-h-0 flex-1 auto-rows-min gap-3 overflow-y-auto overscroll-contain bg-muted p-4 text-card-foreground sm:grid-cols-2 lg:grid-cols-3">
      {(Object.keys(surveyThemes) as Array<SurveyAppearance["theme"]>).map(theme => {
        const colors = surveyThemes[theme];
        return (
          <button key={theme} type="button" aria-pressed={theme === appearance.theme}
            className="flex min-w-0 flex-col overflow-hidden rounded-container border border-border bg-card text-left transition-colors motion-reduce:transition-none hover:border-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-accent-foreground"
            onClick={() => onPick({ ...appearance, theme })}>
            <div className="flex min-h-24 w-full flex-1 flex-col justify-end overflow-hidden px-4 pt-2" style={appearance.plain ? { borderTop: `4px solid ${colors.ink}` } : { backgroundColor: colors.soft }}>
              {logo && <SurveyLogo logo={{ ...logo, height: Math.round(logo.height * 0.42) }} />}
              <div className="flex min-h-14 items-center gap-2">
                <div className="line-clamp-2 min-w-0 flex-1 break-words text-16 font-semibold">{title}</div>
                {!appearance.plain && <Image unoptimized aria-hidden alt="" src={colors.art} width={360} height={210}
                  className="-mr-4 h-auto w-1/3 max-w-28 shrink-0 self-end" />}
              </div>
            </div>
            <div className="flex items-center gap-2 px-4 py-2.5 text-13 font-medium">
              <span className="size-2.5 rounded-full" style={{ backgroundColor: colors.ink }} />
              {t(colors.name)}
            </div>
          </button>
        );
      })}
    </div>
  );
}

type Props = Omit<PreviewProps, "appearance"> & {
  appearance?: SurveyAppearance;
  onApply: (appearance: SurveyAppearance) => void;
  disabled: boolean;
};

function sameAppearance(a?: SurveyAppearance, b?: SurveyAppearance) {
  return a === b || (a?.theme === b?.theme && a?.plain === b?.plain &&
    a?.logo?.src === b?.logo?.src && a?.logo?.height === b?.logo?.height &&
    a?.logo?.position === b?.logo?.position && a?.logo?.backing === b?.logo?.backing);
}

export function AppearanceDialog({ appearance, onApply, disabled, ...surveyProps }: Props) {
  const { t } = useI18n();
  const [pending, setPending] = React.useState<SurveyAppearance>();
  // A focus refresh can advance the draft version while this dialog has uncommitted changes.
  const [openedWith, setOpenedWith] = React.useState<SurveyAppearance>();
  const stale = !!pending && !sameAppearance(openedWith, appearance);
  const [busy, setBusy] = React.useState(false);
  const [preview, setPreview] = React.useState(false);
  const [gallery, setGallery] = React.useState(false);
  const galleryButton = React.useRef<HTMLButtonElement>(null);
  const original = openedWith ?? initialAppearance(surveyProps.title);
  function leaveGallery() {
    setGallery(false);
    galleryButton.current?.focus();
  }
  return (
    <Dialog open={!!pending} onOpenChange={open => {
      setBusy(false);
      setPreview(false);
      setGallery(false);
      setOpenedWith(open ? appearance : undefined);
      setPending(open ? appearance ?? initialAppearance(surveyProps.title) : undefined);
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 px-2" disabled={disabled}
          title={t("survey.appearance.title")} aria-label={t("survey.appearance.title")}>
          <Palette aria-hidden className="size-4" /><span className="hidden sm:inline">{t("survey.appearance.open")}</span>
        </Button>
      </DialogTrigger>
      {pending && <DialogContent onEscapeKeyDown={event => {
        if (gallery) {
          event.preventDefault();
          leaveGallery();
        }
      }} className="h-[92dvh] max-h-[92dvh] w-[96vw] max-w-7xl gap-0 overflow-hidden p-0 transition-opacity">
        <div className="flex shrink-0 items-center justify-between border-b border-border py-3 pl-4 pr-14 sm:pl-6">
          <DialogTitle className="mr-auto text-14 sm:text-16">{t("survey.appearance.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("survey.appearance.help")}</DialogDescription>
          <Button type="button" variant="ghost" size="sm" ref={galleryButton} className="px-2" aria-pressed={gallery}
            onClick={() => setGallery(!gallery)}>
            <LayoutGrid aria-hidden className="hidden size-4 sm:block" />
            {t(gallery ? "survey.appearance.back" : "survey.appearance.gallery")}
          </Button>
          {!gallery && <Button type="button" variant="outline" size="sm" className="px-2 md:hidden" onClick={() => setPreview(!preview)}>
            {t(preview ? "survey.appearance.settings" : "survey.appearance.show")}
          </Button>}
        </div>
        {gallery && <ThemeGallery title={surveyProps.title} appearance={pending} onPick={next => {
          setPending(next);
          leaveGallery();
          setPreview(true);
        }} />}
        <div className={cn("flex min-h-0 flex-1", gallery && "hidden")}>
          <div className={cn("survey-scrollbar min-w-0 flex-1 overflow-y-auto overscroll-contain md:block", !preview && "hidden")}>
            <AppearancePreview {...surveyProps} appearance={pending} />
          </div>
          <div className={cn("survey-scrollbar w-full shrink-0 overflow-y-auto overscroll-contain md:block md:w-80 md:border-l md:border-border", preview && "hidden")}>
            <AppearanceEditor value={pending} onChange={setPending} onBusyChange={setBusy} />
          </div>
        </div>
        {stale && <p role="alert" className="shrink-0 border-t border-border px-4 py-2 text-13 text-destructive">
          {t("survey.appearance.updated")}
        </p>}
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-3 py-3">
          {!stale && !sameAppearance(original, pending) && <Button type="button" variant="ghost" className="mr-auto px-1 text-12" disabled={busy}
            onClick={() => setPending(original)}>{t("survey.appearance.revert")}</Button>}
          <Button type="button" variant="outline" onClick={() => setPending(undefined)}>{t("survey.workspace.cancel")}</Button>
          <Button type="button" variant="primary" disabled={busy || disabled || stale}
            onClick={() => { onApply(pending); setPending(undefined); }}>{t("survey.appearance.apply")}</Button>
        </div>
      </DialogContent>}
    </Dialog>
  );
}
