"use client";

import * as React from "react";
import { SurveyQuestionConfigSchema } from "@repo/contracts/survey-question-types";
import { SurveyDraftInputSchema } from "@repo/contracts/survey-runtime";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cleanLabels, labelLimits, unnumber, type choiceChangePlan } from "./question-choice-edit";

type Kind = "choices" | "rows" | "fields";
const selectClass = "h-9 min-w-0 rounded-control border border-input bg-background px-2 text-12";

export function PositionEditor({ labels, kind, onMove }: {
  labels: string[];
  kind: Kind | "jumps";
  onMove: (from: number, to: number) => void;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [opened, setOpened] = React.useState(false);
  const [source, setSource] = React.useState(0);
  const [destination, setDestination] = React.useState(0);
  if (labels.length < 2) return null;
  const from = Math.min(source, labels.length - 1);
  const to = Math.min(destination, labels.length - 1);
  const move = (index: number) => {
    onMove(from, index);
    setSource(index);
    setDestination(index);
  };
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
          onClick={() => move(to)}>
          {t(`survey.design.move.${kind}`)}
        </Button>
        {labels.length > 2 && <>
          <Button type="button" variant="ghost" size="sm" disabled={from === 0}
            onClick={() => move(0)}>{en ? "Move to first" : "置顶"}</Button>
          <Button type="button" variant="ghost" size="sm" disabled={from === labels.length - 1}
            onClick={() => move(labels.length - 1)}>{en ? "Move to last" : "置底"}</Button>
        </>}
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
  const { t, locale } = useI18n();
  const en = locale === "en";
  const input = React.useRef<HTMLTextAreaElement>(null);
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
  const max = labelLimits[kind].length;
  const { labels, duplicates, blanks, conflict, oversized } = cleanLabels(text, append ? existing : [], max);
  const plain = unnumber(text);
  const replace = (next: string) => {
    pending.current = undefined;
    setDraft({ text: next, base: draft?.base ?? base });
  };
  const locate = (line: number) => {
    const parts = text.split("\n");
    const start = parts.slice(0, line - 1).reduce((sum, part) => sum + part.length + 1, 0);
    input.current?.focus();
    input.current?.setSelectionRange(start, start + (parts[line - 1]?.length ?? 0));
  };
  const retained = new Set(labels);
  const original = new Set(existing);
  const removed = append ? [] : existing.filter(label => !retained.has(label));
  const added = labels.filter(label => !original.has(label));
  const unchanged = !append && labels.length === existing.length && labels.every((label, index) => label === existing[index]);
  const total = labels.length + (append ? existing.length : 0);
  const badLength = kind === "choices"
    ? !SurveyDraftInputSchema.shape.questions.element.shape.options.safeParse(append ? [...existing, ...labels] : labels).success
    : !!labels.length && !SurveyQuestionConfigSchema.shape[kind].safeParse([
      ...existing, ...labels,
    ].map((label, i) => ({ id: String(i), label }))).success;
  const invalid = unchanged || badLength || !labels.length || !!duplicates || stale || (kind === "choices" && total < 2);
  return (
    <div className="space-y-2 rounded-control bg-muted/50 p-3">
        {kind === "choices" && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={append} onChange={event => setAppend(event.target.checked)} />
            {t("survey.design.appendOptions")}
          </label>
        )}
        <Textarea ref={input} rows={4} aria-label={t(kind === "choices" ? "survey.design.bulkOptionsInput" : "survey.design.bulkFieldInput")}
          aria-invalid={!!(badLength || duplicates || stale)} value={text} onChange={event => replace(event.target.value)} />
        <p role="status" className="text-muted-foreground">{t("survey.design.bulkStats", { total, blanks, duplicates })}</p>
        {conflict && <button type="button" className="block text-left text-warning underline" onClick={() => locate(conflict.line)}>
          {en
            ? `Line ${conflict.line} duplicates ${conflict.previous ? "line " + conflict.previous : "an existing item"}`
            : `第 ${conflict.line} 行与${conflict.previous ? "第 " + conflict.previous + " 行" : "已有内容"}重复`}
        </button>}
        {oversized && <button type="button" className="block text-left text-destructive underline" onClick={() => locate(oversized)}>
          {en ? `Line ${oversized} exceeds ${max} characters` : `第 ${oversized} 行超过 ${max} 字符`}
        </button>}
        {!append && !!draft && !stale && !!removed.length && (
          <details>
            <summary className="cursor-pointer text-warning">
              {en ? `${added.length} added · ${removed.length} removed` : `新增 ${added.length} 项 · 移除 ${removed.length} 项`}
            </summary>
            <ul className="max-h-28 list-inside list-disc overflow-y-auto break-words">
              {removed.map((label, i) => <li key={i}>{label}</li>)}
            </ul>
          </details>
        )}
        {stale && <p role="alert" className="text-warning">{t("survey.design.bulkStale")}</p>}
        {badLength && <p role="alert" className="text-destructive">{t("survey.design.bulkLimit")}</p>}
        {kind === "choices" && total < 2 && <p role="alert" className="text-destructive">{t("survey.design.bulkMin")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={invalid} onClick={() => {
            pending.current = (append ? [...existing, ...labels] : labels).join("\n");
            onApply(labels, append);
          }}>
            {kind === "choices" ? t("survey.design.applyOptions") : t("survey.design.applyFields", { count: labels.length })}
          </Button>
          {plain && <Button type="button" size="sm" variant="outline" onClick={() => replace(plain)}>
            {en ? "Strip numbering" : "去除编号"}
          </Button>}
          {text.includes("\t") && <Button type="button" size="sm" variant="outline" onClick={() => replace(text.replace(/\t/g, "\n"))}>
            {en ? "Split cells" : "拆分单元格"}
          </Button>}
          {!!(duplicates || blanks) && (
            <Button type="button" size="sm" variant="outline" onClick={() => replace(labels.join("\n"))}>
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
  const { t, locale } = useI18n();
  const en = locale === "en";
  if (!plan) return null;
  return (
    <Dialog open onOpenChange={open => { if (!open) onCancel(); }}>
      <DialogContent role="alertdialog" hideClose className="max-h-[80dvh] overflow-y-auto">
        <DialogTitle>{t("survey.design.choiceChange")}</DialogTitle>
        <DialogDescription>{t("survey.design.choiceImpact")}</DialogDescription>
        <div className="space-y-2 break-words text-13">
          <p className="font-medium">{plan.previous.title}</p>
          <ul className="list-inside list-disc">
            {plan.removed.map(item => {
              const config = plan.previous.config;
              const impact = [
                config?.images?.[item.id] && (en ? "Image" : "配图"),
                config?.exclusiveOptionIds?.includes(item.id) && (en ? "Exclusive" : "互斥"),
                plan.jumps.some(rule => rule.optionId === item.id) && (en ? "Jump" : "跳转"),
              ].filter(Boolean);
              return <li key={item.id}>{item.label}
                {!!impact.length && <span className="ml-2 text-12 text-warning">{impact.join(" · ")}</span>}
              </li>;
            })}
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
