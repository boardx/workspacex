"use client";

import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  isSurveyPageElement, validateSurveyQuestion, validateSurveyQuestionLogic,
  type SurveyWorkflowQuestion as Question,
} from "@repo/contracts/survey-question-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { editedQuestion } from "./question-operations";

export function QuestionOutline({
  questions, search, onSearch, activeId, studio, editable, onChange, onSelect, onMove,
}: {
  questions: Question[];
  search: string;
  onSearch: (text: string) => void;
  activeId?: string;
  studio: boolean;
  editable: boolean;
  onChange: (next: Question[]) => void;
  onSelect: (question: Question) => void;
  onMove: (from: number, to: number) => boolean;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = React.useState("all");
  const [checked, setChecked] = React.useState<string[]>([]);
  const [blocked, setBlocked] = React.useState(false);
  const term = search.trim().toLocaleLowerCase();
  const matches = questions.flatMap((item, index) => {
    if (term && !`${item.order} ${item.title} ${item.chapterId}`.toLocaleLowerCase().includes(term)) return [];
    if (filter === "required" && !item.required) return [];
    if (filter === "logic" && !item.config?.visibleWhen?.length && !item.config?.jumpTo?.length) return [];
    if (filter === "issues" && !validateSurveyQuestion(item).length && !validateSurveyQuestionLogic(item, index, questions).length) return [];
    return [{ item, index }];
  });
  const answerable = matches.filter(({ item }) => !isSurveyPageElement(item)).map(({ item }) => item.id);
  const selected = new Set(answerable.filter(id => checked.includes(id)));
  const applyRequired = (required: boolean) => {
    onChange(questions.map(q => selected.has(q.id) && q.required !== required
      ? editedQuestion({ ...q, required }) : q));
    setChecked([]);
  };
  function move(from: number, to: number) {
    setBlocked(!onMove(from, to));
  }
  return (
    <div className="min-w-0 space-y-3" data-testid="survey-question-outline">
      {!studio && <h2 className="text-14 font-semibold">{t("survey.design.outline")}</h2>}
      <p className="text-12 text-muted-foreground">{t("survey.design.outlineCount", { count: questions.length })}</p>
      <div className="flex flex-wrap gap-2">
        <Input type="search" className="min-w-0 flex-1" aria-label={t("survey.design.searchQuestions")}
          placeholder={t("survey.design.searchQuestionsHint")} value={search}
          onChange={event => { onSearch(event.target.value); setChecked([]); }} />
        {studio && <select aria-label={t("survey.design.filter")} value={filter}
          className="rounded-control border border-border bg-card px-2 text-13"
          onChange={event => { setFilter(event.target.value); setChecked([]); }}>
          <option value="all">{t("survey.design.filterAll")}</option>
          <option value="required">{t("survey.design.filterRequired")}</option>
          <option value="logic">{t("survey.design.filterLogic")}</option>
          <option value="issues">{t("survey.design.filterIssues")}</option>
        </select>}
      </div>
      {editable && !!answerable.length && (
        <div className="flex min-h-9 flex-wrap items-center gap-2 text-12">
          <label className="mr-auto flex items-center gap-2">
            <input type="checkbox" checked={selected.size === answerable.length}
              ref={node => { if (node) node.indeterminate = selected.size > 0 && selected.size < answerable.length; }}
              onChange={e => setChecked(e.target.checked ? answerable : [])} />
            {t("survey.design.selectMatches")}
          </label>
          {!!selected.size && <>
            <span>{t("survey.design.selectedTotal", { count: selected.size })}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => applyRequired(true)}>{t("survey.design.makeRequired")}</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyRequired(false)}>{t("survey.design.makeOptional")}</Button>
          </>}
        </div>
      )}
      {blocked && <p role="alert" className="text-12 text-destructive">{t("survey.design.moveBlocked")}</p>}
      {!matches.length && <p role="status" className="py-6 text-center text-13 text-muted-foreground">{t("survey.design.noMatches")}</p>}
      <ol className="space-y-1">
        {matches.map(({ item, index }) => {
          const title = item.title || t("survey.design.untitledQuestion");
          return <li key={item.id} className="flex items-center gap-1">
            {editable && !isSurveyPageElement(item) && (
              <input type="checkbox" checked={selected.has(item.id)} aria-label={t("survey.design.checkQuestion", { index: item.order, title })}
                onChange={e => setChecked(e.target.checked ? [...checked, item.id] : checked.filter(id => id !== item.id))} />
            )}
            <button type="button" aria-label={t("survey.design.selectQuestion", { index: item.order, title })}
              aria-current={item.id === activeId ? "true" : undefined}
              onClick={() => onSelect(item)}
              className={`min-w-0 flex-1 break-words rounded-md p-3 text-left text-12 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${item.id === activeId ? "bg-accent" : "hover:bg-muted"}`}>
              {item.type === "page_break" ? t("survey.design.sectionPrefix") : `${item.order}. `}{title}
            </button>
            {editable && <div className="flex shrink-0">
              <Button type="button" size="xs" variant="ghost" aria-label={t("survey.design.moveQuestionUp", { title })}
                disabled={!index} onClick={() => move(index, index - 1)}><ArrowUp aria-hidden className="size-3.5" /></Button>
              <Button type="button" size="xs" variant="ghost" aria-label={t("survey.design.moveQuestionDown", { title })}
                disabled={index === questions.length - 1} onClick={() => move(index, index + 1)}><ArrowDown aria-hidden className="size-3.5" /></Button>
            </div>}
          </li>;
        })}
      </ol>
    </div>
  );
}
