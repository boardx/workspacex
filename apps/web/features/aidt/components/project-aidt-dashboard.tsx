"use client";
import Link from "next/link";
import styles from "./aidt-workshop.module.css";
import { Check } from "lucide-react";
import { WORKSHOP_TILES, WorkshopOverview, WorkshopReviewLink, WorkshopStepTile } from "./aidt-workshop-overview";
import { Button } from "@/components/ui/button";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
import { aidtSharedDraftSignature } from "@/features/aidt/lib/use-aidt-shared-stages";
import { aidtUiStageSummary, type AidtUiDrafts } from "@/features/aidt/lib/aidt-ui-drafts";
import { AIDT_STEPS } from "@/features/aidt/lib/project-aidt";
import { useI18n } from "@/lib/i18n/provider";
import { savedGroupReport } from "../lib/aidt-report-task";


type DashboardProps = {
  projectName?: string;
  href: (step: number) => string;
  drafts?: AidtUiDrafts;
  completed?: ReadonlySet<number> | null;
  unlocked?: ReadonlySet<number>;
  reviewHref?: string;
  reportHref?: string;
  reportUnlocked?: boolean;
  reportConfirmed?: boolean;
  shared?: {
    phase: "loading" | "ready" | "error";
    stages: Readonly<Record<number, AidtSharedStage>>;
    error?: string;
    reload?: () => void;
  };
};

export function AidtDashboard({ projectName, href, drafts, shared, completed = null, unlocked, reviewHref, reportHref, reportUnlocked, reportConfirmed: confirmedReport }: DashboardProps) {
  const { t } = useI18n();
  const progressReady = shared?.phase === "ready" && completed !== null;
  function hasChanges(stageId: number) {
    const saved = shared?.stages[stageId], local = drafts?.[stageId];
    return Boolean(saved && local && aidtSharedDraftSignature(local) !== aidtSharedDraftSignature(saved.content.draft));
  }
  function stageState(stageId: number) {
    if (shared && shared.phase !== "ready") return null;
    const saved = shared?.stages[stageId], local = drafts?.[stageId];
    if (saved) {
      if (progressReady && completed.has(stageId)) {
        return hasChanges(stageId)
          ? t("aidtHost.dashboard.confirmedWithEdits", { rev: saved.revision })
          : t("aidtHost.dashboard.completedRev", { rev: saved.revision });
      }
      if (progressReady) {
        return hasChanges(stageId)
          ? t("aidtHost.dashboard.savedDraftWithEdits", { rev: saved.revision })
          : t("aidtHost.dashboard.savedDraftRev", { rev: saved.revision });
      }
      return hasChanges(stageId)
        ? t("aidtHost.dashboard.savedWithEdits", { rev: saved.revision })
        : t("aidtHost.dashboard.savedRev", { rev: saved.revision });
    }
    return local && aidtUiStageSummary(stageId, local) ? t("aidtHost.dashboard.unsavedChanges") : null;
  }
  const firstStart = progressReady && Object.keys(shared.stages).length === 0 && !AIDT_STEPS.some((step) => drafts?.[step.id] && aidtUiStageSummary(step.id, drafts[step.id]!));
  const editedStage = AIDT_STEPS.find(({ id }) => {
    if (unlocked && !unlocked.has(id)) return false;
    const draft = drafts?.[id], saved = shared?.stages[id];
    return draft && (saved
      ? aidtSharedDraftSignature(draft) !== aidtSharedDraftSignature(saved.content.draft)
      : Boolean(aidtUiStageSummary(id, draft)));
  });
  const nextTask = progressReady
    ? editedStage ?? AIDT_STEPS.find(({ id }) => !completed.has(id))
    : null;
  const allComplete = progressReady && !editedStage && AIDT_STEPS.every(({ id }) => completed.has(id));
  const report = savedGroupReport(shared?.stages[6]);
  const reportConfirmed = confirmedReport ?? Boolean(report?.confirmedAtRevision);
  return <WorkshopOverview projectName={projectName} progress={progressReady ? completed.size : undefined} completed={completed} current={nextTask?.id ?? (allComplete ? 7 : undefined)} reportConfirmed={reportConfirmed && (reportUnlocked ?? allComplete)}
    stepHref={id => {
      if (!progressReady) return undefined;
      if (id === 7) return (reportUnlocked ?? allComplete) ? reportHref : undefined;
      return (!unlocked || unlocked.has(id)) ? href(id) : undefined;
    }}
    action={<div className="flex flex-wrap gap-2">
      <Link className={styles.continue} href="/aidt">{t("aidtHost.dashboard.switchGroup")}</Link>
      {nextTask && (!unlocked || unlocked.has(nextTask.id)) && <Link className={styles.continue} href={href(nextTask.id)}>{firstStart ? t("aidtHost.dashboard.startStep", { num: String(nextTask.id).padStart(2, "0") }) : t("aidtHost.dashboard.continueStep", { num: String(nextTask.id).padStart(2, "0") })}</Link>}
      {allComplete && reportHref && (reportUnlocked ?? true) && <Link className={styles.continue} href={reportHref}>{t("aidtHost.dashboard.enterReport")}</Link>}
      {(reviewHref || allComplete) && <WorkshopReviewLink href={reviewHref ?? href(6)} />}
    </div>}
    feedback={<>
    {shared?.phase === "loading" && <p role="status" className="text-13 text-muted-foreground" data-testid="aidt-dashboard-loading">{t("aidtHost.dashboard.loadingOutcomes")}</p>}
    {shared?.phase === "ready" && !progressReady && <p role="status" className="text-13 text-muted-foreground" data-testid="aidt-dashboard-confirmation-loading">{t("aidtHost.dashboard.checkingCompletion")}</p>}
    {shared?.phase === "error" && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-card p-4 text-13" data-testid="aidt-dashboard-error"><p>{shared.error || t("aidtHost.dashboard.loadOutcomesFailed")}</p>{shared.reload && <Button variant="outline" size="sm" onClick={shared.reload}>{t("aidtHost.dashboard.reloadOutcomes")}</Button>}</div>}
    </>}>
    {WORKSHOP_TILES.map(step => {
      if (step.id === 7) {
        if (!reportHref) return null;
        const locked = !(reportUnlocked ?? allComplete);
        const state = !progressReady ? null : locked ? (report ? t("aidtHost.dashboard.reportPendingUnlock") : t("aidtHost.dashboard.unlockAfterSix")) : reportConfirmed ? t("aidtHost.dashboard.confirmedCheck") : report ? t("aidtHost.dashboard.pendingConfirm") : t("aidtHost.dashboard.readyToGenerateReport");
        return <WorkshopStepTile key={step.id} step={step} locked={locked} label={t("aidtHost.dashboard.openProjectReport")} href={reportHref} status={state} />;
      }
      const locked = unlocked !== undefined && !unlocked.has(step.id);
      const done = progressReady && Boolean(shared.stages[step.id]) && completed.has(step.id) && !hasChanges(step.id);
      const prevNum = String(step.id - 1).padStart(2, "0");
      const status = locked && (progressReady || !shared)
        ? (shared?.stages[step.id]?.revision ? t("aidtHost.dashboard.savedPendingUnlock", { prev: prevNum }) : t("aidtHost.dashboard.unlockAfterPrev", { prev: prevNum }))
        : stageState(step.id) ?? (progressReady ? (firstStart && step.id === 1 ? t("aidtHost.dashboard.readyToStart") : t("aidtHost.dashboard.pendingConfirm")) : null);
      const next = nextTask?.id === step.id;
      return <WorkshopStepTile key={step.id} step={step} locked={locked} href={href(step.id)}
        label={next ? (firstStart ? t("aidtHost.dashboard.startFromStep1") : t("aidtHost.dashboard.continueStepAria", { num: step.id })) : undefined}
        actionId={next ? (firstStart ? "aidt-first-start" : "aidt-continue-task") : undefined}
        status={status && <span data-testid={`aidt-stage-save-${step.id}`} data-completed={done} className={done ? "inline-flex items-center gap-1 text-success" : undefined}>
          {done && <Check aria-hidden size={14} />}{status}
        </span>} />;
    })}
  </WorkshopOverview>;
}
