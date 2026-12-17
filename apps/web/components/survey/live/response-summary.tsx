"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  compileSurveyReport, isSurveyPageElement, SurveyReportBlockSchema, surveyQuestionStatistics,
  type SurveyResponse, type SurveyReportBlock, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { surveyReportStatisticKeys } from "@/lib/i18n/namespaces/survey-results";
import { surveyQuestionTypeLabel } from "@/lib/survey/question-display";

function summarize(
  question: SurveyWorkflowQuestion,
  questions: SurveyWorkflowQuestion[],
  responses: SurveyResponse[],
) {
  // Compile just the selected question, using the official report's eligibility,
  // skip logic and per-question denominators, including per-row matrix samples.
  const supported = surveyQuestionStatistics(question);
  const stats: SurveyReportBlock["statistic"][] = [];
  if (question.type === "open" || question.type === "short") stats.push("responses");
  else if (question.type === "ranking") stats.push("first_choice");
  else {
    if (supported.includes("nps")) stats.push("nps");
    else if (supported.includes("mean")) stats.push("mean");
    else stats.push("count");
    if (supported.includes("percentage") && !["number", "slider"].includes(question.type)) stats.push("percentage");
  }
  const blocks = stats.map(statistic => SurveyReportBlockSchema.parse({
    id: statistic, title: question.title || question.id, type: "table", statistic, questionIds: [question.id],
  }));
  const report = compileSurveyReport({
    id: "summary", title: question.title || question.id,
    sections: [{ id: "answers", title: question.title || question.id, interpretation: false, blocks }],
  }, questions, responses);
  return report.sections[0]!.blocks;
}

export function ResponseSummary({ questions, responses, valid }: {
  questions: SurveyWorkflowQuestion[];
  responses: SurveyResponse[];
  valid: number;
}) {
  const { t, locale } = useI18n();
  const [selected, setSelected] = React.useState("");
  const items = questions.filter(q => !isSurveyPageElement(q));
  const index = Math.max(0, items.findIndex(q => q.id === selected));
  const question = items[index];
  const blocks = React.useMemo(() => {
    if (!question || !valid) return [];
    return summarize(question, questions, responses);
  }, [question, questions, responses, valid]);
  const base = blocks[0];
  const texts = base?.answerTexts ?? [];
  const count = base?.rows[0]?.count ?? texts.length;
  const fraction = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const matrix = question?.type.startsWith("matrix_");
  const multi = question && ["multi", "image_multi", "matrix_multi"].includes(question.type);
  const shortLabel = (label: string) => {
    const prefix = question?.title + " · ";
    return label.startsWith(prefix) ? label.slice(prefix.length) : label;
  };
  return (
    <section aria-label={t("survey.results.byQuestion")} className="min-w-0 space-y-5 rounded-card border border-border bg-card p-4 sm:p-6 xl:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-16 font-semibold tabular-nums">{t("survey.results.validResponses", { count: valid })}</h2>
        {question && (
          <div className="flex w-full min-w-0 items-center gap-2 sm:max-w-lg">
            <Button variant="outline" size="icon" className="shrink-0" aria-label={t("survey.results.questionPrevious")}
              disabled={index === 0} onClick={() => setSelected(items[index - 1]!.id)}><ChevronLeft aria-hidden size={16} /></Button>
            <select className="h-9 min-w-0 flex-1 truncate rounded-control border border-border bg-background px-3 text-13"
              aria-label={t("survey.results.chooseQuestion")} value={question.id} onChange={e => setSelected(e.target.value)}>
              {items.map((q, i) => <option key={q.id} value={q.id}>{i + 1}. {q.title}</option>)}
            </select>
            <Button variant="outline" size="icon" className="shrink-0" aria-label={t("survey.results.questionNext")}
              disabled={index === items.length - 1} onClick={() => setSelected(items[index + 1]!.id)}><ChevronRight aria-hidden size={16} /></Button>
          </div>
        )}
      </div>
      <p className="text-12 text-muted-foreground">{t("survey.results.summaryScope")}</p>
      {question && <div className="border-t border-border pt-5">
        <p className="text-12 text-muted-foreground">
          {surveyQuestionTypeLabel(question.type, t)}
          {!matrix && count > 0 && <> · {t("survey.results.questionSample", { count })}</>}
        </p>
        <h3 className="mt-2 break-words text-18 font-semibold">{index + 1}. {question.title}</h3>
      </div>}
      {!count ? <p className="rounded-control bg-muted p-6 text-center text-13 text-muted-foreground">{t("survey.results.emptyQuestion")}</p> : (
        <>
          {blocks.map(block => {
            const distribution = block.statistic === "percentage" || block.statistic === "first_choice";
            if (!block.rows.length || (block.statistic === "count" && !matrix)) return null;
            return (
              <div key={block.id} className="space-y-3">
                <h4 className="text-13 font-medium">{t(surveyReportStatisticKeys[block.statistic])}</h4>
                {block.rows.map((row, i) => distribution ? (
                  <div key={i} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-13">
                      <span className="min-w-0 break-words">{shortLabel(row.label)}</span>
                      <span className="shrink-0 tabular-nums">
                        {block.statistic === "percentage" && <span className="mr-3 text-muted-foreground">{row.count}</span>}
                        <strong>{percent.format(row.value / 100)}</strong>
                      </span>
                    </div>
                    <div aria-hidden className="h-2 overflow-hidden rounded-control bg-muted">
                      <div className="h-full rounded-control bg-primary" style={{ width: `${row.value}%` }} />
                    </div>
                  </div>
                ) : (
                  <div key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-muted px-4 py-3 text-13">
                    {(matrix || block.rows.length > 1) && <span className="break-words">{shortLabel(row.label)}</span>}
                    <strong className="text-20 tabular-nums">{fraction.format(row.value)}</strong>
                    {matrix && block.statistic !== "count" && <span className="text-muted-foreground">{t("survey.results.questionSample", { count: row.count })}</span>}
                  </div>
                ))}
              </div>
            );
          })}
          {multi && <p className="text-12 text-muted-foreground">{t("survey.results.multiBasis")}</p>}
          {texts.length > 0 && <div className="space-y-2">
            <h4 className="text-13 font-medium">{t("survey.results.responsePreview")}</h4>
            {texts.slice(-5).reverse().map((text, i) => (
              <p key={i} className="line-clamp-3 break-words rounded-control bg-muted p-3 text-13">{text.value}</p>
            ))}
          </div>}
          {!matrix && blocks.length === 1 && base?.statistic === "count" &&
            <p className="text-13 text-muted-foreground">{t("survey.results.viewRawAnswers")}</p>}
        </>
      )}
    </section>
  );
}
