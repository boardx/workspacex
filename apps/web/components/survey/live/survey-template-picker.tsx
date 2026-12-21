"use client";

import * as React from "react";
import { CheckCircle2, FileText, LayoutTemplate } from "lucide-react";
import { isSurveyPageElement, surveyChoices } from "@repo/contracts/survey-question-types";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import { matchesQuery, normalizeTag } from "@/lib/tag-utils";
import { displaySurveyMessage } from "@/lib/survey/display-message";
import { surveyQuestionTypeLabel } from "@/lib/survey/question-display";
import { surveyQuestionPages } from "@/lib/survey/question-pages";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { copySurveyTemplate, useSurveyTemplates } from "./use-survey-templates";

type Picker = ReturnType<typeof useSurveyTemplates>;
type Template = Picker["builtins"][number];

function details(entry: Template) {
  return entry.questions.filter(question => !isSurveyPageElement(question));
}

function hasLogic(question: Template["questions"][number]) {
  return Boolean(question.config?.jumpTo?.length || question.config?.visibleWhen?.length);
}

// Radix handles Escape during document capture, before the search input can clear its query.
export function guardTemplateSearchEscape(event: KeyboardEvent) {
  const field = event.target;
  if (field instanceof HTMLInputElement && field.hasAttribute("data-survey-template-search") &&
    (field.value || event.isComposing || event.keyCode === 229)) event.preventDefault();
}

function searchFields(entry: Template) {
  const fields = new Set([entry.title, entry.description]);
  if (entry.template.sections.length) {
    fields.add(entry.template.title);
    for (const section of entry.template.sections) fields.add(section.title);
  }
  for (const q of entry.questions) {
    fields.add(q.title).add(q.chapterId);
    for (const label of q.options) fields.add(label);
    const type = q.config?.preset ?? q.type;
    for (const locale of ["zh-CN", "en"] as const) {
      fields.add(surveyQuestionTypeLabel(type, key => translate(locale, key)));
    }
  }
  return [...fields].map(value => value.normalize("NFKC"));
}

function TemplatePreview({ source, adoptName }: { source: Template; adoptName?: () => void }) {
  const { t, locale } = useI18n();
  const questions = details(source);
  const pages = surveyQuestionPages(source.questions).length;
  const logic = questions.filter(hasLogic).length;
  const report = source.template;
  return <section aria-label={t("survey.create.templatePreview")} className="flex min-w-0 flex-col rounded-container border border-border text-12">
    <header className="space-y-1.5 rounded-t-container border-b border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-medium text-primary">{t("survey.create.templatePreview")}</span>
        <span className="font-medium tabular-nums text-accent-foreground">{t("survey.create.templateSize", {
          count: questions.length, required: questions.filter(q => q.required).length,
        })}</span>
      </div>
      <h3 className="break-words text-16 font-semibold">{source.title}</h3>
      {source.description && <p className="break-words text-muted-foreground">{source.description}</p>}
      {(pages > 1 || logic > 0) && <p className="text-muted-foreground">{locale === "en"
        ? `${pages} page(s) · ${logic} question(s) with logic`
        : `${pages} 页 · ${logic} 道题含逻辑规则`}</p>}
      {report.sections.length > 0 && <details key={source.id} className="break-words">
        <summary className="cursor-pointer text-primary">{locale === "en" ? "Included report" : "配套报告"} · {report.title}</summary>
        <ol className="survey-scrollbar max-h-20 list-decimal overflow-auto pl-5 text-muted-foreground">
          {report.sections.map(section => <li key={section.id}>{section.title}</li>)}
        </ol>
      </details>}
      {adoptName && <Button type="button" size="sm" variant="outline" onClick={adoptName}>{t("survey.create.useName")}</Button>}
    </header>
    <ol key={source.id} tabIndex={0} className="survey-scrollbar max-h-60 flex-1 divide-y divide-border overflow-y-auto break-words px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      {questions.map((q, index) => <li key={q.id} className="space-y-1.5 py-3">
        {q.chapterId && q.chapterId !== questions[index-1]?.chapterId && <p className="rounded-control bg-muted px-2 py-1 font-semibold text-foreground">{q.chapterId}</p>}
        <div className="flex items-start justify-between gap-2">
          <strong className="min-w-0 text-13 font-medium">Q{index+1}　{q.title}{q.required && <span className="ml-1 text-destructive"><span aria-hidden>*</span><span className="sr-only">{locale === "en" ? "Required" : "必答"}</span></span>}</strong>
          <span className="shrink-0 rounded-control bg-muted px-1.5 py-0.5 text-11 text-muted-foreground">{surveyQuestionTypeLabel(q.config?.preset ?? q.type, t)}</span>
        </div>
        <ul className="grid gap-1 text-muted-foreground sm:grid-cols-2">
          {surveyChoices(q).map(({ id, label }) => {
            const target = q.config?.jumpTo?.find(rule => rule.optionId === id)?.targetId;
            const position = target ? questions.findIndex(other => other.id === target) : -1;
            return <li key={id}>· {label}{position >= 0 && <span className="ml-1 text-primary">→ Q{position+1}</span>}</li>;
          })}
        </ul>
        {q.config?.visibleWhen?.length ? <span className="text-primary">{locale === "en" ? "Conditional question" : "按条件显示"}</span> : null}
      </li>)}
    </ol>
  </section>;
}

export function SurveyTemplatePicker({
  builtins, templates, source, onSelect, selectRef, loading, busy, errorId, adoptName, loadError, retry,
}: Picker & {
  selectRef: React.RefObject<HTMLSelectElement>;
  busy: boolean;
  errorId?: string;
  adoptName?: () => void;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = React.useState("");
  const [groupFilter, setGroupFilter] = React.useState("");
  const [logicOnly, setLogicOnly] = React.useState(false);
  const search = React.useRef<HTMLInputElement>(null);
  const resultsList = React.useRef<HTMLDivElement>(null);
  const hintId = React.useId();
  React.useEffect(() => {
    if (resultsList.current) resultsList.current.scrollTop = 0;
  }, [query, groupFilter, logicOnly]);
  const index = React.useMemo(() => new Map(
    [...builtins, ...templates].map(entry => [entry, searchFields(entry)] as const)
  ), [builtins, templates]);
  const matches = (entry: Template, value = query) => {
    if (logicOnly && !details(entry).some(hasLogic)) return false;
    if (!value.trim()) return true;
    const fields = index.get(entry) ?? [];
    return normalizeTag(value.normalize("NFKC")).split(" ").every(term => matchesQuery(term, fields));
  };
  const groups = [
    ["survey.create.builtinGroup", builtins.filter(entry => matches(entry))],
    ["survey.create.libraryGroup", templates.filter(entry => matches(entry))],
  ] as const;
  const filtered = groups.filter(([group]) => !groupFilter || groupFilter === group);
  const results = filtered.flatMap(([, entries]) => entries);
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <legend className="sr-only">{t("survey.create.templateLabel")}</legend>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <Input ref={search} data-survey-template-search type="search" value={query} aria-label={t("survey.create.searchTemplates")}
          aria-describedby={hintId}
          placeholder={locale === "en" ? "Search templates, questions, choices or reports" : "搜索模板、题型、题目、选项或配套报告"}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape" && query) {
              event.preventDefault();
              setQuery("");
              return;
            }
            if (event.key === "ArrowDown" && !event.altKey && !event.metaKey && !event.ctrlKey && results.length) {
              event.preventDefault();
              resultsList.current?.querySelector("button")?.focus();
              return;
            }
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (results.length === 1) {
              onSelect(results[0]!.id);
              selectRef.current?.focus();
            }
          }} onChange={event => {
            const next = event.target.value;
            if (source && !matches(source, next)) onSelect("");
            setQuery(next);
          }} />
        <select ref={selectRef} aria-invalid={errorId ? true : undefined} aria-describedby={errorId}
          aria-label={t("survey.create.selectTemplate")} value={source?.id ?? ""} onChange={event => onSelect(event.target.value)}
          className="h-9 w-full min-w-0 rounded-control border border-border bg-card px-2 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="">{t(loading ? "survey.create.loadingTemplates" : "survey.create.templatePlaceholder")}</option>
          {filtered.map(([group, entries]) => entries.length > 0 && (
            <optgroup key={group} label={t(group)}>
              {entries.map(entry => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      {loadError && <div role="alert" className="flex flex-wrap items-center gap-2 text-13 text-destructive">
        {displaySurveyMessage(loadError, t, locale)}
        <Button type="button" variant="outline" onClick={retry}>{t("survey.templates.retry")}</Button>
      </div>}
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-1">
            <Button type="button" size="sm" variant={!groupFilter ? "secondary" : "ghost"}
              aria-pressed={!groupFilter} onClick={() => setGroupFilter("")}>{locale === "en" ? "All" : "全部"}</Button>
            {groups.map(([group, entries]) => <Button key={group} type="button" size="sm"
              variant={groupFilter === group ? "secondary" : "ghost"} aria-pressed={groupFilter === group} onClick={() => {
                setGroupFilter(group);
                if (source && !entries.includes(source)) onSelect("");
              }}>{t(group)} · {entries.length}</Button>)}
            <label className="flex min-h-8 cursor-pointer items-center gap-1.5 px-2 text-13">
              <input type="checkbox" className="size-4 cursor-pointer accent-primary" checked={logicOnly} onChange={event => {
                setLogicOnly(event.target.checked);
                if (event.target.checked && source && !details(source).some(hasLogic)) onSelect("");
              }}/>
              {locale === "en" ? "With logic" : "仅含逻辑"}
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-muted-foreground">
            <span role="status" aria-atomic="true">{locale === "en"
              ? `${results.length} template${results.length === 1 ? "" : "s"}`
              : `共 ${results.length} 个模板`}</span>
            <span id={hintId}>{locale === "en"
              ? "↓ to browse · Enter selects a single match · Esc clears search"
              : "↓ 浏览 · 单个结果按回车选择 · Esc 清空搜索"}</span>
          </div>
          {!loading && !results.length && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-dashed p-4 text-13">
              {t("survey.create.noTemplates")}
              <Button size="sm" type="button" variant="outline" onClick={() => { setQuery(""); setGroupFilter(""); setLogicOnly(false); search.current?.focus(); }}>
                {t("survey.create.resetQuery")}
              </Button>
            </div>
          )}
          <div ref={resultsList} className="survey-scrollbar grid max-h-44 min-w-0 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2 md:max-h-80"
            onKeyDown={event => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              const entries = Array.from(event.currentTarget.querySelectorAll("button"));
              const index = entries.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              const target = event.key === "Home" ? entries[0] : event.key === "End" ? entries.at(-1) :
                event.key === "ArrowDown" ? entries[index + 1] :
                event.key === "ArrowUp" ? entries[index - 1] ?? search.current : null;
              if (target) {
                event.preventDefault();
                target.focus();
              }
            }}>
            {filtered.map(([group, entries]) => entries.map(entry => {
              const selected = entry.id === source?.id;
              const Icon = group === "survey.create.builtinGroup" ? LayoutTemplate : FileText;
              return <button key={entry.id} type="button" aria-pressed={selected} onClick={() => onSelect(entry.id)}
                className={`flex min-w-0 flex-col gap-1.5 rounded-container border p-3 transition-colors only:col-span-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-accent-foreground bg-accent" : "border-border hover:border-primary"}`}>
                <span className="flex w-full items-center gap-2 text-12 text-muted-foreground">
                  <Icon className="size-4 text-primary" aria-hidden/>
                  {t("survey.workspace.questionCount", { count: details(entry).length })}
                  {selected && <CheckCircle2 className="ml-auto size-4 text-primary" aria-hidden/>}
                </span>
                <strong className="block max-w-full break-words text-14 font-semibold">{entry.title}</strong>
                <span className={`max-w-full break-words text-12 leading-relaxed text-muted-foreground ${results.length > 1 ? "line-clamp-2" : ""}`}>{entry.description}</span>
              </button>;
            }))}
          </div>
        </div>
        {source ? <TemplatePreview source={source} adoptName={adoptName}/> :
          <div className="hidden place-content-center rounded-container border border-dashed border-border text-center text-13 text-muted-foreground md:grid">
            <LayoutTemplate aria-hidden className="mx-auto mb-2 size-6"/>{t("survey.create.templatePlaceholder")}
          </div>}
      </div>
    </fieldset>
  );
}

export function SurveyTemplateDialog({ open, onOpenChange, onApply }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApply: (draft: ReturnType<typeof copySurveyTemplate>) => void;
}) {
  const { t, locale } = useI18n();
  const picker = useSurveyTemplates(open);
  const selectRef = React.useRef<HTMLSelectElement>(null);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent onEscapeKeyDown={guardTemplateSearchEscape} className="max-h-[92dvh] max-w-5xl gap-3 p-4 sm:p-6">
      <DialogTitle>{t("survey.create.template")}</DialogTitle>
      <DialogDescription>{locale === "en" ? "Copy questions and report settings into this draft. The template stays unchanged." : "复制题目和报告设置到当前草稿，保留原模板。"}</DialogDescription>
      <div className="survey-scrollbar min-h-0 overflow-auto p-1">
        <SurveyTemplatePicker {...picker} selectRef={selectRef} busy={false}/>
      </div>
      <footer className="flex justify-end gap-2 border-t border-border pt-3">
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
        <Button variant="primary" disabled={!picker.source} onClick={() => {
          if (!picker.source) return;
          onApply(copySurveyTemplate(picker.source));
          onOpenChange(false);
        }}>{locale === "en" ? "Use template" : "使用此模板"}</Button>
      </footer>
    </DialogContent>
  </Dialog>;
}
