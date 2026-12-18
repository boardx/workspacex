"use client";

import * as React from "react";
import { SURVEY_REPORT_SHARE_MIN_SAMPLE, type SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { csvRow, downloadSurveyFile } from "@/lib/survey/survey-export";
import {
  aggregateMeasure, canGroup, comparisonIssue, isMultiple, measureOf,
  type AnalysisBatch, type Measure,
} from "@/lib/survey/summary-measures";

export type { AnalysisBatch } from "@/lib/survey/summary-measures";

function ExportTable({ kind, columns, rows, blocked }: {
  blocked: boolean;
  kind: "cross" | "comparison";
  columns: string[];
  rows: (string | number)[][];
}) {
  const { t } = useI18n();
  const [failed, setFailed] = React.useState(false);
  if (blocked) return (
    <p role="status" className="text-12 text-warning">
      {t("survey.insights.noExport", { count: SURVEY_REPORT_SHARE_MIN_SAMPLE })}
    </p>
  );
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {failed && <span role="alert" className="text-12 text-destructive">{t("survey.insights.csvError")}</span>}
      <Button variant="outline" size="sm" onClick={() => {
        try {
          const csv = "\uFEFF" + [columns, ...rows].map(csvRow).join("\r\n") + "\r\n";
          downloadSurveyFile(csv, "csv", "survey-" + kind);
          setFailed(false);
        } catch {
          setFailed(true);
        }
      }}>{t(kind === "cross" ? "survey.insights.csvCross" : "survey.insights.csvDelta")}</Button>
    </div>
  );
}

function useMeasureFormat(statistic?: Measure) {
  const { t, locale } = useI18n();
  const fraction = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const share = statistic === "percentage";
  return {
    share,
    title: t(share ? "survey.insights.sharePoints" : statistic === "mean" ? "survey.insights.mean" : "survey.insights.npsScore"),
    format: (value: number) => share ? percent.format(value / 100) : fraction.format(value),
  };
}

const selectStyle = "block h-9 w-full truncate rounded-control border border-border bg-background px-3";

export function CrossTable({ batch }: { batch: AnalysisBatch }) {
  const { t } = useI18n();
  const [metricId, setMetric] = React.useState("");
  const [groupId, setGroup] = React.useState("");
  const [order, setOrder] = React.useState("group");
  const groups = batch.questions.filter(canGroup);
  const metrics = batch.questions.filter(q => measureOf(q) && groups.some(candidate => candidate.id !== q.id));
  const metric = metrics.find(q => q.id === metricId) ?? metrics[0];
  const candidates = groups.filter(q => q.id !== metric?.id);
  const group = candidates.find(q => q.id === groupId) ?? candidates[0];
  const result = React.useMemo(() => metric && group && aggregateMeasure(batch, metric, group), [batch, metric, group]);
  const { share, title, format } = useMeasureFormat(metric && measureOf(metric));
  if (!metric || !group || !result) return <p className="text-13">{t("survey.insights.needTwo")}</p>;

  const rows = result.rows.map(row => ({
    ...row, option: row.other ? t("survey.insights.otherText") : row.option,
  }));
  if (order === "size") rows.sort((a, b) => b.base - a.base);
  if (order === "value" && !share) rows.sort((a, b) => b.value - a.value);
  const columns = [
    t("survey.insights.group"), ...(share ? [t("survey.insights.option"), t("survey.insights.count")] : []),
    t("survey.insights.base"), title,
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {([
          ["metric", metrics, metric, setMetric],
          ["group", candidates, group, setGroup],
        ] as const).map(([key, options, selected, change]) => (
          <label key={key} className="min-w-0 space-y-1 text-13">
            <span>{t(`survey.insights.${key}`)}</span>
            <select value={selected.id} onChange={e => { change(e.target.value); setOrder("group"); }} className={selectStyle}>
              {options.map(q => <option key={q.id} value={q.id}>
                {t("survey.insights.indexLabel", { index: q.order, title: q.title })}
              </option>)}
            </select>
          </label>
        ))}
        <label className="min-w-0 space-y-1 text-13">
          <span>{t("survey.insights.groupOrder")}</span>
          <select value={order} onChange={e => setOrder(e.target.value)} className={selectStyle}>
            <option value="group">{t("survey.insights.byName")}</option>
            <option value="size">{t("survey.insights.bySize")}</option>
            {!share && <option value="value">{t("survey.insights.byValue")}</option>}
          </select>
        </label>
      </div>
      <p className="text-12 text-muted-foreground">{t("survey.insights.groupBasis", { count: SURVEY_REPORT_SHARE_MIN_SAMPLE })}</p>
      {isMultiple(metric) && <p className="text-12 text-muted-foreground">{t("survey.results.multiBasis")}</p>}
      {result.suppressed && <p className="text-13 text-warning">{t("survey.insights.small")}</p>}
      {!rows.length ? <p className="text-13">{t("survey.insights.empty")}</p> : <>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed break-words text-left text-12 tabular-nums sm:text-13" aria-label={t("survey.insights.table")}>
            <thead className="text-muted-foreground">
              <tr>{columns.map((label, i) => (
                <th key={label} className={i >= (share ? 2 : 1) ? "text-right" : "text-left"}>
                  {share && i === columns.length - 1 ? t("survey.insights.share") : label}
                </th>
              ))}</tr>
            </thead>
            <tbody>{rows.map((row, i) => (
              <tr className="border-t border-border" key={i}>
                <td className="py-3 pr-1">{row.group}</td>
                {share && <><td>{row.option}</td><td className="text-right">{row.count}</td></>}
                <td className="text-right">{row.base}</td>
                <td className="text-right font-medium">{format(row.value)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <ExportTable kind="cross" blocked={result.exportBlocked}
          columns={[t("survey.insights.metric"), t("survey.insights.groupQuestion"), ...columns]}
          rows={rows.map(row => [metric.title, group.title, row.group, ...(share ? [row.option, row.count] : []), row.base, row.value])} />
      </>}
    </div>
  );
}

type BatchProps = { current: AnalysisBatch; previous: AnalysisBatch; question: SurveyWorkflowQuestion };

function BatchTable({ current, previous, question }: BatchProps) {
  const { t, locale } = useI18n();
  const { share, title, format } = useMeasureFormat(measureOf(question));
  const issue = React.useMemo(() => comparisonIssue(previous, current, question), [previous, current, question]);
  const series = React.useMemo(() => issue ? null : [
    aggregateMeasure(previous, question), aggregateMeasure(current, question),
  ] as const, [issue, previous, current, question]);
  if (issue) return <p className="text-13">{t(issue)}</p>;
  if (!series?.[0].rows.length || !series[1].rows.length) {
    return <p className="text-13">{t("survey.insights.threshold", { count: SURVEY_REPORT_SHARE_MIN_SAMPLE })}</p>;
  }
  const [before, after] = [series[0].rows, series[1].rows] as const;
  if (before.length !== after.length || after.some((row, i) => row.option !== before[i]?.option)) {
    return <p className="text-13">{t("survey.insights.changed")}</p>;
  }
  const delta = new Intl.NumberFormat(locale, { signDisplay: "exceptZero", maximumFractionDigits: share ? 1 : 2 });
  const columns = [
    t(share ? "survey.insights.option" : "survey.insights.measure"), t("survey.insights.previous"),
    t("survey.insights.current"), t(share ? "survey.insights.change" : "survey.insights.absolute"),
  ];
  const rows = after.map((row, i) => ({
    label: share ? row.option : title,
    oldValue: before[i]!.value, value: row.value, difference: row.value - before[i]!.value,
  }));
  const previousBase = before[0]!.base;
  const currentBase = after[0]!.base;
  return (
    <>
      <p className="text-12 text-muted-foreground">{t("survey.insights.bases", { previous: previousBase, current: currentBase })}</p>
      <table className="w-full table-fixed break-words text-right text-12 tabular-nums sm:text-13" aria-label={t("survey.insights.comparison")}>
        <thead className="text-muted-foreground">
          <tr>{columns.map((label, i) => <th key={label} className={i === 0 ? "text-left" : undefined}>{label}</th>)}</tr>
        </thead>
        <tbody>{rows.map((row, i) => (
          <tr className="border-t border-border" key={i}>
            <td className="py-3 text-left">{row.label}</td>
            <td>{format(row.oldValue)}</td><td>{format(row.value)}</td>
            <td className="font-medium">{delta.format(row.difference)}</td>
          </tr>
        ))}</tbody>
      </table>
      <ExportTable kind="comparison" blocked={series.some(item => item.exportBlocked)} columns={[
        t("survey.insights.metric"), t("survey.insights.measureUnit"), t("survey.insights.previousBase"), t("survey.insights.currentBase"), ...columns,
      ]} rows={rows.map(row => [question.title, share ? t("survey.insights.shareUnit") : title, previousBase, currentBase, row.label, row.oldValue, row.value, row.difference])} />
    </>
  );
}

export function PreviousBatchComparison({ current, previous, question }: BatchProps) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  if (!measureOf(question) || question.config?.other) return null;
  return (
    <div className="space-y-3">
      <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t("survey.insights.hide") : t("survey.insights.compare")}
      </Button>
      {open && <BatchTable current={current} previous={previous} question={question} />}
    </div>
  );
}
