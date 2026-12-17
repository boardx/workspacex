"use client";

import * as React from "react";
import type { SurveyResponse, SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { surveyNpsBreakdown, surveyPercentile, surveyTimeline, type SurveyCoverage } from "@/lib/survey/insights";

export function AnswerCounts({ data }: { data: SurveyCoverage }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-12 tabular-nums text-muted-foreground">
      <span>{t("survey.insights.missing", { count: data.missing })}</span>
      <span>{t("survey.insights.skipped", { count: data.skipped })}</span>
      <span className={data.invalid ? "text-warning" : undefined}>{t("survey.insights.invalid", { count: data.invalid })}</span>
    </div>
  );
}

export function CoverageOverview({ items, coverage, navigate }: {
  items: SurveyWorkflowQuestion[];
  coverage: Map<string, SurveyCoverage>;
  navigate: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const ranked = items.map((q, i) => ({ q, index: i + 1, data: coverage.get(q.id)! }))
    .sort((a, b) => b.data.missing - a.data.missing || b.data.invalid - a.data.invalid);
  return (
    <div className="space-y-3">
      <p className="text-12 text-muted-foreground">{t("survey.insights.basis")}</p>
      <div className="divide-y divide-border">
        {ranked.map(({ q, index, data }) => {
          const eligible = data.answered + data.missing + data.invalid;
          return (
            <button type="button" key={q.id} aria-label={t("survey.insights.jump", { index, title: q.title })}
              onClick={() => navigate(q.id)} className="block w-full space-y-2 rounded-control px-2 py-3 text-left transition-colors hover:bg-muted">
              <span className="flex justify-between gap-3 text-13 font-medium">
                <span className="min-w-0 break-words">{index}. {q.title}</span>
                <span className="shrink-0 tabular-nums">{eligible ? percent.format(data.answered / eligible) : "—"}</span>
              </span>
              <AnswerCounts data={data} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AnswerText({ value }: { value: string }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div className="rounded-control bg-muted p-3 text-13">
      <p className="whitespace-pre-wrap break-words">{!expanded && value.length > 160 ? value.slice(0, 160) + "…" : value}</p>
      {value.length > 160 && <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? t("survey.insights.less") : t("survey.insights.expand")}
      </Button>}
    </div>
  );
}

export function TextAnswers({ texts }: { texts: string[] }) {
  const { t } = useI18n();
  const [query, setQuery] = React.useState("");
  const [limit, setLimit] = React.useState(5);
  const term = query.trim().toLowerCase();
  const matches = term ? texts.filter(value => value.toLowerCase().includes(term)) : texts;
  return (
    <div className="space-y-3">
      <input type="search" className="h-9 w-full rounded-control border border-border bg-background px-3 text-13"
        aria-label={t("survey.insights.query")} placeholder={t("survey.insights.query")} value={query}
        onChange={e => { setQuery(e.target.value); setLimit(5); }} />
      <p role="status" className="text-12 text-muted-foreground">{t("survey.insights.found", { count: matches.length })}</p>
      {matches.slice(0, limit).map((value, i) => <AnswerText key={i + ":" + value} value={value} />)}
      {limit < matches.length && <Button variant="outline" size="sm" onClick={() => setLimit(limit + 10)}>{t("survey.insights.more")}</Button>}
    </div>
  );
}

export function NumericSummary({ numbers, nps }: { numbers: number[]; nps: boolean }) {
  const { t, locale } = useI18n();
  if (!numbers.length) return null;
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const breakdown = nps ? surveyNpsBreakdown(numbers) : null;
  const values = breakdown
    ? (["promoters", "passives", "detractors"] as const).map(key => ({
      label: t(`survey.insights.${key}`), value: breakdown[key] + " · " + percent.format(breakdown[key] / numbers.length),
    }))
    : [
      { label: t("survey.insights.min"), value: format.format(numbers[0]!) },
      { label: "P25", value: format.format(surveyPercentile(numbers, 0.25)!) },
      { label: t("survey.insights.median"), value: format.format(surveyPercentile(numbers, 0.5)!) },
      { label: "P75", value: format.format(surveyPercentile(numbers, 0.75)!) },
      { label: t("survey.insights.max"), value: format.format(numbers[numbers.length - 1]!) },
    ];
  return (
    <div role="group" aria-label={nps ? t("survey.insights.nps") : t("survey.insights.quartiles")}
      className="flex flex-wrap gap-2">
      {values.map(({ label, value }) => (
        <div key={label} className="flex-1 rounded-control bg-muted px-3 py-2">
          <p className="whitespace-nowrap text-12 text-muted-foreground">{label}</p>
          <strong className="whitespace-nowrap text-14 tabular-nums">{value}</strong>
        </div>
      ))}
    </div>
  );
}

export function CollectionTimeline({ responses }: { responses: SurveyResponse[] }) {
  const { t } = useI18n();
  const [unit, setUnit] = React.useState<"day" | "week">("day");
  const rows = React.useMemo(() => surveyTimeline(responses, unit), [responses, unit]);
  const max = rows.reduce((m, row) => Math.max(m, row.total), 1);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(["day", "week"] as const).map(key => (
          <Button key={key} size="sm" variant={unit === key ? "secondary" : "ghost"} aria-pressed={unit === key}
            onClick={() => setUnit(key)}>{t(`survey.insights.${key}`)}</Button>
        ))}
        <p className="text-12 text-muted-foreground">{t("survey.insights.utc")}</p>
      </div>
      {rows.length === 0 ? <p className="text-13">{t("survey.insights.empty")}</p> : (
        <table className="w-full text-right text-13 tabular-nums" aria-label={t("survey.insights.timeline")}>
          <thead className="text-muted-foreground">
            <tr><th className="w-24 text-left">{t("survey.insights.date")}</th><th aria-hidden />
              <th className="w-14">{t("survey.insights.total")}</th><th className="w-14">{t("survey.insights.valid")}</th></tr>
          </thead>
          <tbody>{rows.map(row => (
            <tr key={row.date} className="border-t border-border">
              <td className="py-3 text-left">{row.date}</td>
              <td aria-hidden><div className="h-2 overflow-hidden rounded-control bg-muted">
                <div className="h-full bg-primary/30" style={{ width: `${100 * row.total / max}%` }}>
                  <div className="h-full bg-primary" style={{ width: `${100 * row.valid / row.total}%` }} />
                </div>
              </div></td>
              <td>{row.total}</td><td>{row.valid}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
