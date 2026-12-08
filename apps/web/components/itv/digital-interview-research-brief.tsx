"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { interview } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import type { DigitalInterviewResearchBrief } from "@/lib/interview-api";

export function DigitalInterviewResearchBriefEditor({ topic, brief, onTopicChange, onChange, onConfirm }:
  { readonly topic: string; readonly brief: DigitalInterviewResearchBrief; readonly onTopicChange: (value: string) => void;
    readonly onChange: (value: DigitalInterviewResearchBrief) => void; readonly onConfirm: () => void }) {
 const { t } = useI18n();
  const goalLimit = interview.DigitalInterviewResearchBrief.shape.learningGoals.innerType()._def.maxLength?.value;
  const tooManyGoals = goalLimit !== undefined && brief.learningGoals.length > goalLimit;
  return <div data-testid="itv-research-brief"><h2 className="text-xl font-semibold">{t("itv.brief.title")}</h2>
    <p className="mt-2 text-sm text-muted-foreground">{t("itv.brief.hint")}</p>
    <div className="mt-5 grid gap-4 md:grid-cols-2">
      <Field label={t("itv.brief.topic")}><textarea data-testid="itv-topic-input" value={topic} onChange={(e) => onTopicChange(e.target.value)} rows={3} /></Field>
      <Field label={t("itv.brief.decision")}><textarea data-testid="itv-brief-decision" value={brief.decision} onChange={(e) => onChange({ ...brief, decision: e.target.value })} rows={3} /></Field>
      <Field label={t("itv.brief.goals")}><ListField testId="itv-brief-goals" values={brief.learningGoals.map(goal => goal.statement)} invalid={tooManyGoals} rows={5}
        onChange={statements => onChange({ ...brief, learningGoals: reconcileGoals(brief.learningGoals, statements) })} /></Field>
      <Field label={t("itv.brief.roles")}><ListField values={brief.targetRoles} rows={5} onChange={items => onChange({ ...brief, targetRoles: items })} /></Field>
      <Field label={t("itv.brief.outOfScope")}><ListField values={brief.outOfScope} rows={4} onChange={items => onChange({ ...brief, outOfScope: items })} /></Field>
      <Field label={t("itv.brief.criteria")}><ListField values={brief.successCriteria} rows={4} onChange={items => onChange({ ...brief, successCriteria: items })} /></Field>
    </div>{tooManyGoals && <p role="alert" className="mt-2 text-sm text-destructive">{t("itv.brief.goalLimit", { count: goalLimit ?? 0 })}</p>}<Button data-testid="itv-confirm-topic" className="mt-5" variant="primary" disabled={tooManyGoals || !topic.trim() || !brief.decision.trim() || !brief.learningGoals.length || !brief.targetRoles.length || !brief.successCriteria.length} onClick={onConfirm}>{t("itv.brief.confirm")}</Button>
  </div>;
}

function Field({ label, children }: { readonly label: string; readonly children: React.ReactElement<{ className?: string }> }) {
  return <label className="grid gap-2 text-sm font-medium">{label}{children && <span className="[&_textarea]:w-full [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:border-input [&_textarea]:bg-background [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">{children}</span>}</label>;
}

function ListField({ values, rows, invalid, testId, onChange }: {
  values: readonly string[]; rows: number; invalid?: boolean; testId?: string; onChange: (items: string[]) => void;
}) {
  const saved = values.join("\n");
  const [draft, setDraft] = React.useState<{ raw: string; normalized: string } | null>(null);
  return <textarea aria-invalid={invalid || undefined} data-testid={testId} rows={rows} value={draft?.normalized === saved ? draft.raw : saved}
    onBlur={() => setDraft(null)} onChange={event => {
      const raw = event.target.value;
      const lines = raw.split("\n").map(line => line.trim()).filter(Boolean);
      setDraft({ raw, normalized: lines.join("\n") });
      onChange(lines);
    }} />;
}

function reconcileGoals(previous: DigitalInterviewResearchBrief["learningGoals"], statements: string[]) {
  const unused = new Set(previous);
  // Reserve unchanged rows first so temporarily typing another goal's text
  // cannot take its ID (and orphan its existing question references).
  const matches = statements.map((statement, index) => {
    const existing = previous[index];
    if (!existing || existing.statement !== statement) return undefined;
    unused.delete(existing);
    return existing;
  });
  statements.forEach((statement, index) => {
    if (matches[index]) return;
    const match = previous.find(goal => unused.has(goal) && goal.statement === statement);
    if (match) { unused.delete(match); matches[index] = match; }
  });
  const usedIds = new Set(previous.map(goal => goal.goalId));
  let nextId = 1;
  return statements.map((statement, index) => {
    const edited = previous[index];
    if (matches[index]) return matches[index]!;
    if (edited && unused.delete(edited)) return { ...edited, statement };
    while (usedIds.has(`goal-${nextId}`)) nextId++;
    return { goalId: `goal-${nextId++}`, statement };
  });
}
