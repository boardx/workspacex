import { ResearchPlanScope } from "./research-brief-scope";
import type { GuidedResearchSession } from "@/lib/research-guest-runtime";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { ResearchLeaveGuard } from "./guided-research-six-step-shell";
import { ArrowRight, ArrowUpRight, ListChecks, Loader2 } from "lucide-react";
import { WorkflowActionButton, WorkflowActionBar } from "./research-workflow-actions";
import { DEFAULT_RESEARCH_NAME } from "@/lib/guided-research-heading";
import { Card, CardContent } from "@/components/ui/card";

export type ResearchPlanField = "plan" | "questions" | "criteria" | "materials" | "sources";

type PlanContext = {
  topic?: string;
  goal?: string;
  confirmed?: boolean;
  onViewBrief?: () => void;
};

function PlanSurface({ topic, goal, confirmed, onViewBrief, children }: PlanContext & { children?: React.ReactNode }) {
  const { t } = useI18n();
  const requestLeave = React.useContext(ResearchLeaveGuard);
  const pending = children === undefined;
  const subject = topic?.trim() && topic.trim() !== DEFAULT_RESEARCH_NAME ? topic : goal?.trim();
  const summary = subject && <span className={pending ? "line-clamp-2 min-w-0 break-words" : "min-w-0 break-words"}>{subject}</span>;
  const bubble = "ml-auto flex w-fit max-w-full items-center gap-2 rounded-3xl bg-muted px-5 py-3 text-left";
  return <section className="mx-auto w-full max-w-3xl space-y-4 px-3"
    data-testid={pending ? "research-step-loading" : "guided-research-plan-panel"}
    data-reference-layout="plan-workspace" aria-busy={pending || undefined}>
    {pending && onViewBrief ? <button type="button" onClick={() => requestLeave(onViewBrief)}
      aria-label={t("research.plan.viewBrief")} title={t("research.plan.viewBrief")}
      className={bubble + " transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"}>
      {summary || t("research.plan.viewBrief")}<ArrowUpRight className="size-4 shrink-0" aria-hidden />
    </button> : summary ? <p className={bubble}>{summary}</p> : pending &&
      <div aria-hidden className="ml-auto h-12 w-2/5 rounded-3xl bg-muted" />}
    <p className="text-base leading-7">{pending ? t("research.loading.outline.description") : t("research.plan.reviewHint")}</p>
    <Card className="research-plan-card rounded-3xl border-0 bg-muted shadow-none">
      <CardContent className="space-y-2 p-4 text-sm leading-relaxed sm:p-6">
        <div role={pending ? "status" : undefined} aria-atomic={pending || undefined} className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-3 text-lg font-medium">
            {pending ? <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden /> : <ListChecks className="size-5" aria-hidden />}
            {t(pending ? "research.loading.outline.title" : "research.stage.plan")}
          </h2>
          {pending && confirmed && <span className="text-sm text-muted-foreground">{t("research.plan.confirmed")}</span>}
        </div>
        {children ?? <div aria-hidden className="space-y-6 py-2 motion-safe:animate-pulse">
          {["w-2/5", "w-1/2", "w-1/3"].map((width, index) => <div key={width} className="space-y-3">
            <div className={width + " h-3 rounded-full bg-card-foreground/10"} />
            <div className={(index === 1 ? "w-3/4" : "w-11/12") + " h-2 rounded-full bg-card-foreground/5"} />
          </div>)}
        </div>}
      </CardContent>
    </Card>
  </section>;
}

export function ResearchPlanLoading(props: PlanContext) {
  return <PlanSurface {...props} />;
}

export function ResearchPlanRecovery({ topic, goal, onViewBrief, disabled, retry, onSubmit }: {
  topic: string;
  goal: string;
  onViewBrief: () => void;
  disabled: boolean;
  retry: boolean;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  const requestLeave = React.useContext(ResearchLeaveGuard);
  return <section data-testid="research-plan-recovery" className="mx-auto w-full max-w-3xl space-y-6 px-3">
    <h2 className="text-lg font-medium">{t("research.stage.plan")}</h2>
    <p>{t("research.live.planPreserved")}</p>
    <Card className="research-plan-card rounded-3xl border-0 bg-muted shadow-none">
      <CardContent className="space-y-4 p-5 sm:p-7">
        <p className="break-words font-medium">{topic}</p>
        <p className="line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">{goal}</p>
        <WorkflowActionBar placement="footer">
          <WorkflowActionButton className="min-h-11 w-full rounded-full sm:w-auto" variant="outline" onClick={() => requestLeave(onViewBrief)}>{t("research.previous")}</WorkflowActionButton>
          <WorkflowActionButton variant="primary" disabled={disabled} onClick={onSubmit}>
            {t(retry ? "research.live.retry" : "research.live.generatePlan")}
          </WorkflowActionButton>
        </WorkflowActionBar>
      </CardContent>
    </Card>
  </section>;
}

export function GuidedResearchPlanPanel({ topic, brief, plan, onConfirm, disabled, onBack, loading = false }: {
  topic?: string;
  brief?: GuidedResearchSession["brief"];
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
  return <PlanSurface topic={topic}>
    {brief && <ResearchPlanScope brief={brief} />}
    {plan}
    <p className="text-xs text-muted-foreground">{t("research.plan.execution")}</p>
    <WorkflowActionBar placement="footer" data-testid="research-plan-actions">
      {onBack && <WorkflowActionButton className="min-h-11 w-full rounded-full sm:w-auto" variant="outline" onClick={() => requestLeave(onBack)}>{t("research.previous")}</WorkflowActionButton>}
      <WorkflowActionButton variant="primary" className="min-h-11 w-full rounded-full research-start transition-colors sm:w-auto"
        aria-description={t("research.plan.execution")} loading={loading} disabled={disabled}
        icon={<ArrowRight className="size-4" aria-hidden />} onClick={onConfirm}>{t("research.plan.start")}</WorkflowActionButton>
    </WorkflowActionBar>
  </PlanSurface>;
}
