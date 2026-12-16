import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { ResearchLeaveGuard } from "./guided-research-six-step-shell";
import { ArrowRight, ListChecks } from "lucide-react";
import { WorkflowActionButton, WorkflowActionBar } from "./research-workflow-actions";
import { Card, CardContent } from "@/components/ui/card";

export type ResearchPlanField = "plan" | "questions" | "criteria" | "materials" | "sources";

export function GuidedResearchPlanPanel({ topic, plan, onConfirm, disabled, onBack, loading = false }: {
  topic?: string;
  plan: React.ReactNode;
  onConfirm: () => void;
  disabled: boolean;
  loading?: boolean;
  onBack?: () => void;
  questions?: React.ReactNode;
  sourceScope?: React.ReactNode;
  successCriteria?: React.ReactNode;
  materials?: React.ReactNode;
  editDisabled?: boolean;
  onEdit?: (field: ResearchPlanField) => void;
}) {
  const { t } = useI18n();
  const requestLeave = React.useContext(ResearchLeaveGuard);
  return <section className="mx-auto max-w-3xl space-y-6 px-3" data-testid="guided-research-plan-panel" data-reference-layout="plan-workspace">
    {topic && <p className="ml-auto w-fit max-w-full break-words rounded-3xl bg-muted px-5 py-3">{topic}</p>}
    <p className="text-base leading-7">{t("research.plan.reviewHint")}</p>
    <Card className="research-plan-card rounded-3xl border-0 bg-muted shadow-none"><CardContent className="space-y-5 p-5 text-sm leading-relaxed sm:p-7"><h2 className="flex items-center gap-3 text-lg font-medium"><ListChecks className="size-5" aria-hidden />{t("research.stage.plan")}</h2>{plan}
    <WorkflowActionBar placement="footer" data-testid="research-plan-actions">{onBack && <WorkflowActionButton variant="outline" onClick={() => requestLeave(onBack)}>{t("research.previous")}</WorkflowActionButton>}<WorkflowActionButton variant="primary" className="rounded-full research-start transition-colors" aria-description={t("research.plan.start")} aria-label={t("research.live.generate")} loading={loading} disabled={disabled} icon={<ArrowRight className="size-4" aria-hidden />} onClick={onConfirm}>{t("research.plan.start")}</WorkflowActionButton></WorkflowActionBar></CardContent></Card>
  </section>;
}
