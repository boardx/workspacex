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
import { canonical, duplicateTitles, outlineSearch } from "./question-search";
import { displaySurveyDiagnostic } from "@/lib/survey/display-diagnostic";
import { surveyQuestionTypeLabel } from "@/lib/survey/question-display";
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
  const { t, locale } = useI18n();
  const en = locale === "en";
  const searchField = React.useRef<HTMLInputElement>(null);
  const [chapter, setChapter] = React.useState("");
  const [type, setType] = React.useState("");
  const [destination, setDestination] = React.useState("");
  const chapterName = (id: string) => !id || id === "general" ? t("survey.design.ungrouped") : id;
  const chapters = Array.from(new Set(questions.map(q => q.chapterId || "general")));
  const types = Array.from(new Set(questions.map(q => q.config?.preset ?? q.type)));
  const [filter, setFilter] = React.useState("all");
  const [checked, setChecked] = React.useState<string[]>([]);
  const [blocked, setBlocked] = React.useState(false);
  const match = outlineSearch(search);
  const duplicates = filter === "duplicates" ? duplicateTitles(questions) : null;
  const referenced = filter === "referenced" ? new Set(questions.flatMap(q => [
    ...(q.config?.visibleWhen ?? []).map(r => r.questionId),
    ...(q.config?.jumpTo ?? []).map(r => r.targetId),
  ])) : null;
  const effectiveChapter = chapters.includes(chapter) ? chapter : "";
  const effectiveType = types.find(t => t === type) ?? "";
  const filtered = search || effectiveChapter || effectiveType || filter !== "all";
  const resetSelection = () => {
    setBlocked(false);
    setDestination("");
    setChecked([]);
  };
  const matches = questions.flatMap((item, index) => {
    if (effectiveChapter && (item.chapterId || "general") !== effectiveChapter) return [];
    if (effectiveType && (item.config?.preset ?? item.type) !== effectiveType) return [];
    if (filter === "optional" && (item.required || isSurveyPageElement(item))) return [];
    if (duplicates && !duplicates.has(canonical(item.title))) return [];
    if (referenced && !referenced.has(item.id)) return [];
    const hint = match(item, chapterName(item.chapterId));
    if (hint === undefined) return [];
    if (filter === "required" && !item.required) return [];
    if (filter === "logic" && !item.config?.visibleWhen?.length && !item.config?.jumpTo?.length) return [];
    const issue = filter === "issues" && (validateSurveyQuestion(item)[0] ?? validateSurveyQuestionLogic(item, index, questions)[0]);
    if (filter === "issues" && !issue) return [];
    return [{ item, index, issue, hint }];
  });
  const answerable = matches.filter(({ item }) => !isSurveyPageElement(item)).map(({ item }) => item.id);
  const selected = new Set(answerable.filter(id => checked.includes(id)));
  const assignChapter = () => {
    if (!editable || !chapters.includes(destination)) return;
    onChange(questions.map(q => selected.has(q.id) && q.chapterId !== destination
      ? editedQuestion({ ...q, chapterId: destination }) : q));
    resetSelection();
  };
  const applyRequired = (required: boolean) => {
    onChange(questions.map(q => selected.has(q.id) && q.required !== required
      ? editedQuestion({ ...q, required }) : q));
    resetSelection();
  };
  function move(from: number, to: number) {
    setBlocked(!onMove(from, to));
  }
  return (
    <div className="min-w-0 space-y-3" data-testid="survey-question-outline">
      {!studio && <h2 className="text-14 font-semibold">{t("survey.design.outline")}</h2>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-12 text-muted-foreground">
        <span aria-live="polite">{filtered
          ? (en ? `${matches.length} of ${questions.length} results` : `匹配 ${matches.length} / ${questions.length} 项`)
          : t("survey.design.outlineCount", { count: questions.length })}</span>
        {filtered && <Button size="xs" type="button" variant="ghost"
          onClick={() => {
            onSearch(""); setFilter("all"); setChapter(""); setType(""); resetSelection();
            searchField.current?.focus();
          }}>{en ? "Reset filters" : "重置筛选"}</Button>}
      </div>
      <Input ref={searchField} type="search" className="min-w-0 text-13" aria-label={t("survey.design.searchQuestions")}
        placeholder={studio ? (en ? "Search questions, options, chapters or Q1–Q5" : "搜索题目、选项、章节或 Q1–Q5") : t("survey.design.searchQuestionsHint")} value={search}
        onChange={event => { onSearch(event.target.value); resetSelection(); }}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229 || event.repeat) return;
          event.preventDefault();
          if (matches.length === 1) onSelect(matches[0]!.item);
        }} />
      {studio && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <select aria-label={t("survey.design.filter")} value={filter}
          className="h-9 min-w-0 rounded-control border border-border bg-card px-2 text-13"
          onChange={event => { setFilter(event.target.value); resetSelection(); }}>
          <option value="all">{t("survey.design.filterAll")}</option>
          <option value="required">{t("survey.design.filterRequired")}</option>
          <option value="optional">{en ? "Optional" : "选答题"}</option>
          <option value="logic">{t("survey.design.filterLogic")}</option>
          <option value="referenced">{en ? "Referenced" : "被引用"}</option>
          <option value="duplicates">{en ? "Duplicate titles" : "重复标题"}</option>
          <option value="issues">{t("survey.design.filterIssues")}</option>
        </select>
        {types.length > 1 && <select aria-label={en ? "Filter by type" : "按题型筛选"} value={effectiveType}
          className="h-9 min-w-0 rounded-control border border-border bg-card px-2 text-13"
          onChange={event => { setType(event.target.value); resetSelection(); }}>
          <option value="">{en ? "All types" : "全部题型"}</option>
          {types.map(kind => <option key={kind} value={kind}>{surveyQuestionTypeLabel(kind, t)}</option>)}
        </select>}
        {chapters.length > 1 && <select aria-label={en ? "Filter by chapter" : "按章节筛选"} value={effectiveChapter}
          className="h-9 min-w-0 rounded-control border border-border bg-card px-2 text-13"
          onChange={event => { setChapter(event.target.value); resetSelection(); }}>
          <option value="">{en ? "All chapters" : "全部章节"}</option>
          {chapters.map(id => <option key={id} value={id}>{chapterName(id)}</option>)}
        </select>}
      </div>}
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
            {chapters.length > 1 && <div className="flex w-full gap-2">
              <select value={chapters.includes(destination) ? destination : ""}
                aria-label={en ? "Assign chapter" : "批量设置章节"}
                className="h-9 min-w-0 flex-1 rounded-control border border-border bg-card px-2"
                onChange={event => setDestination(event.target.value)}>
                <option value="">{en ? "Assign chapter" : "批量设置章节"}</option>
                {chapters.map(id => <option key={id} value={id}>{chapterName(id)}</option>)}
              </select>
              <Button size="sm" type="button" variant="outline"
                disabled={!chapters.includes(destination) || !questions.some(q => selected.has(q.id) && q.chapterId !== destination)}
                onClick={assignChapter}>{en ? "Apply chapter" : "应用章节"}</Button>
            </div>}
          </>}
        </div>
      )}
      {blocked && <p role="alert" className="text-12 text-destructive">{t("survey.design.moveBlocked")}</p>}
      {!matches.length && <p role="status" className="py-6 text-center text-13 text-muted-foreground">{t("survey.design.noMatches")}</p>}
      <ol className="space-y-1">
        {matches.map(({ item, index, issue, hint }) => {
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
              {studio && <span className="mt-0.5 block truncate text-11 text-muted-foreground">
                {surveyQuestionTypeLabel(item.config?.preset ?? item.type, t)} · {chapterName(item.chapterId)}
              </span>}
              {hint && <span className="mt-1 line-clamp-2 text-muted-foreground" title={hint}>{hint}</span>}
              {issue && <span className="mt-1 block text-destructive">{displaySurveyDiagnostic(issue, t)}</span>}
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
