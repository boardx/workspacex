"use client";

import * as React from "react";
import { SurveyQuestionConfigSchema } from "@repo/contracts/survey-question-types";
import { SurveyDraftInputSchema } from "@repo/contracts/survey-runtime";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cleanLabels, type choiceChangePlan } from "./question-choice-edit";

type Kind = "choices" | "rows" | "fields";
const selectClass = "h-9 min-w-0 rounded-control border border-input bg-background px-2 text-12";

export function PositionEditor({ labels, kind, onMove }: {
  labels: string[];
  kind: Kind | "jumps";
  onMove: (from: number, to: number) => void;
}) {
  const { t } = useI18n();
  const [opened, setOpened] = React.useState(false);
  const [source, setSource] = React.useState(0);
  const [destination, setDestination] = React.useState(0);
  if (labels.length < 2) return null;
  const from = Math.min(source, labels.length - 1);
  const to = Math.min(destination, labels.length - 1);
  return (
    <details className="text-12">
      <summary className="cursor-pointer py-2" onClick={() => setOpened(true)}>{t(`survey.design.reorder.${kind}`)}</summary>
      {opened && <div className="flex flex-wrap items-end gap-2 py-1">
        <label className="grid w-full min-w-0 gap-1">
          {t(`survey.design.moving.${kind}`)}
          <select value={from + 1} aria-label={t(`survey.design.moving.${kind}`)} className={selectClass}
            onChange={event => setSource(Number(event.target.value) - 1)}>
            {labels.map((label, i) => <option key={i} value={i + 1}>{i + 1}. {label}</option>)}
          </select>
        </label>
        <label className="grid gap-1">
          {t("survey.design.moveNumber")}
          <select value={to + 1} aria-label={t("survey.design.moveNumber")} className={selectClass}
            onChange={event => setDestination(Number(event.target.value) - 1)}>
            {labels.map((_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        </label>
        <Button type="button" variant="outline" size="sm" disabled={from === to}
          onClick={() => { onMove(from, to); setSource(to); }}>
          {t(`survey.design.move.${kind}`)}
        </Button>
      </div>}
    </details>
  );
}

type BulkLabelProps = {
  kind: Kind;
  existing: string[];
  onApply: (values: string[], append: boolean) => void;
};

export function BulkLabels(props: BulkLabelProps) {
  const { t } = useI18n();
  const [opened, setOpened] = React.useState(false);
  return (
    <details className="text-12">
      <summary className="cursor-pointer py-2" onClick={() => setOpened(true)}>
        {t(props.kind === "choices" ? "survey.design.bulkOptions" : props.kind === "rows" ? "survey.design.bulkRows" : "survey.design.bulkFields")}
      </summary>
      {opened && <BulkLabelForm {...props} />}
    </details>
  );
}

function BulkLabelForm({kind, existing, onApply}: BulkLabelProps) {
  const { t } = useI18n();
  const [append, setAppend] = React.useState(kind !== "choices");
  const [draft, setDraft] = React.useState<{ text: string; base: string }>();
  const base = existing.join("\n");
  const pending = React.useRef<string>();
  React.useEffect(() => {
    // Confirmation can be cancelled. Keep the pasted draft until the proposed labels actually arrive.
    if (pending.current === base) {
      pending.current = undefined;
      setDraft(undefined);
    }
  }, [base]);
  const text = draft?.text ?? (append ? "" : base);
  const stale = !append && !!draft && draft.base !== base;
  const { labels, duplicates, blanks } = cleanLabels(text, append ? existing : []);
  const total = labels.length + (append ? existing.length : 0);
  const badLength = kind === "choices"
    ? !SurveyDraftInputSchema.shape.questions.element.shape.options.safeParse(append ? [...existing, ...labels] : labels).success
    : !!labels.length && !SurveyQuestionConfigSchema.shape[kind].safeParse([
      ...existing, ...labels,
    ].map((label, i) => ({ id: String(i), label }))).success;
  const invalid = badLength || !labels.length || !!duplicates || stale || (kind === "choices" && total < 2);
  return (
    <div className="space-y-2 rounded-control bg-muted/50 p-3">
        {kind === "choices" && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={append} onChange={event => setAppend(event.target.checked)} />
            {t("survey.design.appendOptions")}
          </label>
        )}
        <Textarea rows={4} aria-label={t(kind === "choices" ? "survey.design.bulkOptionsInput" : "survey.design.bulkFieldInput")}
          value={text} onChange={event => {
            pending.current = undefined;
            setDraft({ text: event.target.value, base: draft?.base ?? base });
          }} />
        <p role="status" className="text-muted-foreground">{t("survey.design.bulkStats", { total, blanks, duplicates })}</p>
        {stale && <p role="alert" className="text-warning">{t("survey.design.bulkStale")}</p>}
        {badLength && <p role="alert" className="text-destructive">{t("survey.design.bulkLimit")}</p>}
        {kind === "choices" && total < 2 && <p role="alert" className="text-destructive">{t("survey.design.bulkMin")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={invalid} onClick={() => {
            pending.current = (append ? [...existing, ...labels] : labels).join("\n");
            if (pending.current === base) setDraft(undefined);
            onApply(labels, append);
          }}>
            {kind === "choices" ? t("survey.design.applyOptions") : t("survey.design.applyFields", { count: labels.length })}
          </Button>
          {!!(duplicates || blanks) && (
            <Button type="button" size="sm" variant="outline" onClick={() => setDraft({ text: labels.join("\n"), base: draft?.base ?? base })}>
              {t("survey.design.cleanLabels")}
            </Button>
          )}
          {draft && <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(undefined)}>{t("survey.design.resetBulk")}</Button>}
        </div>
    </div>
  );
}

export function ChoiceChangeConfirmation({ plan, disabled, onConfirm, onCancel }: {
  plan?: ReturnType<typeof choiceChangePlan>;
  disabled: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  if (!plan) return null;
  return (
    <Dialog open onOpenChange={open => { if (!open) onCancel(); }}>
      <DialogContent role="alertdialog" hideClose className="max-h-[80dvh] overflow-y-auto">
        <DialogTitle>{t("survey.design.choiceChange")}</DialogTitle>
        <DialogDescription>{t("survey.design.choiceImpact")}</DialogDescription>
        <div className="space-y-2 break-words text-13">
          <p className="font-medium">{plan.previous.title}</p>
          <ul className="list-inside list-disc">
            {plan.removed.map(item => <li key={item.id}>{item.label}</li>)}
            {plan.removedOther && <li>{t("survey.design.other")}</li>}
          </ul>
          {!!plan.jumps.length && <p>{t("survey.design.affectedJumps", {count:plan.jumps.length})}</p>}
          {plan.affected.map(({ question, count }) => <p key={question.id}>
            {question.order}. {question.title} · {t("survey.design.affectedConditions", { count })}
          </p>)}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>{t("common.cancel")}</Button>
          <Button type="button" disabled={disabled} onClick={onConfirm}>{t("survey.design.confirmChoiceChange")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
