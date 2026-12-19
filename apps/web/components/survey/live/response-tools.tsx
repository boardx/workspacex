"use client";

import { isSurveyPageElement, SURVEY_OTHER_OPTION_ID, surveyChoices, type SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { recentRange } from "@/lib/survey/local-range";
import { useRef, useState } from "react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { csvLayout, surveyCsvQuestions, type SurveyCsvOptions } from "@/lib/survey/response-csv";
import { emptyResponseFilter, type ResponseFilter } from "@/lib/survey/response-review";

const selectStyle = "h-9 w-full min-w-0 rounded-control border border-input bg-card px-2 text-13 text-card-foreground focus-visible:ring-2 focus-visible:ring-ring";
const fieldStyle = "grid min-w-0 gap-1 text-12 font-medium";

type FilterProps = { value: ResponseFilter; onChange: (v: ResponseFilter) => void };

const orderOptions = [
  ["source", "survey.results.sortSource"], ["newest", "survey.results.sortNewest"],
  ["oldest", "survey.results.sortOldest"], ["shortest", "survey.results.sortShortest"],
  ["leastComplete", "survey.results.lowFirst"], ["mostComplete", "survey.results.highFirst"],
  ["longest", "survey.results.sortLongest"],
] as const;
const checkOptions = [
  ["required", "survey.results.requiredIssue"], ["invalid", "survey.results.invalidIssue"],
  ["material", "survey.results.hasFiles"],
] as const;
const auditStates = ["answered", "missing", "invalid", "skipped"] as const;
const isChoiceQuestion = (q: SurveyWorkflowQuestion) =>
  ["single", "multi", "dropdown", "image_single", "image_multi", "scale"].includes(q.type);

function bounds(low: string, high: string) {
  if (low && high) return low === high ? low : low + " – " + high;
  return low ? "≥ " + low : high ? "≤ " + high : "";
}

export function FilterTags({ value, onChange, questions = [] }: FilterProps & { questions?: SurveyWorkflowQuestion[] }) {
  const { t, locale } = useI18n();
  const fields = questions.filter(q => !isSurveyPageElement(q));
  const title = (id: string) => {
    const i = fields.findIndex(q => q.id === id);
    return i < 0 ? "" : "Q" + (i + 1) + " " + fields[i]!.title;
  };
  const choice = fields.find(q => q.id === value.questionId);
  const option = !choice || !value.optionId ? "" : value.optionId === SURVEY_OTHER_OPTION_ID
    ? t("survey.results.otherOption") : surveyChoices(choice).find(o => o.id === value.optionId)?.label;
  const state = auditStates.find(s => s === value.auditState);
  const check = checkOptions.find(([key]) => key === value.check);
  const order = orderOptions.find(([key]) => key === value.order);
  const groups: [string, (keyof ResponseFilter)[], string][] = [
    [locale === "en" ? "Dates" : "日期", ["from", "to"], bounds(value.from, value.to)],
    [t("survey.results.duration"), ["min", "max"], t("survey.results.seconds", { count: bounds(value.min, value.max) })],
    [t("survey.results.filterQuestion"), ["questionId","optionId"], [option, title(value.questionId)].filter(Boolean).join(" · ")],
    [t("survey.results.reviewQuestion"), ["auditQuestion","auditState"],
      [state && t(`survey.results.${state}`), title(value.auditQuestion)].filter(Boolean).join(" · ")],
    [t("survey.results.check"), ["check"], check ? t(check[1]) : ""],
    [t("survey.results.maxCompletion"), ["maxCompletion"], value.maxCompletion + "%"],
    [t("survey.results.reasonQuery"), ["reason"], value.reason.trim()],
    [t("survey.results.sortBy"), ["order"], order ? t(order[1]) : ""],
  ];
  return <>{groups.map(([label,keys,detail]) => {
    if (!keys.some(k => value[k] !== emptyResponseFilter[k])) return null;
    const clear = () => {
      const next = { ...value };
      for (const k of keys) next[k] = emptyResponseFilter[k];
      onChange(next);
    };
    return <button type="button" key={keys[0]} className="inline-flex min-h-8 min-w-0 max-w-full items-center gap-1 rounded-control bg-muted px-2 text-12"
      aria-label={(locale === "en" ? "Remove " : "移除") + label} title={detail} onClick={clear}>
      <span className="truncate sm:max-w-xs">{label} {detail}</span><span aria-hidden>×</span>
    </button>;
  })}</>;
}

export function ResponseFilters({ questions, value, onChange, latest }: {
  latest?: number;
  questions: SurveyWorkflowQuestion[];
  value: ResponseFilter;
  onChange: (filter: ResponseFilter) => void;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const toField = useRef<HTMLInputElement>(null);
  const maxField = useRef<HTMLInputElement>(null);
  const dateReversed = Boolean(value.to && value.from > value.to);
  const durationReversed = [value.min, value.max].every(s => s && Number.isSafeInteger(Number(s)) && Number(s) >= 0)
    && Number(value.min) > Number(value.max);
  const fields = questions.filter(q => !isSurveyPageElement(q));
  const choices = fields.filter(isChoiceQuestion);
  const question = choices.find(q => q.id === value.questionId);
  return (
    <div className="grid min-w-0 grid-cols-1 items-end gap-3 rounded-control border border-border p-3 sm:grid-cols-2">
      {latest !== undefined && Number.isFinite(latest) && <div className="flex flex-wrap items-center gap-2 text-12 sm:col-span-2">
        {en ? "Through last submission" : "截至最后提交日"}
        {[1, 7, 30].map(n => {
          const range = recentRange(latest, n);
          const active = value.from === range.from && value.to === range.to;
          return <Button key={n} size="sm" variant={active ? "primary" : "outline"} aria-pressed={active}
            onClick={() => { if (!active) onChange({...value, ...range}); }}>
            {n === 1 ? (en ? "Last submission day" : "最后提交日") : (en ? "Last "+n+" days" : "近 "+n+" 天")}
          </Button>;
        })}
      </div>}
      {([
        ["from", "survey.results.fromDay", "date"], ["to", "survey.results.toDay", "date"],
        ["min", "survey.results.minSeconds", "number"], ["max", "survey.results.maxSeconds", "number"],
      ] as const).map(([key, label, type]) => (
        <div className="min-w-0 space-y-1 self-start" key={key}>
          <label className={fieldStyle}>
            {t(label)}
            <Input type={type} min={type === "number" ? 0 : undefined} value={value[key]}
              ref={key === "to" ? toField : key === "max" ? maxField : undefined}
              aria-invalid={(key === "to" && dateReversed) || (key === "max" && durationReversed) || undefined}
              onChange={e => onChange({ ...value, [key]: e.target.value })} />
          </label>
          {key === "to" && dateReversed && <Button size="sm" variant="outline" onClick={() => {
            onChange({...value, from: value.to, to: value.from});
            toField.current?.focus();
          }}>{en ? "Swap dates" : "互换起止日期"}</Button>}
          {key === "max" && durationReversed && <Button size="sm" variant="outline" onClick={() => {
            onChange({...value, min: value.max, max: value.min});
            maxField.current?.focus();
          }}>{en ? "Swap duration limits" : "互换用时上下限"}</Button>}
        </div>
      ))}
      {choices.length > 0 && <>
        <label className={fieldStyle}>
          {t("survey.results.filterQuestion")}
          <select className={selectStyle} value={value.questionId} onChange={e => onChange({ ...value, questionId: e.target.value, optionId: "" })}>
            <option value="">{t("survey.results.anyQuestion")}</option>
            {fields.map((q, i) => isChoiceQuestion(q) && <option key={q.id} value={q.id}>{i + 1}. {q.title}</option>)}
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
          {checkOptions.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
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
          {fields.map((q, i) => <option key={q.id} value={q.id}>{i + 1}. {q.title}</option>)}
        </select>
      </label>
      <label className={fieldStyle}>
        {t("survey.results.reviewState")}
        <select className={selectStyle} disabled={!value.auditQuestion} value={value.auditState}
          onChange={e => onChange({ ...value, auditState: e.target.value })}>
          <option value="">{t("survey.results.allChecks")}</option>
          {auditStates.map(state => (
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
          {orderOptions.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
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
  const selectedCount = fields.filter(field => selected.has(field.question.id)).length;
  const additions = shown.filter(({ question }) => !selected.has(question.id)).map(({ question }) => question.id);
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
        <span aria-live="polite">{t("survey.results.csvCount", { count: selectedCount, total: fields.length })}</span>
        <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, questionIds: undefined })}>{t("survey.results.csvAll")}</Button>
        <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, questionIds: [] })}>{t("survey.results.csvNone")}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" className="h-8 min-w-0 flex-1 basis-40" value={query}
          aria-label={en ? "Search CSV fields" : "查找导出题目"}
          placeholder={en ? "Question number or text" : "题号或题干"}
          onChange={e => setQuery(e.target.value)} />
        {query.trim() && <>
          <Button size="sm" variant="outline" disabled={!shown.length}
            onClick={() => onChange({ ...value, questionIds: shown.map(f => f.question.id) })}>
            {en ? "Only matches" : "仅选匹配项"} ({shown.length})
          </Button>
          <Button size="sm" variant="outline" disabled={!additions.length}
            onClick={() => onChange({ ...value, questionIds: [...selected, ...additions] })}>
            {en ? "Add matches" : "追加匹配项"} ({additions.length})
          </Button>
        </>}
        <span aria-live="polite">{csvLayout(questions, anonymity, value).headers.length}{en ? " CSV columns" : " 列（含元数据）"}</span>
      </div>
      {!selectedCount && <p role="status" className="text-muted-foreground">
        {en ? "No questions selected. The CSV will contain metadata only." : "未选择题目，CSV 将仅导出元数据。"}
      </p>}
      {query.trim() && !shown.length && <p role="status" className="text-muted-foreground">
        {en ? "No matching questions. Your selection is unchanged." : "没有匹配的题目，已保留原选择。"}
      </p>}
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
  const { t, locale } = useI18n();
  const first = locale === "en" ? "First page" : "首页";
  const last = locale === "en" ? "Last page" : "末页";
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
      <div className="flex flex-wrap items-center gap-1">
        {pages > 2 && <Button size="sm" variant="outline" className="px-1.5" title={first} aria-label={first}
          disabled={page === 0} onClick={() => onPage(0)}><ChevronsLeft aria-hidden size={16} /></Button>}
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)}>{t("survey.results.previousPage")}</Button>
        <span aria-live="polite" className="px-1 tabular-nums">{page + 1} / {pages}</span>
        <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>{t("survey.results.nextPage")}</Button>
        {pages > 2 && <Button size="sm" variant="outline" className="px-1.5" title={last} aria-label={last}
          disabled={page >= pages - 1} onClick={() => onPage(pages - 1)}><ChevronsRight aria-hidden size={16} /></Button>}
      </div>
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
