"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { AlertTriangle, CheckCircle2, Clock, Sparkles } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ResourceCard, ResourceCardTags } from "@/components/ui/resource-card";
import { formatRelativeTime, initialsOf } from "@/lib/home-format";
import { guidedResearchRoute } from "@/lib/guided-research-routes";
import { surveyPath } from "@/lib/survey/paths";
import { isAidtModuleEnabled } from "@/lib/aidt-module-config";
import { isAidtProject, projectWorkspaceHref } from "@/lib/project-aidt";
import { WorkCardVisual, type WorkVisualSpec } from "./home-work-card-visual";
import { cleanWorkDisplayTitle } from "./spatial/home-usability-model";
import type { HomeInterview, HomeProject, HomeResearch, HomeSurvey, HomeThread } from "./use-home-work";

/**
 * 「继续你的工作」的卡片。每张卡片顶部配有领域专属且由真实数据驱动的可视化微缩封面
 * （`WorkCardVisual`，Refs #8912），正文只展示真实字段：没有的字段（如协作者没取到）整块省略，
 * 不填占位。状态徽标同时具备图标与文字（ANTIGRAVITY-HANDOFF.md §3），不单靠颜色传递语义。
 */
type StatusTone = "neutral" | "active" | "done" | "warning" | "failed";

const WORK_CARD_INTERACTIVE_CLASS =
  "group border-border-subtle transition-all duration-base motion-reduce:transition-none hover:-translate-y-1 hover:border-control-outline hover:shadow-lg";

/**
 * Calm, /inbox-aligned status indicator:
 * - Resting "completed" (`done`) uses a quiet muted label + small success check (ZERO heavy solid green blocks).
 * - Active AI/work uses soft lavender `ai` tint; awaiting approval uses soft warm `attention` tint;
 *   failures use crisp outlined destructive ink.
 */
function StatusBadge({ tone, label }: { tone: StatusTone; label: string }) {
  if (tone === "done") {
    return (
      <span
        data-status-tone="done"
        className="inline-flex items-center gap-1 rounded-control px-1 py-0.5 text-11 font-medium text-muted-foreground"
      >
        <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-success" />
        <span>{label}</span>
      </span>
    );
  }
  if (tone === "active") {
    return (
      <Badge tone="ai" data-status-tone="active">
        <Sparkles aria-hidden="true" className="h-3 w-3 shrink-0" />
        <span>{label}</span>
      </Badge>
    );
  }
  if (tone === "warning") {
    return (
      <Badge tone="attention" data-status-tone="warning">
        <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
        <span>{label}</span>
      </Badge>
    );
  }
  if (tone === "failed") {
    return (
      <Badge tone="outline" data-status-tone="failed" className="border-destructive/35 text-destructive">
        <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
        <span>{label}</span>
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" data-status-tone="neutral">
      <Clock aria-hidden="true" className="h-3 w-3 shrink-0" />
      <span>{label}</span>
    </Badge>
  );
}

/** 卡片元信息行左侧内容 + 右侧「多久以前」。 */
function WorkMeta({ left, iso }: { left: React.ReactNode; iso: string | null }): React.ReactNode {
  const { locale } = useI18n();
  const rel = formatRelativeTime(iso, Date.now(), locale);
  return (
    <>
      <span className="flex min-w-0 items-center gap-1.5 truncate">{left}</span>
      {rel !== null ? <span className="shrink-0">{rel}</span> : null}
    </>
  );
}

// Room shortcuts must open the same destination as the corresponding home card.
export const workLinks = {
  thread: (thread: HomeThread) => `/chat?thread=${encodeURIComponent(thread.id)}`,
  project: (project: HomeProject) => projectWorkspaceHref(project),
  research: (item: HomeResearch) => guidedResearchRoute(item.sessionId, item.stage),
  interview: (item: HomeInterview) => item.href,
  survey: (item: HomeSurvey) => surveyPath(item.id, "design"),
};

export const workVisualSpecs = {
  thread: (thread: HomeThread): WorkVisualSpec => ({
    kind: "chat",
    seed: `${thread.id}:${thread.title}`,
    status: thread.status,
    artifactCount: thread.artifactCount,
  }),
  project: (project: HomeProject): WorkVisualSpec => {
    const isAidt = isAidtModuleEnabled() && isAidtProject(project);
    return {
      kind: "project",
      seed: `${project.id}:${project.name}`,
      projectKind: isAidt ? "aidt" : project.kind,
      collaboratorCount: project.collaborators?.length ?? 0,
      tagCount: project.tags.length,
    };
  },
  research: (item: HomeResearch): WorkVisualSpec => ({
    kind: "research",
    seed: `${item.sessionId}:${item.title}`,
    status: item.status,
    progress: item.progress,
    stage: item.stage,
  }),
  interview: (item: HomeInterview): WorkVisualSpec => ({
    kind: "interview",
    seed: `${item.interviewId}:${item.name}`,
    status: item.status,
    interviewKind: item.kind,
    expertCount: item.expertCount,
    completedExpertCount: item.completedExpertCount,
  }),
  survey: (item: HomeSurvey): WorkVisualSpec => ({
    kind: "survey",
    seed: `${item.id}:${item.title}`,
    status: item.status,
    collecting: item.collecting,
  }),
};

export function ChatCard({ thread, artworkSrc }: { thread: HomeThread; artworkSrc?: string }) {
  const { t } = useI18n();
  const THREAD_STATUS: Record<string, { label: string; tone: StatusTone } | undefined> = {
    running: { label: t("ui.inProgress"), tone: "active" },
    "awaiting-approval": { label: t("ui.awaitingApproval"), tone: "warning" },
    done: { label: t("ui.completed"), tone: "done" },
    failed: { label: t("ui.failed"), tone: "failed" },
    paused: { label: t("ui.paused"), tone: "neutral" },
  };
  const st = THREAD_STATUS[thread.status];
  return (
    <ResourceCard
      href={workLinks.thread(thread)}
      testId={`home-recent-thread-${thread.id}`}
      className={WORK_CARD_INTERACTIVE_CLASS}
      media={<WorkCardVisual spec={workVisualSpecs.thread(thread)} artworkSrc={artworkSrc} />}
      title={cleanWorkDisplayTitle(thread.title, Boolean(thread.lastActivityAt))}
      badges={st !== undefined ? <StatusBadge tone={st.tone} label={st.label} /> : undefined}
      description={thread.subtitle || undefined}
      meta={
        <WorkMeta
          left={
            <>
              <span>{t("ui.chats")}</span>
              {thread.artifactCount > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t("home.artifacts", { count: thread.artifactCount })}</span>
                </>
              ) : null}
            </>
          }
          iso={thread.lastActivityAt}
        />
      }
    />
  );
}

const MAX_AVATARS = 4;

export function ProjectCard({ project, artworkSrc }: { project: HomeProject; artworkSrc?: string }) {
  const { t } = useI18n();
  const people = project.collaborators;
  const isAidt = isAidtModuleEnabled() && isAidtProject(project);
  const kindLabel = isAidt ? "AIDT" : project.kind === "workshop" ? t("ui.workshop") : t("ui.projects");
  return (
    <ResourceCard
      href={workLinks.project(project)}
      testId={`home-recent-project-${project.id}`}
      className={WORK_CARD_INTERACTIVE_CLASS}
      media={<WorkCardVisual spec={workVisualSpecs.project(project)} artworkSrc={artworkSrc} />}
      title={cleanWorkDisplayTitle(project.name, false)}
      tags={<ResourceCardTags tags={project.tags} max={3} />}
      meta={<span>{kindLabel}</span>}
    >
      {people !== null && people.length > 0 ? (
        <div className="flex items-center gap-2" data-testid={`home-project-collaborators-${project.id}`}>
          <span className="flex -space-x-1">
            {people.slice(0, MAX_AVATARS).map((p) => (
              <Avatar
                key={p.userId}
                initials={initialsOf(p.displayName, 1)}
                size="sm"
                className="ring-2 ring-card"
                title={p.displayName}
              />
            ))}
          </span>
          <span className="truncate text-11 text-muted-foreground">
            {people.slice(0, 2).map((p) => p.displayName).join("、")}
            {people.length > 2 ? t("home.people", { count: people.length }) : ""}
          </span>
        </div>
      ) : null}
    </ResourceCard>
  );
}

export function ResearchCard({ item, artworkSrc }: { item: HomeResearch; artworkSrc?: string }) {
  const { t } = useI18n();
  const RESEARCH_STATUS = {
    active: t("ui.inProgress"),
    completed: t("ui.completed"),
    failed: t("ui.failed"),
  } as const;
  const label = RESEARCH_STATUS[item.status as keyof typeof RESEARCH_STATUS] ?? t("ui.inProgress");
  const tone: StatusTone = item.status === "completed" ? "done" : item.status === "failed" ? "failed" : "active";
  return (
    <ResourceCard
      href={workLinks.research(item)}
      testId={`home-recent-research-${item.sessionId}`}
      className={WORK_CARD_INTERACTIVE_CLASS}
      media={<WorkCardVisual spec={workVisualSpecs.research(item)} artworkSrc={artworkSrc} />}
      title={cleanWorkDisplayTitle(item.title, Boolean(item.updatedAt))}
      badges={<StatusBadge tone={tone} label={label} />}
      meta={
        <WorkMeta
          left={
            <>
              <span>{t("ui.deepResearch")}</span>
              <span aria-hidden="true">·</span>
              <span>{t("home.progress", { progress: item.progress })}</span>
            </>
          }
          iso={item.updatedAt}
        />
      }
    >
      <div
        className="h-1 overflow-hidden rounded-pill bg-muted"
        role="progressbar"
        aria-label={item.title}
        aria-valuenow={item.progress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-pill bg-ai transition-all duration-base motion-reduce:transition-none"
          style={{ width: `${String(item.progress)}%` }}
        />
      </div>
    </ResourceCard>
  );
}

export function InterviewCard({ item, artworkSrc }: { item: HomeInterview; artworkSrc?: string }) {
  const { t } = useI18n();
  const INTERVIEW_STATUS: Record<string, string | undefined> = {
    draft: t("ui.draft"),
    topic_pending: t("ui.awaitingTopicApproval"),
    experts_pending: t("ui.awaitingExpertApproval"),
    questions_pending: t("ui.awaitingQuestionApproval"),
    running: t("ui.interviewInProgress"),
    report_pending: t("ui.awaitingReport"),
    completed: t("ui.completed"),
    failed: t("ui.failed"),
  };
  const tone: StatusTone =
    item.status === "completed"
      ? "done"
      : item.status === "failed"
        ? "failed"
        : item.status === "draft"
          ? "neutral"
          : item.status.endsWith("_pending")
            ? "warning"
            : "active";
  return (
    <ResourceCard
      href={workLinks.interview(item)}
      testId={`home-recent-interview-${item.interviewId}`}
      className={WORK_CARD_INTERACTIVE_CLASS}
      media={<WorkCardVisual spec={workVisualSpecs.interview(item)} artworkSrc={artworkSrc} />}
      title={cleanWorkDisplayTitle(item.name, Boolean(item.updatedAt))}
      badges={<StatusBadge tone={tone} label={INTERVIEW_STATUS[item.status] ?? t("ui.inProgress")} />}
      meta={
        <WorkMeta
          left={
            <>
              <span>{item.kind === "quick" ? t("ui.quickInterview") : t("ui.userInterviews")}</span>
              {item.kind === "batch" && item.expertCount > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t("home.experts", { completed: item.completedExpertCount, total: item.expertCount })}</span>
                </>
              ) : null}
            </>
          }
          iso={item.updatedAt}
        />
      }
    />
  );
}

export function SurveyCard({ item, artworkSrc }: { item: HomeSurvey; artworkSrc?: string }) {
  const { t } = useI18n();
  const label = item.collecting
    ? t("ui.collectingResponses")
    : item.status === "draft"
      ? t("ui.draft")
      : t("ui.published");
  return (
    <ResourceCard
      href={workLinks.survey(item)}
      testId={`home-recent-survey-${item.id}`}
      className={WORK_CARD_INTERACTIVE_CLASS}
      media={<WorkCardVisual spec={workVisualSpecs.survey(item)} artworkSrc={artworkSrc} />}
      title={cleanWorkDisplayTitle(item.title, Boolean(item.updatedAt))}
      badges={<StatusBadge tone={item.collecting ? "active" : "neutral"} label={label} />}
      meta={<WorkMeta left={<span>{t("ui.surveys")}</span>} iso={item.updatedAt} />}
    />
  );
}
