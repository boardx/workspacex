"use client";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import { researchZhCN } from "@/lib/i18n/namespaces/research";
import { useI18n } from "@/lib/i18n/provider";
import { research as C } from "@repo/contracts";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { CheckCircle2, Circle } from "lucide-react";

export function ResearchChapterTasks({ state }: { state: GuidedResearchRuntime }) {
  const { t } = useI18n();
  return <ol aria-label={t("studioSuite.research.progress.chaptersAria")} className="divide-y">{state.outline.filter((chapter) => chapter.enabled).map((chapter, index) => {
    const tasks = state.tasks.filter((task) => task.sectionId === chapter.id);
    const completed = tasks.filter((task) => task.status === "succeeded").length;
    const running = tasks.some((task) => task.status === "running");
    const failed = tasks.some((task) => task.status === "failed");
    const done = tasks.length > 0 && completed === tasks.length;
    const statusLabel = done
      ? t("studioSuite.research.progress.statusDone")
      : failed
        ? t("studioSuite.research.progress.statusFailed")
        : running
          ? t("studioSuite.research.progress.statusRunning")
          : t("studioSuite.research.progress.statusPending");
    return <li key={chapter.id} className={`flex gap-4 py-5 ${running ? "rounded-lg border bg-muted/30 px-4" : ""}`}><span className={`flex size-11 shrink-0 items-center justify-center rounded-full border text-xl ${running ? "bg-primary text-primary-foreground" : "bg-muted/40"}`}>{index + 1}</span><div className="min-w-0 flex-1"><h3 className="text-lg font-semibold">{chapter.title}</h3><p className="mt-1 text-base text-muted-foreground">{t("studioSuite.research.progress.chapterTasks", { status: statusLabel, completed, total: tasks.length })}</p>{running && <progress aria-label={t("studioSuite.research.progress.chapterProgressAria", { title: chapter.title })} value={completed} max={tasks.length || 1} className="mt-3 h-2 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary" />}</div>{done ? <CheckCircle2 className="mt-2 size-5 text-muted-foreground" /> : <Circle className="mt-2 size-5 text-muted-foreground" />}</li>;
  })}</ol>;
}

export const researchStageMessageKeys = {
  planning: "research.progress.stage.planning",
  searching: "research.timeline.search",
  reading: "research.progress.stage.reading",
  validating: "research.progress.stage.validating",
  organizing: "research.progress.stage.organizing",
  writing: "research.progress.stage.writing",
  reviewing: "research.progress.stage.reviewing",
  synthesizing: "research.progress.stage.synthesizing",
} as const;

export const researchStageLabels = Object.fromEntries(
  Object.entries(researchStageMessageKeys).map(([stage, key]) => [stage, researchZhCN[key]]),
) as Record<keyof typeof researchStageMessageKeys, string>;

export function getResearchStageLabel(
  stage: keyof typeof researchStageMessageKeys,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return translate(locale, researchStageMessageKeys[stage]);
}

export function GuidedResearchRuntimeProgress({ state }: { state: GuidedResearchRuntime }) {
  const { t } = useI18n();
  const progress = state.progress;
  if (!progress) return null;
  const title = progress.sectionId ? state.outline.find((section) => section.id === progress.sectionId)?.title : null;
  const searching = progress.stage === "searching";
  const succeeded = state.tasks.filter((task) => task.status === "succeeded").length;
  const failed = state.tasks.filter((task) => task.status === "failed").length;
  const processed = succeeded + failed;
  const total = searching ? state.tasks.length || progress.total : progress.total;
  const stageLabel = t(researchStageMessageKeys[progress.stage]);
  return <section className="space-y-2 rounded-lg border border-border bg-card p-4" data-testid="research-runtime-progress">
    <p role="status" aria-live="polite" className="text-base font-medium">{stageLabel} · {searching ? t("studioSuite.research.progress.searchStats", { processed, total, succeeded, failed }) : `${progress.completed} / ${progress.total}`}{!state.busy && state.errorCode ? t("studioSuite.research.progress.pausedSuffix") : ""}</p>
    {title && <p className="text-12 text-muted-foreground">{title}</p>}
    {total > 0 && <progress className="h-2 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary" value={searching ? succeeded : progress.completed} max={total} aria-label={searching ? t("studioSuite.research.progress.succeededTasksAria") : stageLabel} />}
    {searching && failed > 0 && <p className="text-12 text-destructive">{t("studioSuite.research.progress.failedNotice", { count: failed })}</p>}
  </section>;
}

export function GuidedResearchPlanDetails({ state, errors }: { state: GuidedResearchRuntime; errors: Record<string, string> }) {
  const { t } = useI18n();
  const taskStatusMap = {
    pending: t("studioSuite.research.progress.taskPending"),
    running: t("studioSuite.research.progress.taskRunning"),
    succeeded: t("studioSuite.research.progress.statusDone"),
    failed: t("studioSuite.research.progress.statusFailed"),
  } as const;
  const attemptStatusMap = {
    running: t("studioSuite.research.progress.taskRunning"),
    succeeded: t("studioSuite.research.progress.attemptSucceeded"),
    failed: t("studioSuite.research.progress.statusFailed"),
  } as const;
  return <div className="space-y-3">
    {state.researchPlan && <details className="rounded-lg border border-border bg-card p-4" data-testid="research-plan-details"><summary className="cursor-pointer text-base font-medium">{t("studioSuite.research.progress.planHeading")}</summary><div className="mt-3 space-y-3 text-12"><div><h3 className="font-semibold">{t("studioSuite.research.progress.planQuestion")}</h3><p className="mt-1 whitespace-pre-wrap">{state.researchPlan.optimizedQuestion}</p></div><div><h3 className="font-semibold">{t("studioSuite.research.progress.planOverview")}</h3><p className="mt-1 whitespace-pre-wrap">{state.researchPlan.overview}</p></div></div></details>}
    <details className="rounded-lg border border-border bg-card p-4"><summary className="cursor-pointer text-base font-medium">{t("studioSuite.research.progress.taskDetailsSummary", { count: state.tasks.length })}</summary><div className="mt-3 space-y-3">{state.tasks.map((task) => <section key={task.id} className="space-y-2 rounded-md border border-border p-3 text-12" data-testid="research-task-details">
      <h3 className="font-medium">{task.title || task.query}</h3>
      {task.objective && <p className="whitespace-pre-wrap">{task.objective}</p>}
      <p className="break-words text-muted-foreground">{t("studioSuite.research.progress.originalQuery", { query: task.query })}</p>
      {Boolean(task.deliverables?.length) && <div><p className="font-medium">{t("studioSuite.research.progress.expectedDeliverables")}</p><ul className="mt-1 list-disc space-y-1 pl-4">{task.deliverables!.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
      <p className="text-muted-foreground">{t("studioSuite.research.progress.taskAttemptSummary", { status: taskStatusMap[task.status], count: task.searchAttempts?.length ?? task.attempts })}</p>
      {Boolean(task.searchAttempts?.length) && <div>
        <p className="font-medium">{t("studioSuite.research.progress.actualAttempts")}</p>
        <ol className="mt-1 space-y-2" aria-label={t("studioSuite.research.progress.attemptHistoryAria")}>{task.searchAttempts!.map((attempt, index) => <li key={index} className="space-y-1">
          <p className={attempt.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{t("studioSuite.research.progress.attemptLine", { index: index + 1, status: attemptStatusMap[attempt.status] })}</p>
          <p className="break-words whitespace-pre-wrap">{attempt.query}</p>
          {attempt.errorCode && <p className="text-destructive">{errors[attempt.errorCode] ?? t("studioSuite.research.progress.taskExecFailed")}</p>}
        </li>)}</ol>
      </div>}
      {task.status === "failed" && (task.searchAttempts?.length ?? 0) >= C.GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT
        ? <p className="text-destructive">{t("studioSuite.research.progress.attemptLimitReached")}</p>
        : task.errorCode && <p className="text-destructive">{errors[task.errorCode] ?? t("studioSuite.research.progress.taskExecFailed")}</p>}
    </section>)}</div></details>
  </div>;
}
