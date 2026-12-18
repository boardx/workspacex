"use client";

import * as React from "react";
import { isSurveyPageElement, surveyReportAnswer, type SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { useI18n } from "@/lib/i18n/provider";
import { assessResponse } from "@/lib/survey/response-assessment";
import type { responseAnswers } from "@/lib/survey/response-review";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ResponseQuestionReview({ questions, view, children }: {
  questions: SurveyWorkflowQuestion[];
  view: ReturnType<typeof responseAnswers>;
  children: (question: SurveyWorkflowQuestion) => React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = React.useState("");
  const [onlyIssues, setOnlyIssues] = React.useState(false);
  const assessment = React.useMemo(() => assessResponse(questions, view.sample), [questions, view]);
  const items = React.useMemo(() => questions.filter(q => !isSurveyPageElement(q)).map((q, i) => {
    const { state } = surveyReportAnswer(q, view.sample);
    const flag = state === "missing" && q.required ? "survey.results.missingRequired"
      : state === "invalid" ? view.sample.duplicates.has(q.id) ? "survey.results.duplicate" : "survey.results.invalidAnswer"
      : undefined;
    return { q, number: i + 1, flag } as const;
  }), [questions, view]);
  const term = query.trim().toLocaleLowerCase();
  const shown = items.filter(item => (!onlyIssues || item.flag) && item.q.title.toLocaleLowerCase().includes(term));
  const rate = assessment.completion == null ? "—" :
    new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(assessment.completion);
  return (
    <>
      <div className="mt-4 space-y-2 border-t border-border pt-4">
        <p className="text-13 font-medium tabular-nums">{t("survey.results.score", { answered: assessment.answered, eligible: assessment.eligible, rate })}</p>
        <p className="text-12 text-muted-foreground">{t("survey.results.auditHint")}</p>
        <div className="flex flex-wrap gap-2">
          <Input type="search" className="min-w-0 flex-auto sm:w-40" value={query}
            onChange={e => setQuery(e.target.value)} aria-label={t("survey.results.findTitle")} placeholder={t("survey.results.findTitle")} />
          {(onlyIssues || assessment.missingRequired + assessment.invalid > 0) && (
            <Button variant="outline" size="sm" aria-pressed={onlyIssues} onClick={() => setOnlyIssues(!onlyIssues)}>
              {t(onlyIssues ? "survey.results.showAll" : "survey.results.auditOnly")}
            </Button>
          )}
        </div>
      </div>
      {shown.length ? (
        <ol className="mt-4 space-y-4">
          {shown.map(({ q, number, flag }) => (
            <li key={q.id} value={number}>
              <p className="text-12 font-medium">{number}. {q.title}</p>
              {flag && <p className="mt-1 text-12 font-medium text-warning">{t(flag)}</p>}
              {children(q)}
            </li>
          ))}
        </ol>
      ) : <p role="status" className="mt-3 text-13 text-muted-foreground">{t("survey.results.noTitles")}</p>}
    </>
  );
}
