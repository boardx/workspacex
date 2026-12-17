"use client";

import { useEffect, useRef, useState } from "react";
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
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const manual = useRef<HTMLTextAreaElement>(null);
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
    if (state === "manual") {
      manual.current?.focus();
      manual.current?.select();
    }
  }, [state, invitation]);
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" onClick={async () => {
        try {
          await navigator.clipboard.writeText(invitation);
          setState("copied");
        } catch {
          setState("manual");
        }
      }}>{t("survey.workspace.copyInvitation")}</Button>
      {state === "copied" && <p role="status" className="text-12 text-success">{t("survey.workspace.inviteCopied")}</p>}
      {state === "manual" && (
        <textarea ref={manual} aria-label={t("survey.workspace.invitation")} readOnly value={invitation}
          className="block min-h-36 w-full resize-y rounded-control border border-border bg-card p-3 text-13" />
      )}
    </div>
  );
}
