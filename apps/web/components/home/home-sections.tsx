"use client";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import { projectWorkspaceHref } from "@/lib/project-aidt";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bot, Brain, Compass, MessageSquarePlus, Presentation, Sparkles } from "lucide-react";
import { DigitalHumanPortrait } from "./digital-human-portrait";
import { useOptionalFeedback } from "@/components/feedback/feedback-provider";
import { QUICK_ACTION_CATALOG } from "@/lib/home-config-catalog";
import { CONSULTING_ENTRY } from "@/lib/navigation";
import { initialsOf } from "@/lib/home-format";
import type { HomeConfig } from "@/lib/live-home-config";
import { startChatWithSkill } from "@/lib/start-chat-with-skill";
import type { RenderedTaskCard } from "@/lib/live-tasks";
import { cn } from "@/lib/utils";
import { ChatCard, InterviewCard, ProjectCard, ResearchCard, SurveyCard } from "./home-work-cards";
import type { HomeProject, HomeTasks, Load, useHomeWork } from "./use-home-work";

import { ModuleEntryCard, ModuleEntryGrid } from "@/components/ui/module-entry-card";

const TILE =
  "group flex flex-col gap-2 rounded-card border border-border-subtle bg-card p-4 shadow-sm transition-all duration-fast hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function SectionTitle({ children, href, hrefLabel }: { children: React.ReactNode; href?: string; hrefLabel?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex items-baseline justify-between gap-2">
      <h2 className="text-16 font-semibold text-card-foreground">{children}</h2>
      {href !== undefined ? (
        <Link href={href} className="text-12 text-brand-ink transition-colors duration-fast hover:text-card-foreground">
          {hrefLabel ?? t("ui.viewAll")}
        </Link>
      ) : null}
    </div>
  );
}

export function QuickActionsGrid({ actions }: { actions: HomeConfig["quickActions"] }) {
  const { t } = useI18n();
  const items = actions
    .filter((a) => a.enabled)
    .sort((a, b) => a.order - b.order)
    .map(({ key }) => ({ key, item: QUICK_ACTION_CATALOG[key] }));
  if (items.length === 0) return null;
  return (
    <ModuleEntryGrid label={t("ui.quickActions")} testId="home-quick-actions" compact>
      {items.map(({ key, item: { href, icon: Icon, key: navigationKey, label } }) => (
        <ModuleEntryCard key={key} href={href} testId={`home-quick-action-${key}`}
          icon={<Icon aria-hidden className="h-4 w-4" />} label={navigationLabel(navigationKey, label, t)} description={t(`action.${key}.description`)} />
      ))}
    </ModuleEntryGrid>
  );
}

/** Direct core workflow shortcuts for Project Brain, AIDT 7-Step Studio, and Whiteboard — Apple HIG light gallery cards. */
export function CollaborationQuickEntries({ actions }: { actions: HomeConfig["quickActions"] }) {
  const { locale } = useI18n();
  const hasBoard = actions.some((a) => a.enabled && a.key === "board");
  const isZh = locale === "zh-CN";
  const entries = [
    {
      key: "project-brain",
      href: CONSULTING_ENTRY.href,
      testId: "home-quick-entry-project-brain",
      image: "/images/home/home-card-consulting-light.jpg",
      badge: isZh ? "知识图谱 × 咨询项目" : "Knowledge Graph × Consulting",
      icon: <Brain aria-hidden className="h-3.5 w-3.5 text-primary" />,
      label: isZh ? "AI 转型项目大脑" : "AI Transformation Project Brain",
      description: isZh
        ? "汇聚行业方法包、项目证据材料与 A1 画布，驱动全周期 AI 问答与交付编排"
        : "Unify industry packs, evidence files, and A1 canvas for full-lifecycle AI delivery",
      cta: isZh ? "进入咨询" : "Open Consulting",
    },
    {
      key: "aidt-studio",
      href: "/aidt/studio",
      testId: "home-quick-entry-aidt-studio",
      image: "/images/home/home-card-aidt-light.jpg",
      badge: isZh ? "7 步共创 × 41 节学院课程" : "7-Step Studio × 41 Academy Lessons",
      icon: <Compass aria-hidden className="h-3.5 w-3.5 text-primary" />,
      label: isZh ? "AIDT 设计思维七步工作坊" : "AIDT 7-Step Innovation Studio",
      description: isZh
        ? "从共情访谈、A1 画像、Crazy 8s 创意发散到 FLUX 原型与六章报告的一站式创新引擎"
        : "End-to-end design thinking engine from empathy & persona to FLUX prototype & report",
      cta: isZh ? "启动工作坊" : "Launch Studio",
    },
    ...(!hasBoard
      ? [{
          key: "canvas",
          href: "/studio/board",
          testId: "home-quick-entry-canvas",
          image: "/images/home/home-card-whiteboard-light.jpg",
          badge: isZh ? "无限画布 × Mermaid" : "Infinite Canvas × Mermaid",
          icon: <Presentation aria-hidden className="h-3.5 w-3.5 text-primary" />,
          label: isZh ? "智能协作白板" : "AI Whiteboard",
          description: isZh ? "自由画布、推演白板与 Mermaid 双向流程图协作" : "Visual whiteboard & bidirectional Mermaid diagram canvas",
          cta: isZh ? "打开白板" : "Open Whiteboard",
        }]
      : []),
  ];
  return (
    <section
      aria-label={isZh ? "核心工作流直达" : "Core Workflow Shortcuts"}
      data-testid="home-collab-quick-entries"
      className={cn(
        "grid gap-4",
        entries.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2",
      )}
    >
      {entries.map((entry, idx) => (
        <Link
          key={entry.key}
          href={entry.href}
          data-testid={entry.testId}
          style={{ animationDelay: `${String(idx * 80)}ms` }}
          className="wx-home-fade-up group relative flex min-w-0 flex-col overflow-hidden rounded-container border border-border/80 bg-card text-card-foreground shadow-sm transition-all duration-base hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-border/60 bg-muted/40">
            {/* eslint-disable-next-line @next/next/no-img-element -- bespoke Apple Keynote light-mode workflow artwork */}
            <img
              src={entry.image}
              alt=""
              className="h-full w-full object-cover transition-transform duration-slow motion-safe:group-hover:scale-105"
            />
            <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/90 px-2.5 py-1 text-11 font-medium text-card-foreground shadow-sm backdrop-blur-md">
              {entry.icon}
              <span>{entry.badge}</span>
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-16 font-semibold tracking-tight text-card-foreground">{entry.label}</h3>
              <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-fast motion-safe:group-hover:translate-x-1 group-hover:text-primary" />
            </div>
            <p className="text-12 leading-relaxed text-muted-foreground">{entry.description}</p>
            <span className="mt-auto pt-2.5 text-12 font-medium text-primary">{entry.cta}</span>
          </div>
        </Link>
      ))}
    </section>
  );
}

/** Recommended organization agents. Clicking starts a new chat via `/chat?agent=`. */
export function AgentsStrip({ agents }: { agents: HomeConfig["recommendedAgents"] }) {
  const { t } = useI18n();
  if (agents.length === 0) return null;
  return (
    <section aria-label={t("ui.recommendedAgents")} className="flex flex-col gap-4" data-testid="home-agents">
      <div className="space-y-1">
        <SectionTitle href="/agent" hrefLabel={t("ui.exploreAllAgents")}>{t("ui.yourAiCollaborators")}</SectionTitle>
        <p className="text-13 text-muted-foreground">{t("ui.chooseAnAiPartnerToDiscussYourQuestionsAndIdeas")}</p>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 17rem), 1fr))" }}>
        {agents.map((a) => (
          <Link key={a.agentId} href={`/chat?agent=${encodeURIComponent(a.agentId)}`}
            aria-label={t("home.chatWith", { name: a.name, role: a.roleLabel ? ` · ${a.roleLabel}` : "" })}
            data-testid={`home-agent-${a.agentId}`}
            className="group flex min-w-0 flex-col overflow-hidden rounded-container border border-border bg-card text-card-foreground transition-colors duration-fast hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <div className="relative flex h-48 items-end justify-center overflow-hidden bg-muted px-6 pt-4">
              <span className="absolute left-4 top-4 z-10 rounded-full border border-border bg-card px-2.5 py-1 text-11 font-medium text-card-foreground">{t("ui.aiAgent")}</span>
              <DigitalHumanPortrait avatarKey={a.avatarKey} initials={initialsOf(a.name)} className="h-44 w-44 rounded-t-container rounded-b-none" />
            </div>
            <div className="flex flex-1 flex-col gap-3 p-5">
              <div className="min-w-0 space-y-1">
                <h3 className="break-words text-20 font-semibold leading-snug">{a.name}</h3>
                {a.roleLabel ? <p className="break-words text-13 font-medium text-muted-foreground">{a.roleLabel}</p> : null}
              </div>
              {a.note ? <p className="break-words text-13 leading-relaxed text-muted-foreground">{a.note}</p> : null}
              <span className="mt-auto flex items-center justify-between border-t border-border pt-3 text-13 font-medium">
                {t("ui.startAChat")}<ArrowRight aria-hidden className="h-4 w-4 transition-transform duration-fast motion-safe:group-hover:translate-x-1" />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/**
 * Recommended organization capabilities. Clicking a Skill creates a new chat and mounts it;
 * if mounting fails, stays on Home with an explicit notice and link to the new thread.
 */
export function CapabilityRecommendations({ items }: { items: HomeConfig["recommendedCapabilities"] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{ name: string; threadId: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  if (items.length === 0) return null;

  async function openSkill(refId: string, name: string) {
    if (pending !== null) return;
    setPending(refId);
    setError(null);
    setNotice(null);
    try {
      const r = await startChatWithSkill({ skillId: refId, name });
      if (r.mounted) router.push(`/chat?thread=${encodeURIComponent(r.threadId)}`);
      else setNotice({ name, threadId: r.threadId });
    } catch {
      setError(name);
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-label={t("ui.recommendedByYourOrganization")} className="flex flex-col gap-2" data-testid="home-recommendations">
      <SectionTitle href="/skill?screen=work-catalog" hrefLabel={t("ui.skillLibrary")}>{t("ui.recommendedByYourOrganization")}</SectionTitle>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((c) => {
          const body = (
            <>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-ai-tint text-ai">
                {c.kind === "agent" ? <Bot aria-hidden className="h-3.5 w-3.5" /> : <Sparkles aria-hidden className="h-3.5 w-3.5" />}
              </span>
              <span className="min-w-0">
                <span className="block text-12 font-medium text-card-foreground">{c.name}</span>
                {c.note !== null ? <span className="block text-11 text-muted-foreground">{c.note}</span> : null}
              </span>
            </>
          );
          const cls = cn(TILE, "flex-row items-start gap-3 p-3 text-left");
          return c.kind === "agent" ? (
            <Link key={`${c.kind}-${c.refId}`} href={`/chat?agent=${encodeURIComponent(c.refId)}`} data-testid={`home-recommended-agent-${c.refId}`} className={cls}>
              {body}
            </Link>
          ) : (
            <button
              key={`${c.kind}-${c.refId}`}
              type="button"
              disabled={pending !== null}
              onClick={() => void openSkill(c.refId, c.name)}
              data-testid={`home-recommended-skill-${c.refId}`}
              className={cn(cls, "disabled:cursor-wait")}
            >
              {body}
              {pending === c.refId ? <span className="ml-auto shrink-0 text-10 text-muted-foreground">{t("ui.creatingAChat")}</span> : null}
            </button>
          );
        })}
      </div>
      {error !== null ? <p role="alert" className="text-11 text-destructive">{t("home.skillFailed", { name: error })}</p> : null}
      {notice !== null ? (
        <p role="alert" className="text-11 text-muted-foreground" data-testid="home-skill-mount-failed">
          {t("home.skillNotMounted", { name: notice.name })}
          <Link href={`/chat?thread=${encodeURIComponent(notice.threadId)}`} className="ml-1 text-primary underline">{t("ui.openTheNewChat")}</Link>
        </p>
      ) : null}
    </section>
  );
}

function TaskRow({ t }: { t: RenderedTaskCard }) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-control px-2 py-1.5 text-12 text-card-foreground">
      <span className="truncate">{t.title}</span>
      {t.dueAt ? <span className="shrink-0 text-10 text-muted-foreground">{t.dueAt.slice(0, 10)}</span> : null}
    </li>
  );
}

/** Current tasks section: my tasks + active projects from real data only. */
export function CurrentTasksSection({ tasks, projects }: { tasks: Load<HomeTasks | null>; projects: Load<HomeProject[]> }) {
  const { t } = useI18n();
  const projectItems = projects.status === "ready" ? projects.items : [];
  return (
    <section aria-label={t("ui.currentTasks")} className="flex flex-col gap-2" data-testid="home-current-tasks">
      <SectionTitle href="/tasks">{t("ui.currentTasks")}</SectionTitle>
      <div className="grid grid-cols-1 gap-4 rounded-card border border-border-subtle bg-card p-3 shadow-sm sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <h3 className="text-11 font-medium text-muted-foreground">{t("ui.myTasks")}</h3>
          {tasks.status === "loading" ? <p className="text-11 text-muted-foreground">{t("ui.loading")}</p> : null}
          {tasks.status === "error" ? <p className="text-11 text-muted-foreground">{t("ui.tasksCouldNotBeLoaded")}</p> : null}
          {tasks.status === "ready" && (tasks.items === null || tasks.items.mine.length === 0) ? (
            <p className="text-11 text-muted-foreground">{t("ui.youHaveNoTasksToHandle")}</p>
          ) : null}
          {tasks.status === "ready" && tasks.items !== null && tasks.items.mine.length > 0 ? (
            <ul>{tasks.items.mine.map((t) => <TaskRow key={t.id} t={t} />)}</ul>
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="text-11 font-medium text-muted-foreground">{t("ui.activeProjects")}</h3>
          {projects.status === "ready" && projectItems.length === 0 ? <p className="text-11 text-muted-foreground">{t("ui.noActiveProjectsYet")}</p> : null}
          {projects.status === "error" ? <p className="text-11 text-muted-foreground">{t("ui.projectsCouldNotBeLoaded")}</p> : null}
          <ul>
            {projectItems.map((p) => (
              <li key={p.id}>
                <Link href={projectWorkspaceHref(p)} className="block truncate rounded-control px-2 py-1.5 text-12 text-card-foreground transition-colors duration-fast hover:bg-muted">
                  {p.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Group<T>({
  title, href, load, render,
}: {
  title: string;
  href: string;
  load: Load<T[]>;
  render: (item: T) => React.ReactNode;
}) {
  // Hide empty or failed groups rather than fabricating placeholders; parent handles overall empty state.
  if (load.status !== "ready" || load.items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <SectionTitle href={href}>{title}</SectionTitle>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{load.items.map(render)}</div>
    </div>
  );
}

export function RecentWorkSection({ work }: { work: ReturnType<typeof useHomeWork> }) {
  const { t } = useI18n();
  const loads = [work.threads, work.projects, work.research, work.interviews, work.surveys];
  const allDone = loads.every((l) => l.status !== "loading");
  const anyContent = loads.some((l) => l.status === "ready" && l.items.length > 0);
  return (
    <section aria-label={t("ui.continueYourWork")} className="flex flex-col gap-4" data-testid="home-recent-work">
      <h2 className="text-16 font-semibold text-card-foreground">{t("ui.continueYourWork")}</h2>
      <Group title={t("ui.chats")} href="/chat" load={work.threads} render={(t) => <ChatCard key={t.id} thread={t} />} />
      <Group title={t("ui.projects")} href="/projects" load={work.projects} render={(p) => <ProjectCard key={p.id} project={p} />} />
      <Group title={t("ui.deepResearch")} href="/research" load={work.research} render={(r) => <ResearchCard key={r.sessionId} item={r} />} />
      <Group title={t("ui.userInterviews")} href="/itv" load={work.interviews} render={(i) => <InterviewCard key={i.interviewId} item={i} />} />
      <Group title={t("ui.surveys")} href="/studio/survey" load={work.surveys} render={(s) => <SurveyCard key={s.id} item={s} />} />
      {allDone && !anyContent ? (
        <p className="text-12 text-muted-foreground" data-testid="home-recent-empty">{t("ui.noRecentWorkYetGetStartedWithAnActionAbove")}</p>
      ) : null}
    </section>
  );
}

/** Product feedback entry row shown on every Home screen when FeedbackProvider is mounted. */
export function FeedbackRow() {
  const { t } = useI18n();
  const feedback = useOptionalFeedback();
  if (feedback === null) return null;
  return (
    <div className="flex items-center justify-center gap-2 border-t border-border-subtle pt-4 text-11 text-muted-foreground" data-testid="home-feedback">
      <span>{t("ui.haveAnIdeaOrAProblem")}</span>
      <button
        type="button"
        onClick={() => feedback.openFeedback({ target: { kind: "product" }, targetLabel: null })}
        data-testid="home-feedback-button"
        className="inline-flex items-center gap-1 rounded-control px-2 py-1 font-medium text-primary transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MessageSquarePlus aria-hidden className="h-3.5 w-3.5" />
        {t("ui.sendFeedback")}</button>
    </div>
  );
}
