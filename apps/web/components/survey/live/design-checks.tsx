"use client";

import { CircleCheck, CircleAlert, Clock3 } from "lucide-react";
import type { SurveyDraftInput } from "@repo/contracts/survey-runtime";
import type { SurveyPublishBlocker } from "@repo/contracts/survey";
import type { PublishReadinessAssessment } from "@/lib/survey/publish-readiness";
import { displaySurveyDiagnostic } from "@/lib/survey/display-diagnostic";
import type { MessageKey } from "@/lib/i18n/messages";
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

export function DesignChecks({ draft, readiness, onRepair }: {
  draft: SurveyDraftInput;
  readiness: PublishReadinessAssessment;
  onRepair: (step: "template" | "design", questionId?: string) => void;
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
  return (
    <section aria-label={t("survey.workspace.checks")} className="shrink-0 border-b border-border bg-card px-4 py-2 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={`inline-flex items-center gap-1.5 text-13 font-medium ${count ? "text-warning" : "text-success"}`}>
          {count ? <CircleAlert aria-hidden className="size-4" /> : <CircleCheck aria-hidden className="size-4" />}
          {count ? t("survey.workspace.issuesCount", { count }) : t("survey.workspace.checksPassed")}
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
