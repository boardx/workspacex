"use client";

import * as React from "react";
import {
  compileSurveyReport, SURVEY_REPORT_SHARE_MIN_SAMPLE, SurveyReportBlockSchema,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

export type AnalysisBatch = { questions: SurveyWorkflowQuestion[]; responses: SurveyResponse[] };

function singleChoice(q: SurveyWorkflowQuestion) {
  return ["single", "dropdown", "image_single"].includes(q.type);
}

function percentages(batch: AnalysisBatch, question: SurveyWorkflowQuestion, group?: SurveyWorkflowQuestion) {
  const block = SurveyReportBlockSchema.parse({
    id: "percentage", title: question.title, type: "table", statistic: "percentage", questionIds: [question.id],
    groupByQuestionId: group?.id, minGroupSize: SURVEY_REPORT_SHARE_MIN_SAMPLE,
  });
  return compileSurveyReport({
    id: "compare", title: question.title,
    sections: [{ id: "answers", title: question.title, interpretation: false, blocks: [block] }],
  }, batch.questions, batch.responses).sections[0]!.blocks[0]!;
}

function optionName(label: string, title: string) {
  const prefix = title + " · ";
  return label.startsWith(prefix) ? label.slice(prefix.length) : label;
}

export function CrossTable({ batch }: { batch: AnalysisBatch }) {
  const { t, locale } = useI18n();
  const [metricId, setMetric] = React.useState("");
  const [groupId, setGroup] = React.useState("");
  const choices = batch.questions.filter(singleChoice);
  const groups = choices.filter(q => !q.config?.other);
  const metrics = choices.filter(q => groups.some(candidate => candidate.id !== q.id));
  const metric = metrics.find(q => q.id === metricId) ?? metrics[0];
  const candidates = groups.filter(q => q.id !== metric?.id);
  const group = candidates.find(q => q.id === groupId) ?? candidates[0];
  const result = React.useMemo(() => metric && group && percentages(batch, metric, group), [batch, metric, group]);
  if (!metric || !group || !result) return <p className="text-13">{t("survey.insights.needTwo")}</p>;
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          ["metric", metrics, metric, setMetric],
          ["group", candidates, group, setGroup],
        ] as const).map(([key, options, selected, change]) => (
          <label key={key} className="min-w-0 space-y-1 text-13">
            <span>{t(`survey.insights.${key}`)}</span>
            <select value={selected.id} onChange={e => change(e.target.value)}
              className="block h-9 w-full truncate rounded-control border border-border bg-background px-3">
              {options.map(q => <option key={q.id} value={q.id}>{q.title}</option>)}
            </select>
          </label>
        ))}
      </div>
      <p className="text-12 text-muted-foreground">{t("survey.insights.groupBasis", { count: SURVEY_REPORT_SHARE_MIN_SAMPLE })}</p>
      {!!result.warnings?.length && <p className="text-13 text-warning">{t("survey.insights.small")}</p>}
      {!result.rows.length ? <p className="text-13">{t("survey.insights.empty")}</p> : (
        <table className="w-full table-fixed break-words text-left text-13 tabular-nums" aria-label={t("survey.insights.table")}>
          <thead className="text-muted-foreground">
            <tr><th>{t("survey.insights.group")}</th><th>{t("survey.insights.option")}</th>
              <th className="text-right">{t("survey.insights.count")}</th><th className="text-right">{t("survey.insights.share")}</th></tr>
          </thead>
          <tbody>{result.rows.map((row, i) => (
            <tr className="border-t border-border" key={i}>
              <td className="py-3 pr-2">{row.group}</td><td>{optionName(row.label, metric.title)}</td>
              <td className="text-right">{row.count}</td><td className="text-right font-medium">{percent.format(row.value / 100)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

// Keep comparisons conservative. Changes to earlier routing questions can also
// change the eligible population even if the selected item was left alone.
function prefixSignature(batch: AnalysisBatch, questionId: string) {
  const index = batch.questions.findIndex(q => q.id === questionId);
  return JSON.stringify(batch.questions.slice(0, index + 1).map(q =>
    [q.id, q.title, q.type, q.required, q.options, q.config ?? {}]));
}

function BatchTable({ current, previous, question }: {
  current: AnalysisBatch;
  previous: AnalysisBatch;
  question: SurveyWorkflowQuestion;
}) {
  const { t, locale } = useI18n();
  const matched = prefixSignature(previous, question.id) === prefixSignature(current, question.id);
  const series = React.useMemo(() => matched ? [
    percentages(previous, question), percentages(current, question),
  ] as const : null, [matched, previous, current, question]);
  if (!series) return <p className="text-13">{t("survey.insights.changed")}</p>;
  // Only single-choice questions are eligible, so each answer contributes once.
  if (series.some(block => block.rows.reduce((count, row) => count + row.count, 0) < SURVEY_REPORT_SHARE_MIN_SAMPLE)) {
    return <p className="text-13">{t("survey.insights.threshold", { count: SURVEY_REPORT_SHARE_MIN_SAMPLE })}</p>;
  }
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const delta = new Intl.NumberFormat(locale, { signDisplay: "exceptZero", maximumFractionDigits: 1 });
  const [before, after] = series;
  return (
    <table className="w-full table-fixed break-words text-right text-13 tabular-nums" aria-label={t("survey.insights.comparison")}>
      <thead className="text-muted-foreground">
        <tr><th className="text-left">{t("survey.insights.option")}</th><th>{t("survey.insights.previous")}</th>
          <th>{t("survey.insights.current")}</th><th>{t("survey.insights.change")}</th></tr>
      </thead>
      <tbody>{after.rows.map((row, i) => {
        const prior = before.rows[i]!;
        return <tr className="border-t border-border" key={i}>
          <td className="py-3 text-left">{optionName(row.label, question.title)}</td>
          <td>{percent.format(prior.value / 100)}</td><td>{percent.format(row.value / 100)}</td>
          <td className="font-medium">{delta.format(row.value - prior.value)}</td>
        </tr>;
      })}</tbody>
    </table>
  );
}

export function PreviousBatchComparison({ current, previous, question }: {
  current: AnalysisBatch;
  previous: AnalysisBatch;
  question: SurveyWorkflowQuestion;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  if (!singleChoice(question) || question.config?.other) return null;
  return (
    <div className="space-y-3">
      <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t("survey.insights.hide") : t("survey.insights.compare")}
      </Button>
      {open && <BatchTable current={current} previous={previous} question={question} />}
    </div>
  );
}
