"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";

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
    <nav aria-label={t("survey.workspace.workflow")} className="border-b border-border bg-card">
      <div className="mx-auto flex max-w-4xl items-center px-2 py-2 sm:px-5">
        {steps.map(([id, label], index) => {
          const active = activeStep === id;
          const last = index === steps.length - 1;
          return (
            <React.Fragment key={id}>
              <button
                type="button"
                aria-label={`${index + 1}. ${label}`}
                aria-current={active ? "step" : undefined}
                onClick={() => onSelect(id)}
                className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 sm:gap-2 rounded-control border-b-2 px-1 py-2 sm:px-3 text-13 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-w-28 ${active ? "border-primary bg-muted font-semibold text-primary" : "border-transparent text-muted-foreground hover:bg-muted"}`}
              >
                <span className="text-12 tabular-nums">
                  {index + 1}
                </span>
                {label}
              </button>
              {!last && <span aria-hidden="true" className="mx-1 hidden h-px min-w-5 flex-1 bg-border sm:block" />}
            </React.Fragment>
          );
        })}
      </div>
    </nav>
  );
}
