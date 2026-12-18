"use client";
import { useI18n } from "@/lib/i18n/provider";

import { ChartColumn, FileInput, Inbox, ListChecks, Send } from "lucide-react";

export type SurveyWorkflowStep = readonly [string, string];

type WorkflowTimelineProps = {
  steps: readonly SurveyWorkflowStep[];
  activeStep: string;
  onSelect: (step: string) => void;
};

/** Shared workflow navigation used by design, publishing, and response views. */
export function WorkflowTimeline({ steps, activeStep, onSelect }: WorkflowTimelineProps) {
  const { t, locale } = useI18n();
  const compact: Record<string, string> =
    locale === "en"
      ? { import: "Import", design: "Design", publish: "Publish", responses: "Answers", report: "Reports" }
      : { import: "导入", design: "设计", publish: "发布", responses: "答卷", report: "分析" };
  return (
    <nav
      aria-label={t("survey.workspace.workflow")}
      className="order-last w-full min-w-0 overflow-x-auto xl:order-none xl:-my-2 xl:flex xl:w-auto xl:self-stretch"
    >
      <div className="mx-auto flex min-w-max items-stretch justify-center sm:max-w-3xl">
        {steps.map(([id, label], index) => {
          const active = activeStep === id;
          const Icon =
            id === "design"
              ? ListChecks
              : id === "publish"
                ? Send
                : id === "responses"
                  ? Inbox
                  : id === "report"
                    ? ChartColumn
                    : FileInput;
          return (
            <button
              key={id}
              type="button"
              aria-label={`${index + 1}. ${label}`}
              aria-current={active ? "step" : undefined}
              onClick={() => onSelect(id)}
              className={`flex min-h-11 flex-1 whitespace-nowrap items-center justify-center gap-1 sm:gap-1.5 border-b-2 px-1.5 py-2 sm:px-2 text-12 sm:text-13 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-w-fit lg:min-w-max ${active ? "border-accent-foreground font-semibold text-accent-foreground" : "border-transparent text-muted-foreground hover:bg-muted"}`}
            >
              <Icon aria-hidden className="hidden size-4 shrink-0 lg:block" />
              <span className="sm:hidden">{compact[id] ?? label}</span>
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
