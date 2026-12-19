"use client";

import { isSurveyPageElement, SURVEY_OTHER_OPTION_ID, surveyChoices, type SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { recentRange } from "@/lib/survey/local-range";
import { useState } from "react";
import { csvLayout, surveyCsvQuestions, type SurveyCsvOptions } from "@/lib/survey/response-csv";
import { emptyResponseFilter, type ResponseFilter } from "@/lib/survey/response-review";

const selectStyle = "h-9 w-full min-w-0 rounded-control border border-input bg-card px-2 text-13 text-card-foreground focus-visible:ring-2 focus-visible:ring-ring";
const fieldStyle = "grid min-w-0 gap-1 text-12 font-medium";

type FilterProps = { value: ResponseFilter; onChange: (v: ResponseFilter) => void };

export function FilterTags({ value, onChange }: FilterProps) {
  const { t, locale } = useI18n();
  const groups: [string, (keyof ResponseFilter)[]][] = [
    [locale === "en" ? "Dates" : "日期", ["from", "to"]],
    [t("survey.results.duration"), ["min", "max"]],
    [t("survey.results.filterQuestion"), ["questionId","optionId"]],
    [t("survey.results.reviewQuestion"), ["auditQuestion","auditState"]],
    [t("survey.results.check"), ["check"]],
    [t("survey.results.maxCompletion"), ["maxCompletion"]],
    [t("survey.results.reasonQuery"), ["reason"]],
    [t("survey.results.sortBy"), ["order"]],
  ];
  return <>{groups.map(([label,keys]) => {
    if (!keys.some(k => value[k] !== emptyResponseFilter[k])) return null;
    const clear = () => {
      const next = { ...value };
      for (const k of keys) next[k] = emptyResponseFilter[k];
      onChange(next);
    };
    return <button type="button" key={keys[0]} className="min-h-8 rounded-control bg-muted px-2 text-12"
      aria-label={(locale === "en" ? "Remove " : "移除") + label} onClick={clear}>{label} ×</button>;
  })}</>;
}

export function ResponseFilters({ questions, value, onChange, latest }: {
  latest?: number;
  questions: SurveyWorkflowQuestion[];
  value: ResponseFilter;
  onChange: (filter: ResponseFilter) => void;
}) {
  const { t, locale } = useI18n();
  const choices = questions.filter(q => ["single", "multi", "dropdown", "image_single", "image_multi", "scale"].includes(q.type));
  const question = choices.find(q => q.id === value.questionId);
  return (
    <div className="grid min-w-0 grid-cols-1 items-end gap-3 rounded-control border border-border p-3 sm:grid-cols-2">
      {latest !== undefined && Number.isFinite(latest) && <div className="flex flex-wrap items-center gap-2 text-12 sm:col-span-2">
        {locale === "en" ? "Through last submission" : "截至最后提交日"}
        {[7,30].map(n => <Button key={n} size="sm" variant="outline"
          onClick={() => onChange({...value, ...recentRange(latest,n)})}>
          {locale === "en" ? "Last "+n+" days" : "近 "+n+" 天"}</Button>)}
      </div>}
      {([
        ["from", "survey.results.fromDay", "date"], ["to", "survey.results.toDay", "date"],
        ["min", "survey.results.minSeconds", "number"], ["max", "survey.results.maxSeconds", "number"],
      ] as const).map(([key, label, type]) => (
        <label key={key} className={fieldStyle}>
          {t(label)}
          <Input type={type} min={type === "number" ? 0 : undefined} value={value[key]}
            onChange={e => onChange({ ...value, [key]: e.target.value })} />
        </label>
      ))}
      {choices.length > 0 && <>
        <label className={fieldStyle}>
          {t("survey.results.filterQuestion")}
          <select className={selectStyle} value={value.questionId} onChange={e => onChange({ ...value, questionId: e.target.value, optionId: "" })}>
            <option value="">{t("survey.results.anyQuestion")}</option>
            {choices.map(q => <option key={q.id} value={q.id}>{q.order}. {q.title}</option>)}
          </select>
        </label>
        <label className={fieldStyle}>
          {t("survey.results.filterChoice")}
          <select className={selectStyle} disabled={!question} value={value.optionId} onChange={e => onChange({ ...value, optionId: e.target.value })}>
            <option value="">{t("survey.results.anyAnswer")}</option>
            {question && surveyChoices(question).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            {question?.config?.other && <option value={SURVEY_OTHER_OPTION_ID}>{t("survey.results.otherOption")}</option>}
          </select>
        </label>
      </>}
      <label className={fieldStyle}>
        {t("survey.results.check")}
        <select className={selectStyle} value={value.check} onChange={e => onChange({ ...value, check: e.target.value })}>
          <option value="">{t("survey.results.allChecks")}</option>
          <option value="required">{t("survey.results.requiredIssue")}</option>
          <option value="invalid">{t("survey.results.invalidIssue")}</option>
          <option value="material">{t("survey.results.hasFiles")}</option>
        </select>
      </label>
      <label className={fieldStyle}>
        {t("survey.results.maxCompletion")}
        <Input type="number" min={0} max={100} step="any" value={value.maxCompletion}
          onChange={e => onChange({ ...value, maxCompletion: e.target.value })} />
      </label>
      <label className={fieldStyle}>
        {t("survey.results.reviewQuestion")}
        <select className={selectStyle} value={value.auditQuestion}
          onChange={e => onChange({ ...value, auditQuestion: e.target.value, auditState: "" })}>
          <option value="">{t("survey.results.anyQuestion")}</option>
          {questions.filter(q => !isSurveyPageElement(q)).map((q, i) => <option key={q.id} value={q.id}>{i + 1}. {q.title}</option>)}
        </select>
      </label>
      <label className={fieldStyle}>
        {t("survey.results.reviewState")}
        <select className={selectStyle} disabled={!value.auditQuestion} value={value.auditState}
          onChange={e => onChange({ ...value, auditState: e.target.value })}>
          <option value="">{t("survey.results.allChecks")}</option>
          {(["answered", "missing", "invalid", "skipped"] as const).map(state => (
            <option key={state} value={state}>{t(`survey.results.${state}`)}</option>
          ))}
        </select>
      </label>
      <label className={fieldStyle}>
        {t("survey.results.reasonQuery")}
        <Input type="search" placeholder={t("survey.results.reasonHint")} value={value.reason}
          onChange={e => onChange({ ...value, reason: e.target.value })} />
      </label>
      <label className={fieldStyle}>
        {t("survey.results.sortBy")}
        <select className={selectStyle} value={value.order} onChange={e => onChange({ ...value, order: e.target.value })}>
          <option value="source">{t("survey.results.sortSource")}</option>
          <option value="newest">{t("survey.results.sortNewest")}</option>
          <option value="oldest">{t("survey.results.sortOldest")}</option>
          <option value="shortest">{t("survey.results.sortShortest")}</option>
          <option value="leastComplete">{t("survey.results.lowFirst")}</option>
          <option value="mostComplete">{t("survey.results.highFirst")}</option>
          <option value="longest">{t("survey.results.sortLongest")}</option>
        </select>
      </label>
      <Button variant="ghost" className="justify-self-start" onClick={() => onChange(emptyResponseFilter)}>{t("survey.results.filterReset")}</Button>
    </div>
  );
}

export function CsvSettings({ questions, anonymity, value, onChange }: {
  questions: SurveyWorkflowQuestion[];
  anonymity: "anonymous" | "identified";
  value: SurveyCsvOptions;
  onChange: (value: SurveyCsvOptions) => void;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [query, setQuery] = useState("");
  const fields = surveyCsvQuestions(questions, anonymity);
  const shown = fields.filter(f => f.label.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = new Set(value.questionIds ?? fields.map(field => field.question.id));
  const canExpand = fields.some(({ question: q }) => q.type === "multi" || q.type === "image_multi" || q.type.startsWith("matrix_"));
  return (
    <div className="space-y-3 rounded-control border border-border p-3 text-12">
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={!!value.audit} onChange={e => onChange({ ...value, audit: e.target.checked })} />
        {t("survey.results.csvAudit")}
      </label>
      {value.audit && <p className="text-muted-foreground">{t("survey.results.csvAuditHelp")}</p>}
      {canExpand && <>
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" checked={value.wide} onChange={e => onChange({ ...value, wide: e.target.checked })} />
          {t("survey.results.csvWide")}
        </label>
        <p className="text-muted-foreground">{t("survey.results.csvWideHint")}</p>
      </>}
      <div className="flex flex-wrap items-center gap-2">
        <span>{t("survey.results.csvCount", { count: fields.filter(field => selected.has(field.question.id)).length, total: fields.length })}</span>
        <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, questionIds: undefined })}>{t("survey.results.csvAll")}</Button>
        <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, questionIds: [] })}>{t("survey.results.csvNone")}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" className="h-8 min-w-0 flex-1" value={query}
          aria-label={en ? "Search CSV fields" : "查找导出题目"}
          placeholder={en ? "Question number or text" : "题号或题干"}
          onChange={e => setQuery(e.target.value)} />
        {query.trim() && <Button size="sm" variant="outline" disabled={!shown.length}
          onClick={() => onChange({ ...value, questionIds: shown.map(f => f.question.id) })}>
          {en ? "Only matches" : "仅选匹配项"} ({shown.length})
        </Button>}
        <span aria-live="polite">{csvLayout(questions, anonymity, value).headers.length}{en ? " CSV columns" : " 列（含元数据）"}</span>
      </div>
      <div className="survey-scrollbar grid max-h-48 gap-1 overflow-auto sm:grid-cols-2">
        {shown.map(({ question, label }) => (
          <label key={question.id} className="flex min-w-0 items-baseline gap-2 py-1">
            <input type="checkbox" checked={selected.has(question.id)} onChange={e => {
              const next = new Set(selected);
              if (e.target.checked) next.add(question.id);
              else next.delete(question.id);
              onChange({ ...value, questionIds: [...next] });
            }} />
            <span className="min-w-0 break-words">{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

export function ResponsePagination({ page, pages, size, total, onPage, onSize }: {
  page: number;
  pages: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-2 text-12">
      {total > 0 && <span className="text-muted-foreground">{t("survey.results.pageRange", {
        first: page * size + 1, last: Math.min((page + 1) * size, total), total,
      })}</span>}
      {(total > 10 || size !== 10) && <label className="flex items-center gap-2">
        {t("survey.results.pageSize")}
        <select className={selectStyle} value={size} onChange={e => onSize(Number(e.target.value))}>
          {[10, 25, 50].map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>}
      <Button size="sm" variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)}>{t("survey.results.previousPage")}</Button>
      <span>{page + 1} / {pages}</span>
      <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>{t("survey.results.nextPage")}</Button>
      {pages > 1 && <form key={page} className="flex items-center gap-2" onSubmit={event => {
        event.preventDefault();
        const target = Number(new FormData(event.currentTarget).get("page"));
        if (Number.isInteger(target) && target >= 1 && target <= pages) onPage(target - 1);
      }}>
        <Input type="number" aria-label={t("survey.results.jumpPage")} name="page" className="h-8 w-20" min={1} max={pages} defaultValue={page + 1} required />
        <Button size="sm" type="submit" variant="outline">{t("survey.results.jump")}</Button>
      </form>}
    </div>
  );
}
