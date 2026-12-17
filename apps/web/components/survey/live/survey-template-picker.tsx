"use client";
import * as React from "react";
import { isSurveyPageElement } from "@repo/contracts/survey-question-types";
import { useI18n } from "@/lib/i18n/provider";
import { matchesQuery } from "@/lib/tag-utils";
import type { BuiltinSurveyTemplate } from "@/lib/survey/builtin-templates";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Template = BuiltinSurveyTemplate;
export function SurveyTemplatePicker({
  builtins, templates, source, onSelect, selectRef, loading, busy, errorId, adoptName,
}: {
  builtins: Template[];
  templates: Template[];
  source?: Template;
  onSelect: (selected: string) => void;
  selectRef: React.RefObject<HTMLSelectElement>;
  loading: boolean;
  busy: boolean;
  errorId?: string;
  adoptName?: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = React.useState("");
  const search = React.useRef<HTMLInputElement>(null);
  const matches = (entry: Template, value = query) => matchesQuery(value, [entry.title, entry.description]);
  const groups = [
    ["survey.create.builtinGroup", builtins.filter(entry => matches(entry))],
    ["survey.create.libraryGroup", templates.filter(entry => matches(entry))],
  ] as const;
  const empty = groups.every(([, entries]) => !entries.length);
  const questions = source?.questions.filter(question => !isSurveyPageElement(question)) ?? [];
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-2">
      <legend className="mb-2 text-13 font-medium">{t("survey.create.templateLabel")}</legend>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <Input ref={search} type="search" value={query} aria-label={t("survey.create.searchTemplates")}
          placeholder={t("survey.create.templateQuery")} onChange={event => {
            const next = event.target.value;
            if (source && !matches(source, next)) onSelect("");
            setQuery(next);
          }} />
        <select ref={selectRef} aria-invalid={errorId ? true : undefined} aria-describedby={errorId}
          aria-label={t("survey.create.selectTemplate")} value={source?.id ?? ""} onChange={event => onSelect(event.target.value)}
          className="h-9 w-full min-w-0 rounded-control border border-border bg-card px-2 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="">{t(loading ? "survey.create.loadingTemplates" : "survey.create.templatePlaceholder")}</option>
          {groups.map(([group, entries]) => entries.length > 0 && (
            <optgroup key={group} label={t(group)}>
              {entries.map(entry => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      {!loading && empty && query && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-13">
          {t("survey.create.noTemplates")}
          <Button size="sm" type="button" variant="outline" onClick={() => { setQuery(""); search.current?.focus(); }}>
            {t("survey.create.resetQuery")}
          </Button>
        </div>
      )}
      {source && (
        <section aria-label={t("survey.create.templatePreview")} className="space-y-2 rounded-lg border border-border p-3 text-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{t("survey.create.templateSize", {
              count: questions.length, required: questions.filter(question => question.required).length,
            })}</p>
            {adoptName && <Button type="button" size="sm" variant="outline" onClick={adoptName}>{t("survey.create.useName")}</Button>}
          </div>
          {source.description && <p className="break-words text-muted-foreground">{source.description}</p>}
          <ol tabIndex={0} className="survey-scrollbar max-h-32 list-decimal space-y-1 overflow-y-auto break-words pl-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {questions.map(question => <li key={question.id}>{question.title}</li>)}
          </ol>
        </section>
      )}
    </fieldset>
  );
}
