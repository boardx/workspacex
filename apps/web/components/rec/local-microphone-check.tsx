"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { CHECK_SECONDS, useLocalMicrophoneCheck } from "./use-local-microphone-check";

export function LocalMicrophoneCheck({ deviceId, onClose, localOnly }: { localOnly?: boolean; deviceId: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const check = useLocalMicrophoneCheck(deviceId);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => { headingRef.current?.focus(); }, []);
  const startRef = React.useRef<HTMLButtonElement>(null);
  const finishRef = React.useRef<HTMLButtonElement>(null);
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const previousState = React.useRef(check.state);
  React.useEffect(() => {
    if (previousState.current !== check.state) {
      const focus = document.activeElement;
      if (focus === document.body || (previousState.current === "requesting" && focus === cancelRef.current)) {
        const target = check.state === "recording" ? finishRef : check.state === "requesting" ? cancelRef : startRef;
        target.current?.focus();
      }
    }
    previousState.current = check.state;
  }, [check.state]);
  const audioRef = React.useRef<HTMLAudioElement>(null);
  React.useEffect(() => {
    const audio = audioRef.current;
    return () => { if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); } };
  }, [check.previewUrl]);
  const active = check.state === "requesting" || check.state === "recording" || check.state === "stopping";
  const status = check.state === "error"
    ? t(check.error === "permission-denied" ? "rec.micCheck.permission" : check.error === "no-microphone" ? "rec.error.no-microphone" : "rec.micCheck.failed")
    : check.state === "idle" ? null : t(`rec.micCheck.${check.state}`);
  const warning = check.state === "empty" || check.state === "error";
  const close = () => { void check.clear(); onClose(); };
  return <section onKeyDown={event => {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.stopPropagation(); close(); }
  }} aria-label={t("rec.micCheck.title")} className="rounded-card border border-border bg-card p-4" data-testid="rec-local-check">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 ref={headingRef} tabIndex={-1} className="text-16 font-semibold">{t("rec.micCheck.title")}</h2>
      <Button type="button" size="sm" variant="ghost" onClick={close}>{t("rec.micCheck.close")}</Button>
    </div>
    <p className="mt-2 text-12 text-muted-foreground">{t("rec.micCheck.privacy", { max: CHECK_SECONDS })}</p>
    {!localOnly && <p id="rec-check-hint" className="mt-1 text-12 text-muted-foreground">{t("rec.workspace.checkFirst")}</p>}
    {check.previewUrl && <p className="mt-1 text-12 text-muted-foreground">{t("rec.micCheck.clearedHint")}</p>}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {!active && <Button ref={startRef} variant="primary" type="button" size="sm" onClick={() => void check.start()}>
        {t(check.previewUrl ? "rec.micCheck.repeat" : "rec.micCheck.start")}
      </Button>}
      {check.state === "recording" && <>
        <Button ref={finishRef} variant="primary" type="button" size="sm" onClick={() => void check.finish()}>{t("rec.micCheck.finish")}</Button>
        <div className="flex flex-wrap items-center gap-2 text-12 text-muted-foreground">
          <span>{t("rec.micCheck.level")}</span>
          <div role="meter" aria-label={t("rec.micCheck.level")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(check.level * 100)}
            className="h-2 w-24 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-success motion-safe:transition-[width]" style={{ width: `${Math.round(check.level * 100)}%` }} />
          </div>
          <span className="tabular-nums">{t("rec.micCheck.seconds", { value: check.seconds, max: CHECK_SECONDS })}</span>
        </div>
      </>}
      {active && <Button ref={cancelRef} type="button" size="sm" variant="outline" onClick={() => void check.clear()}>{t("rec.micCheck.cancel")}</Button>}
      {check.previewUrl && <Button type="button" size="sm" variant="outline" onClick={() => void check.clear()}>{t("rec.micCheck.clear")}</Button>}
    </div>
    {check.previewUrl && <audio ref={audioRef} aria-label={t("rec.micCheck.playback")} controls src={check.previewUrl} className="mt-3 w-full min-w-0 max-w-md" />}
    {status && <p className={`mt-2 text-12 ${warning ? "text-destructive" : "text-muted-foreground"}`} role={warning ? "alert" : "status"}>{status}</p>}
  </section>;
}
