"use client";
import { useI18n } from "@/lib/i18n/provider";

import { ChartColumn, FileInput, ListChecks, Send } from "lucide-react";

export type SurveyWorkflowStep = readonly [string, string];

type WorkflowTimelineProps = {
  steps: readonly SurveyWorkflowStep[];
  activeStep: string;
  onSelect: (step: string) => void;
};

/** Shared workflow navigation used by design, publishing, and response views. */
export function WorkflowTimeline({ steps, activeStep, onSelect }: WorkflowTimelineProps) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("survey.workspace.workflow")} className="order-last w-full min-w-0 xl:order-none xl:-my-2 xl:flex xl:w-auto xl:self-stretch">
      <div className="mx-auto flex max-w-2xl items-stretch">
        {steps.map(([id, label], index) => {
          const active = activeStep === id;
          const Icon = id === "design" ? ListChecks : id === "publish" ? Send : id === "responses" ? ChartColumn : FileInput;
          return (
            <button key={id}
                type="button"
                aria-label={`${index + 1}. ${label}`}
                aria-current={active ? "step" : undefined}
                onClick={() => onSelect(id)}
                className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 sm:gap-2 border-b-2 px-1 py-2 sm:px-3 text-12 sm:text-13 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-w-28 ${active ? "border-accent-foreground font-semibold text-accent-foreground" : "border-transparent text-muted-foreground hover:bg-muted"}`}
              >
                <Icon aria-hidden className="hidden size-4 shrink-0 sm:block" />
                {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
