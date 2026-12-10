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
  const progressReady = shared?.phase === "ready" && completed !== null;
  function hasChanges(stageId: number) {
    const saved = shared?.stages[stageId], local = drafts?.[stageId];
    return Boolean(saved && local && aidtSharedDraftSignature(local) !== aidtSharedDraftSignature(saved.content.draft));
  }
  function stageState(stageId: number) {
    if (shared && shared.phase !== "ready") return null;
    const saved = shared?.stages[stageId], local = drafts?.[stageId];
    if (saved) {
      if (progressReady && completed.has(stageId)) return hasChanges(stageId) ? `已确认 V${saved.revision} · 有修改待确认` : `已完成 · V${saved.revision}`;
      return `已保存${progressReady ? "草稿" : ""} · V${saved.revision}${hasChanges(stageId) ? " · 有修改" : ""}`;
    }
    return local && aidtUiStageSummary(stageId, local) ? "本页有未保存内容" : null;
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
      <Link className={styles.continue} href="/aidt">切换小组 / 项目</Link>
      {nextTask && (!unlocked || unlocked.has(nextTask.id)) && <Link className={styles.continue} href={href(nextTask.id)}>{firstStart ? "开始" : "继续"}第 {String(nextTask.id).padStart(2, "0")} 步 →</Link>}
      {allComplete && reportHref && (reportUnlocked ?? true) && <Link className={styles.continue} href={reportHref}>进入项目报告 →</Link>}
      {(reviewHref || allComplete) && <WorkshopReviewLink href={reviewHref ?? href(6)} />}
    </div>}
    feedback={<>
    {shared?.phase === "loading" && <p role="status" className="text-13 text-muted-foreground" data-testid="aidt-dashboard-loading">正在读取小组成果…</p>}
    {shared?.phase === "ready" && !progressReady && <p role="status" className="text-13 text-muted-foreground" data-testid="aidt-dashboard-confirmation-loading">正在核对完成状态…</p>}
    {shared?.phase === "error" && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-card p-4 text-13" data-testid="aidt-dashboard-error"><p>{shared.error || "小组成果读取失败，不能确定保存状态。"}</p>{shared.reload && <Button variant="outline" size="sm" onClick={shared.reload}>重新读取成果</Button>}</div>}
    </>}>
    {WORKSHOP_TILES.map(step => {
      if (step.id === 7) {
        if (!reportHref) return null;
        const locked = !(reportUnlocked ?? allComplete);
        const state = !progressReady ? null : locked ? `${report ? "已保存的报告待复核 · " : ""}待前六步全部确认后解锁` : reportConfirmed ? "✓ 已确认" : report ? "待确认" : "可生成报告";
        return <WorkshopStepTile key={step.id} step={step} locked={locked} label="打开项目报告" href={reportHref} status={state} />;
      }
      const locked = unlocked !== undefined && !unlocked.has(step.id);
      const done = progressReady && Boolean(shared.stages[step.id]) && completed.has(step.id) && !hasChanges(step.id);
      const status = locked && (progressReady || !shared)
        ? `${shared?.stages[step.id]?.revision ? "已保存内容待复核 · " : ""}待第 ${String(step.id - 1).padStart(2, "0")} 步确认后解锁`
        : stageState(step.id) ?? (progressReady ? (firstStart && step.id === 1 ? "可开始" : "待确认") : null);
      const next = nextTask?.id === step.id;
      return <WorkshopStepTile key={step.id} step={step} locked={locked} href={href(step.id)}
        label={next ? (firstStart ? "从第1步开始" : `继续第${step.id}步`) : undefined}
        actionId={next ? (firstStart ? "aidt-first-start" : "aidt-continue-task") : undefined}
        status={status && <span data-testid={`aidt-stage-save-${step.id}`} data-completed={done} className={done ? "inline-flex items-center gap-1 text-success" : undefined}>
          {done && <Check aria-hidden size={14} />}{status}
        </span>} />;
    })}
  </WorkshopOverview>;
}
