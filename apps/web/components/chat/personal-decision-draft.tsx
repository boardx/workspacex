"use client";

import * as React from "react";
import Link from "next/link";
import { organizationClaimHref } from "@/lib/brain-view";
import { OrganizationDecisionReference } from "./organization-decision-reference";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";

export function PersonalDecisionDraft({
  disabled, inputDraft, onDraft, focusComposer,
}: {
  disabled: boolean; inputDraft: string; onDraft: (draft: string) => void; focusComposer: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [question, setQuestion] = React.useState("");
  const [options, setOptions] = React.useState("");
  const [criteria, setCriteria] = React.useState("");
  const reference = React.useContext(OrganizationDecisionReference);
  const shared = reference?.result.status === "ready" ? reference.result : null;
  const returnToComposer = React.useRef(false);

  return (
    <div className="space-y-1">
      {reference?.result.status === "loading" ? <p role="status" className="text-12">{t("chatDecision.referenceLoading")}</p> : null}
      {reference?.result.status === "unavailable" ? <p role="status" className="text-12">{t("chatDecision.referenceUnavailable")}</p> : null}
      {reference?.result.status === "failed" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-12">{t("chatDecision.referenceFailed")}</p>
          <Button size="xs" variant="outline" onClick={reference.retry}>{t("ui.retry")}</Button>
        </div>
      ) : null}
      {shared ? (
        <p className="text-12 text-muted-foreground">
          {t("chatDecision.referenceReady")} <Link href={organizationClaimHref(shared.id)} className="underline">{t("brain.review.open")}</Link>
        </p>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" size="sm" variant="ghost" disabled={disabled}>{t("chatDecision.start")}</Button>
        </DialogTrigger>
        <DialogContent className="overflow-y-auto" onCloseAutoFocus={(event) => {
          if (!returnToComposer.current) return;
          event.preventDefault();
          returnToComposer.current = false;
          focusComposer();
        }}>
          <DialogTitle>{t("chatDecision.start")}</DialogTitle>
          <DialogDescription>{t("chatDecision.description")}</DialogDescription>
          {shared ? (
            <div className="space-y-2 rounded-md border p-3 text-14">
              <p className="break-words">{shared.statement}</p>
              <Button type="button" variant="outline" size="sm" disabled={Boolean(question.trim()) || disabled}
                onClick={() => setQuestion(t("chatDecision.referenceQuestion", { statement: shared.statement.slice(0, 480) }))}>
                {t("chatDecision.referenceUse")}
              </Button>
            </div>
          ) : null}
          <form className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            if (!question.trim() || disabled) return;
            const draft = [
              t("chatDecision.questionDraft", { value: question.trim() }),
              options.trim() ? t("chatDecision.optionsDraft", { value: options.trim() }) : "",
              criteria.trim() ? t("chatDecision.criteriaDraft", { value: criteria.trim() }) : "",
              t("chatDecision.evidence"),
              t("chatDecision.answer"),
              inputDraft.trim() ? t("chatDecision.existingDraft", { value: inputDraft }) : "",
            ].filter(Boolean).join("\n\n");
            onDraft(draft);
            setQuestion("");
            setOptions("");
            setCriteria("");
            returnToComposer.current = true;
            setOpen(false);
          }}>
            <label className="block space-y-1 text-14">
              {t("chatDecision.question")}
              <textarea required rows={2} maxLength={600} value={question} onChange={(event) => setQuestion(event.target.value)}
                className="block w-full rounded-md border bg-background p-2" />
            </label>
            <label className="block space-y-1 text-14">
              {t("chatDecision.options")}
              <textarea rows={2} maxLength={600} value={options} onChange={(event) => setOptions(event.target.value)}
                className="block w-full rounded-md border bg-background p-2" />
            </label>
            <label className="block space-y-1 text-14">
              {t("chatDecision.criteria")}
              <textarea rows={2} maxLength={600} value={criteria} onChange={(event) => setCriteria(event.target.value)}
                className="block w-full rounded-md border bg-background p-2" />
            </label>
            <Button type="submit" disabled={!question.trim() || disabled}>{t("chatDecision.useDraft")}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
