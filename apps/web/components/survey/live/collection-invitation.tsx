"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { SurveyRuntime } from "@repo/contracts/survey-runtime";

export function CollectionInvitation({ publication, link, anonymity, title }: {
  publication: NonNullable<SurveyRuntime["publication"]>;
  link: string;
  anonymity: SurveyRuntime["anonymity"];
  title: string;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const [preview, setPreview] = useState(false);
  const previewId = useId();
  const hintId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const manual = useRef<HTMLTextAreaElement>(null);
  function selectManualText() {
    manual.current?.focus();
    manual.current?.select();
  }
  function dismissManual() {
    setState("idle");
    trigger.current?.focus();
  }
  const date = (value: string) => new Date(value).toLocaleString(locale, {
    dateStyle: "medium", timeStyle: "long",
  });
  const invitation = [
    t("survey.workspace.inviteTitle", { title: publication.sourceSnapshot?.compiled.title ?? title }),
    t(anonymity === "anonymous" ? "survey.public.anonymous" : "survey.public.identified"),
    ...(publication.startsAt ? [t("survey.workspace.shareStart", { date: date(publication.startsAt) })] : []),
    t("survey.workspace.shareEnd", { date: date(publication.expiresAt) }),
    link,
  ].join("\n");
  useEffect(() => {
    if (state === "manual") selectManualText();
  }, [state, invitation]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button ref={trigger} type="button" variant="outline" onClick={async () => {
          try {
            await navigator.clipboard.writeText(invitation);
            setState("copied");
          } catch {
            setPreview(false);
            setState("manual");
            if (state === "manual") selectManualText();
          }
        }}>{t("survey.workspace.copyInvitation")}</Button>
        {state !== "manual" && (
          <Button type="button" variant="ghost" aria-expanded={preview} aria-controls={previewId}
            onClick={() => setPreview(value => !value)}>
            {preview ? (en ? "Hide preview" : "收起预览") : (en ? "Preview invitation" : "预览邀请文案")}
          </Button>
        )}
      </div>
      <p id={previewId} hidden={!preview} className="whitespace-pre-wrap rounded-control bg-muted p-3 text-13 [overflow-wrap:anywhere]">
        {invitation}
      </p>
      {state === "copied" && <p role="status" className="text-12 text-success">{t("survey.workspace.inviteCopied")}</p>}
      {state === "manual" && (
        <div className="space-y-2" onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            dismissManual();
          }
        }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p id={hintId} role="status" className="text-12 text-muted-foreground">
              {en ? "Copy the selected text manually. Press Esc to close." : "请手动复制已选中的文案，按 Esc 收起。"}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={dismissManual}>
              {en ? "Close copy box" : "收起复制框"}
            </Button>
          </div>
          <textarea ref={manual} aria-label={t("survey.workspace.invitation")} aria-describedby={hintId} readOnly value={invitation}
            className="block min-h-36 w-full resize-y rounded-control border border-border bg-card p-3 text-13" />
        </div>
      )}
    </div>
  );
}
