"use client";

import { CircleCheck, CircleAlert, Clock3 } from "lucide-react";
import type { SurveyDraftInput } from "@repo/contracts/survey-runtime";
import type { SurveyPublishBlocker } from "@repo/contracts/survey";
import { createSurveyQuestion, type SurveyQuestionType, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import type { PublishReadinessAssessment } from "@/lib/survey/publish-readiness";
import { displaySurveyDiagnostic } from "@/lib/survey/display-diagnostic";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";

const BLOCKER_MESSAGES: Record<SurveyPublishBlocker["code"], MessageKey> = {
  QUESTIONS_EMPTY: "survey.workspace.blockerEmpty",
  QUESTION_OPTIONS_EMPTY: "survey.workspace.blockerOptions",
  MAPPING_INCOMPLETE: "survey.workspace.blockerMapping",
  LEADING_QUESTION: "survey.workspace.blockerLeading",
  QUESTION_CONFIG_INVALID: "survey.workspace.blockerConfig",
  LOGIC_INVALID: "survey.workspace.blockerLogic",
};

// Saved question text stays in the language used when adding the question.
const defaultChoices = new Map<SurveyQuestionType, { title: string; options: string[] }[]>();
for (const type of ["single", "multi", "dropdown"] as const) {
  const { title, options } = createSurveyQuestion(type, "default", 1);
  defaultChoices.set(type, [
    { title, options },
    {
      title: translate("en", `survey.design.type.${type}.label`),
      options: options.map((_, index) => translate("en", "survey.design.defaultOption", { index: index + 1 })),
    },
  ]);
}

function usesDefaultChoiceText(question: SurveyWorkflowQuestion) {
  if (question.provenance?.source !== "manual" || question.config?.preset) return false;
  return defaultChoices.get(question.type)?.some(({ title, options }) =>
    question.title === title && question.options.length === options.length &&
    options.every((value, i) => value === question.options[i]));
}

export function DesignMetrics({ readiness }: { readiness: PublishReadinessAssessment }) {
  const { t } = useI18n();
  return (
    <div data-testid="survey-design-readiness" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-12 tabular-nums text-muted-foreground">
      <span>{t("survey.workspace.questionCount", { count: readiness.questionCount })}</span>
      <span>{t("survey.workspace.requiredCount", { count: readiness.requiredCount })}</span>
      {readiness.estimatedSeconds !== null && (
        <span className="inline-flex items-center gap-1">
          <Clock3 aria-hidden className="size-3.5" />
          {t("survey.workspace.estimatedTime")} {t("survey.workspace.minutes", { count: Math.ceil(readiness.estimatedSeconds / 60) })}
        </span>
      )}
    </div>
  );
}

export function DesignChecks({ draft, readiness, onRepair, locked = false }: {
  draft: SurveyDraftInput;
  readiness: PublishReadinessAssessment;
  onRepair: (step: "template" | "design", questionId?: string) => void;
  locked?: boolean;
}) {
  const { t, locale } = useI18n();
  const displayRecommendation = (code: SurveyPublishBlocker["code"]) => t(({
    QUESTIONS_EMPTY: "survey.workspace.recommendEmpty",
    QUESTION_CONFIG_INVALID: "survey.workspace.recommendConfig",
    QUESTION_OPTIONS_EMPTY: "survey.workspace.recommendOptions",
    MAPPING_INCOMPLETE: "survey.workspace.recommendMapping",
    LEADING_QUESTION: "survey.workspace.recommendLeading",
    LOGIC_INVALID: "survey.workspace.recommendLogic",
  } as const)[code]);
  const count = readiness.recommendations.length;
  const untouched = !locked && !count ? draft.questions.find(usesDefaultChoiceText) : undefined;
  return (
    <section aria-label={t("survey.workspace.checks")} className="shrink-0 border-b border-border bg-card px-4 py-2 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={`inline-flex min-w-0 items-center gap-1.5 text-13 font-medium ${count || untouched ? "text-warning" : "text-success"}`}>
          {count || untouched ? <CircleAlert aria-hidden className="size-4 shrink-0" /> : <CircleCheck aria-hidden className="size-4" />}
          {untouched ? (
            <Button type="button" size="xs" variant="ghost" className="h-auto whitespace-normal px-0 text-left text-13 text-warning"
              onClick={() => onRepair("design", untouched.id)}>
              {t("survey.workspace.defaultChoice", { index: untouched.order })}
              <span className="shrink-0 underline underline-offset-2">{t("survey.workspace.editChoice")}</span>
            </Button>
          ) : count ? t("survey.workspace.issuesCount", { count }) : t("survey.workspace.checksPassed")}
        </h2>
        <DesignMetrics readiness={readiness} />
      </div>
      {count > 0 && (
        <ul className="survey-scrollbar mt-2 max-h-32 divide-y divide-border overflow-y-auto rounded-md border border-warning/30 bg-warning/5 px-3">
          {readiness.recommendations.map((blocker, index) => (
            <li key={`${blocker.code}:${blocker.side}:${blocker.subjectId}:${index}`} className="flex items-center gap-3 py-1.5 text-12">
              <div className="min-w-0 flex-1 break-words">
                <strong>{t(BLOCKER_MESSAGES[blocker.code])}</strong>
                <span className="ml-2 text-muted-foreground">{draft.questions.find(q => q.id === blocker.subjectId)?.title ?? draft.template.sections.find(section => section.id === blocker.subjectId)?.title ?? t("survey.workspace.survey")}</span>
                {(blocker.code === "QUESTION_CONFIG_INVALID" || blocker.code === "LOGIC_INVALID") && blocker.missingFields.length > 0 && (
                  <p className="mt-1 text-muted-foreground">{blocker.missingFields.map(message => displaySurveyDiagnostic(message, t)).join(locale === "en" ? "; " : "；")}</p>
                )}
              </div>
              <Button type="button" size="sm" variant="outline"
                aria-label={t("survey.workspace.repairLabel", { action: displayRecommendation(blocker.code) })}
                onClick={() => onRepair(
                  blocker.code === "MAPPING_INCOMPLETE" || blocker.side === "section" ? "template" : "design",
                  blocker.side === "question" ? blocker.subjectId : undefined,
                )}
              >{t("survey.workspace.repair")}</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
