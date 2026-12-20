"use client";

import * as React from "react";
import { Check, ImagePlus, LoaderCircle } from "lucide-react";
import { SURVEY_LOGO_MAX_HEIGHT, SURVEY_LOGO_MIN_HEIGHT, type SurveyAppearance } from "@repo/contracts/survey-runtime";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { surveyThemes } from "./survey-appearance";
import { logoFormats, logoMaxMiB, readSurveyLogo, type LogoError } from "./survey-logo";

const positions = {
  left: "survey.appearance.logoLeft",
  center: "survey.appearance.logoCenter",
  right: "survey.appearance.logoRight",
} as const;

type EditorProps = {
  value: SurveyAppearance;
  onChange: (value: SurveyAppearance) => void;
  onBusyChange?: (busy: boolean) => void;
};

export function AppearanceEditor({ value, onChange, onBusyChange }: EditorProps) {
  const { t } = useI18n();
  const input = React.useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<LogoError>();
  const [busy, setBusy] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const heightId = React.useId();
  const hintId = React.useId();
  const { logo } = value;
  const generation = React.useRef(0);
  const latest = React.useRef(value);
  latest.current = value;
  React.useEffect(() => () => { generation.current++; }, []);

  function processing(active: boolean) {
    setBusy(active);
    onBusyChange?.(active);
  }

  async function load(file?: File) {
    if (!file) return;
    const request = ++generation.current;
    setError(undefined);
    processing(true);
    const result = await readSurveyLogo(file);
    // A newer file, removal or closing the dialog invalidates this decode.
    if (request !== generation.current) return;
    if ("error" in result) {
      setError(result.error);
    } else {
      const current = latest.current;
      const settings = current.logo ?? { position: "left", height: 36, backing: false };
      onChange({ ...current, logo: { ...settings, src: result.src } });
    }
    processing(false);
  }

  function remove() {
    generation.current++;
    setError(undefined);
    processing(false);
    onChange({ ...value, logo: undefined });
  }

  return (
    <div className="min-w-0 divide-y divide-border bg-card text-card-foreground">
      <section
        className={cn("space-y-3 p-4", dragging && "bg-accent ring-2 ring-inset ring-ring")}
        onDragOver={event => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          void load(event.dataTransfer.files[0]);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-14 font-semibold">{t("survey.appearance.logoTitle")}</h3>
          {busy && <span role="status" className="flex items-center gap-1 text-12 text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />{t("survey.appearance.processing")}
          </span>}
        </div>
        <input type="file" hidden ref={input} accept={logoFormats.join(",")}
          aria-label={t("survey.appearance.logoTitle")}
          onChange={event => {
            void load(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }} />
        {logo ? (
          <>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 rounded-control border border-border bg-muted p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt={t("survey.appearance.logoTitle")} src={logo.src} className="h-8 w-full object-contain" />
              </div>
              <Button variant="outline" type="button" aria-describedby={hintId} onClick={() => input.current?.click()}>
                {t("survey.appearance.logoReplace")}
              </Button>
              <Button type="button" variant="ghost" className="px-2 transition-colors hover:bg-destructive/10 hover:text-destructive" onClick={remove}>
                {t("survey.appearance.logoRemove")}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-3 text-13">
              {t("survey.appearance.logoPosition")}
              <div role="group" aria-label={t("survey.appearance.logoPosition")} className="grid grid-cols-3 rounded-control bg-muted p-0.5">
                {(Object.keys(positions) as Array<keyof typeof positions>).map(position => (
                  <Button type="button" key={position} variant="ghost" size="sm"
                    className="h-8 px-2 aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
                    aria-pressed={position === logo.position}
                    onClick={() => onChange({ ...value, logo: { ...logo, position } })}>
                    {t(positions[position])}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-3 text-13">
              <label htmlFor={heightId}>{t("survey.appearance.logoHeight")}</label>
              <input type="range" id={heightId} min={SURVEY_LOGO_MIN_HEIGHT} max={SURVEY_LOGO_MAX_HEIGHT}
                value={logo.height} aria-valuetext={`${logo.height} px`}
                className="h-9 min-w-0 flex-1 cursor-pointer accent-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                onChange={event => onChange({ ...value, logo: { ...logo, height: event.currentTarget.valueAsNumber } })} />
              <output htmlFor={heightId} className="text-12 tabular-nums text-muted-foreground">{logo.height} px</output>
            </div>
            <Checkbox label={t("survey.appearance.logoBacking")} checked={logo.backing}
              onChange={event => onChange({ ...value, logo: { ...logo, backing: event.currentTarget.checked } })} />
          </>
        ) : (
          <Button type="button" variant="outline" aria-describedby={hintId}
            className="h-16 w-full whitespace-normal border-dashed transition-colors hover:border-accent-foreground hover:bg-accent"
            onClick={() => input.current?.click()}>
            <ImagePlus aria-hidden className="size-4" />{t("survey.appearance.logoUpload")}
          </Button>
        )}
        {error && <p role="alert" className="text-12 text-destructive">{t(`survey.appearance.${error}`, { size: logoMaxMiB })}</p>}
        <p id={hintId} className="text-12 leading-relaxed text-muted-foreground">
          {t("survey.appearance.logoHint", { size: logoMaxMiB })}
        </p>
      </section>
      <section className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-14 font-semibold">{t("survey.appearance.themeTitle")}</h3>
          <Checkbox label={t("survey.appearance.plain")} checked={value.plain}
            onChange={event => onChange({ ...value, plain: event.currentTarget.checked })} />
        </div>
        <div role="group" aria-label={t("survey.appearance.themeTitle")} className="grid grid-cols-3 gap-x-2.5 gap-y-3"
          onKeyDown={event => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
            const tiles = Array.from(event.currentTarget.querySelectorAll("button"));
            const i = tiles.indexOf(event.target as HTMLButtonElement);
            const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 3, ArrowUp: -3 }[event.key];
            if (offset && i >= 0 && tiles[i + offset]) {
              event.preventDefault();
              tiles[i + offset]?.focus();
            }
          }}>
          {(Object.keys(surveyThemes) as Array<SurveyAppearance["theme"]>).map(theme => {
            const { art, ink, soft, name } = surveyThemes[theme];
            const selected = theme === value.theme;
            return (
              <button key={theme} type="button" aria-pressed={selected}
                className="group flex min-w-0 flex-col items-center gap-1.5 rounded-control text-12 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-pressed:font-semibold aria-pressed:text-foreground"
                onClick={() => onChange({ ...value, theme })}>
                <span aria-hidden className="relative h-14 w-full rounded-card border border-border bg-contain bg-bottom bg-no-repeat transition-colors motion-reduce:transition-none group-hover:border-foreground"
                  style={{ backgroundColor: value.plain ? undefined : soft, backgroundImage: value.plain ? undefined : `url("${art}")`, borderTop: value.plain ? `4px solid ${ink}` : undefined, boxShadow: selected ? `0 0 0 2px ${ink}` : undefined }}>
                  {selected && <span className="absolute right-1 top-1 rounded-full p-0.5 text-white" style={{ backgroundColor: ink }}>
                    <Check className="size-3" strokeWidth={3} />
                  </span>}
                </span>
                <span className="max-w-full break-words text-balance">{t(name)}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
