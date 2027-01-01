"use client";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import { projectWorkspaceHref } from "@/lib/project-aidt";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle, ArrowRight, ArrowUpRight, Bot, Brain, CheckSquare, Clock, Compass, FileText, FolderKanban, Layers, MessageSquarePlus, Presentation, Sparkles, Wand2,
} from "lucide-react";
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
  "group flex flex-col gap-2 rounded-card border border-border bg-card p-4 shadow-sm transition-all duration-fast hover:border-control-outline hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function SectionTitle({ children, href, hrefLabel }: { children: React.ReactNode; href?: string; hrefLabel?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-16 font-semibold text-card-foreground">{children}</h2>
      {href !== undefined ? (
        <Link
          href={href}
          className="rounded-control text-12 font-medium text-brand-ink transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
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
        <ModuleEntryCard
          key={key}
          href={href}
          testId={`home-quick-action-${key}`}
          icon={<Icon aria-hidden="true" className="h-4 w-4" />}
          label={navigationLabel(navigationKey, label, t)}
          description={t(`action.${key}.description`)}
        />
      ))}
    </ModuleEntryGrid>
  );
}

/** Direct core workflow shortcuts for Project Brain, AIDT 7-Step Studio, and Whiteboard — retaining consulting, AIDT, and whiteboard deduplication. */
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
      icon: <Brain aria-hidden="true" className="h-3.5 w-3.5 text-brand-ink" />,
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
      icon: <Compass aria-hidden="true" className="h-3.5 w-3.5 text-brand-ink" />,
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
          icon: <Presentation aria-hidden="true" className="h-3.5 w-3.5 text-brand-ink" />,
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
      {entries.map((entry) => (
        <Link
          key={entry.key}
          href={entry.href}
          data-testid={entry.testId}
          className="group relative flex min-w-0 flex-col overflow-hidden rounded-container border border-border bg-card text-card-foreground shadow-sm transition-all duration-base hover:border-control-outline hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-border-subtle bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element -- 核心工作流入口封面图 */}
            <img
              src={entry.image}
              alt=""
              className="h-full w-full object-cover transition-transform duration-slow motion-safe:group-hover:scale-105 motion-reduce:transition-none"
            />
            <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-2.5 py-1 text-11 font-medium text-card-foreground shadow-sm">
              {entry.icon}
              <span>{entry.badge}</span>
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="break-words text-16 font-semibold tracking-tight text-card-foreground">{entry.label}</h3>
              <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-fast motion-safe:group-hover:translate-x-1 motion-reduce:transition-none group-hover:text-card-foreground" />
            </div>
            <p className="text-12 leading-relaxed text-muted-foreground">{entry.description}</p>
            <span className="mt-auto pt-2.5 text-12 font-medium text-brand-ink">{entry.cta}</span>
          </div>
        </Link>
      ))}
    </section>
  );
}

/** Recommended organization agents (Organization.png compact horizontal collaborator cards). Clicking starts a new chat via `/chat?agent=`. */
export function AgentsStrip({ agents }: { agents: HomeConfig["recommendedAgents"] }) {
  const { t } = useI18n();
  if (agents.length === 0) return null;
  return (
    <section aria-label={t("ui.recommendedAgents")} className="flex flex-col gap-4" data-testid="home-agents">
      <div className="space-y-1">
        <SectionTitle href="/agent" hrefLabel={t("ui.exploreAllAgents")}>{t("ui.yourAiCollaborators")}</SectionTitle>
        <p className="text-13 text-muted-foreground">{t("ui.chooseAnAiPartnerToDiscussYourQuestionsAndIdeas")}</p>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 16rem), 1fr))" }}>
        {agents.map((a) => (
          <Link
            key={a.agentId}
            href={`/chat?agent=${encodeURIComponent(a.agentId)}`}
            aria-label={t("home.chatWith", { name: a.name, role: a.roleLabel ? ` · ${a.roleLabel}` : "" })}
            data-testid={`home-agent-${a.agentId}`}
            className="group flex min-w-0 items-start gap-3.5 rounded-container border border-border bg-card p-4 text-card-foreground shadow-sm transition-colors duration-fast hover:border-control-outline hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <DigitalHumanPortrait
              avatarKey={a.avatarKey}
              initials={initialsOf(a.name)}
              className="h-16 w-16 shrink-0 rounded-container"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-start justify-between gap-2">
                <h3 className="break-words text-16 font-semibold leading-snug text-card-foreground">{a.name}</h3>
                <ArrowUpRight
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-fast motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5 motion-reduce:transition-none group-hover:text-card-foreground"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-control bg-ai-tint px-1.5 py-0.5 text-10 font-medium text-ai-tint-foreground">
                  <Bot aria-hidden="true" className="h-3 w-3 shrink-0" />
                  <span>{t("ui.aiAgent")}</span>
                </span>
                {a.roleLabel ? <span className="break-words text-12 font-medium text-muted-foreground">{a.roleLabel}</span> : null}
              </div>
              {a.note ? <p className="mt-0.5 line-clamp-2 break-words text-12 leading-relaxed text-muted-foreground">{a.note}</p> : null}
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
export function CapabilityRecommendations({
  items,
  onErrorChange,
}: {
  items: HomeConfig["recommendedCapabilities"];
  onErrorChange?: (hasError: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh-CN";
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{ name: string; threadId: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    onErrorChange?.(error !== null);
  }, [error, onErrorChange]);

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

  const CAPABILITY_ARTWORKS = [
    "/images/home/home-visual-voice-bloom.jpg",
    "/images/home/home-visual-chat-aurora.jpg",
    "/images/home/home-visual-research-atlas.jpg",
    "/images/home/home-visual-project-atelier.jpg",
    "/images/home/home-visual-research-prism.jpg",
    "/images/home/home-visual-project-garden.jpg",
    "/images/home/home-visual-survey-prism.jpg",
    "/images/home/home-visual-chat-canvas.jpg",
    "/images/home/home-visual-voice-echo.jpg",
    "/images/home/home-visual-chat-prism.jpg",
    "/images/home/home-visual-research-lens.jpg",
    "/images/home/home-visual-voice-wave.jpg",
  ] as const;

  const resolveCapabilityMeta = (
    name: string,
    index: number,
    usedArtworks: Set<string>,
  ): { artwork: string; fallbackNote: string } => {
    const lower = name.toLowerCase();
    let preferred: string[] = [];
    let fallbackNote = isZh ? "一键发起 · 组织技能" : "Quick-start skill";
    if (/音频|语音|转录|录音|audio|voice|transcript/.test(lower)) {
      preferred = ["/images/home/home-visual-voice-bloom.jpg", "/images/home/home-visual-voice-echo.jpg", "/images/home/home-visual-voice-wave.jpg"];
      fallbackNote = isZh ? "语音转写与纪要整理" : "Voice transcription & notes";
    } else if (/视觉|设计|创意|海报|visual|design|creative/.test(lower)) {
      preferred = ["/images/home/home-visual-chat-aurora.jpg", "/images/home/home-visual-chat-prism.jpg", "/images/home/home-visual-project-garden.jpg"];
      fallbackNote = isZh ? "视觉创意与图文生成" : "Visual design & ideation";
    } else if (/文档|提取|摘要|报告|doc|extract|summary/.test(lower)) {
      preferred = ["/images/home/home-visual-research-atlas.jpg", "/images/home/home-visual-chat-canvas.jpg", "/images/home/home-visual-research-prism.jpg"];
      fallbackNote = isZh ? "文档理解与结构化提取" : "Document extraction & summary";
    } else if (/沟通|文稿|组织|战略|comm|strategy|brief/.test(lower)) {
      preferred = ["/images/home/home-visual-project-atelier.jpg", "/images/home/home-visual-chat-aurora.jpg", "/images/home/home-visual-chat-prism.jpg"];
      fallbackNote = isZh ? "组织沟通与专业文稿" : "Team comms & writing";
    } else if (/研究|访谈|调研|洞察|research|interview/.test(lower)) {
      preferred = ["/images/home/home-visual-research-prism.jpg", "/images/home/home-visual-research-lens.jpg", "/images/home/home-visual-research-atlas.jpg"];
      fallbackNote = isZh ? "研究规划与深度洞察" : "Research planning & insights";
    } else if (/图表|画布|白板|流程|diagram|canvas|board|chart/.test(lower)) {
      preferred = ["/images/home/home-visual-project-garden.jpg", "/images/home/home-visual-chat-canvas.jpg", "/images/home/home-visual-project-atelier.jpg"];
      fallbackNote = isZh ? "流程图与可视化画布" : "Diagrams & visual canvas";
    } else if (/问卷|调查|数据|评估|survey|data|metric/.test(lower)) {
      preferred = ["/images/home/home-visual-survey-prism.jpg", "/images/home/home-visual-research-prism.jpg", "/images/home/home-visual-voice-bloom.jpg"];
      fallbackNote = isZh ? "问卷设计与数据洞察" : "Surveys & data analysis";
    }
    const orderedCandidates = [
      ...preferred,
      ...CAPABILITY_ARTWORKS.slice(index % CAPABILITY_ARTWORKS.length),
      ...CAPABILITY_ARTWORKS.slice(0, index % CAPABILITY_ARTWORKS.length),
    ];
    const picked = orderedCandidates.find((src) => !usedArtworks.has(src)) ?? CAPABILITY_ARTWORKS[index % CAPABILITY_ARTWORKS.length]!;
    usedArtworks.add(picked);
    return { artwork: picked, fallbackNote };
  };

  const CAPABILITY_ICONS = [Sparkles, Wand2, FileText, Layers, Compass, Presentation] as const;
  const usedCapabilityArtworks = new Set<string>();

  return (
    <section aria-label={t("ui.recommendedByYourOrganization")} className="flex flex-col gap-3.5" data-testid="home-recommendations">
      <SectionTitle href="/skill?screen=work-catalog" hrefLabel={t("ui.skillLibrary")}>{t("ui.recommendedByYourOrganization")}</SectionTitle>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((c, index) => {
          const SkillIcon = CAPABILITY_ICONS[index % CAPABILITY_ICONS.length]!;
          const { artwork, fallbackNote } = resolveCapabilityMeta(c.name, index, usedCapabilityArtworks);
          const body = (
            <>
              {/* Luminous Stylized Abstract Animated Thumbnail */}
              <span className="relative h-14 w-16 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-muted/40">
                {/* eslint-disable-next-line @next/next/no-img-element -- Stylized abstract animated capability artwork */}
                <img
                  src={artwork}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover object-center transition-transform duration-slow motion-safe:group-hover:scale-110 motion-reduce:transition-none dark:brightness-90 dark:saturate-105"
                />
                <span className="pointer-events-none absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-control border border-border/60 bg-card/90 text-card-foreground shadow-sm backdrop-blur-sm">
                  {c.kind === "agent" ? <Bot aria-hidden="true" className="h-3 w-3" /> : <SkillIcon aria-hidden="true" className="h-3 w-3" />}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-13 font-semibold text-card-foreground">{c.name}</span>
                {c.note !== null ? (
                  <span className="mt-0.5 line-clamp-1 block text-11 text-muted-foreground">{c.note}</span>
                ) : (
                  <span className="mt-0.5 block truncate text-11 text-muted-foreground">
                    {c.kind === "agent" ? t("ui.aiAgent") : fallbackNote}
                  </span>
                )}
              </span>
              {pending === c.refId ? (
                <span className="shrink-0 text-11 text-muted-foreground">{t("ui.creatingAChat")}</span>
              ) : (
                <ArrowUpRight
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-all duration-fast motion-reduce:transition-none group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-card-foreground"
                />
              )}
            </>
          );
          const cls = cn(
            TILE,
            "flex-row items-center gap-3.5 border-border-subtle p-2.5 pr-3.5 text-left hover:-translate-y-0.5 hover:shadow-md disabled:bg-disabled disabled:text-disabled-foreground",
          );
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
            </button>
          );
        })}
      </div>
      {error !== null ? (
        <p role="alert" data-testid="err-home-skill" className="inline-flex items-center gap-1.5 text-12 text-destructive">
          <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>{t("home.skillFailed", { name: error })}</span>
        </p>
      ) : null}
      {notice !== null ? (
        <p role="alert" className="inline-flex flex-wrap items-center gap-1.5 text-12 text-muted-foreground" data-testid="home-skill-mount-failed">
          <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>{t("home.skillNotMounted", { name: notice.name })}</span>
          <Link href={`/chat?thread=${encodeURIComponent(notice.threadId)}`} className="font-medium text-brand-ink underline">{t("ui.openTheNewChat")}</Link>
        </p>
      ) : null}
    </section>
  );
}

function TaskRow({ task }: { task: RenderedTaskCard }) {
  const { t } = useI18n();
  const isAi = task.executor?.kind === "agent";
  const Icon = isAi ? Bot : task.waitingOn ? Clock : CheckSquare;
  return (
    <li className="flex flex-col gap-1 rounded-control border border-border-subtle bg-background/60 px-3 py-2 text-12 text-card-foreground">
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-start gap-2 font-medium">
          <Icon aria-hidden="true" className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", isAi ? "text-ai-tint-foreground" : "text-muted-foreground")} />
          <span className="break-words">{task.title}</span>
        </span>
        {task.dueAt ? <span className="shrink-0 text-11 tabular-nums text-muted-foreground">{task.dueAt.slice(0, 10)}</span> : null}
      </div>
      {isAi || task.waitingOn ? (
        <div className="flex flex-wrap items-center gap-2 pl-5 text-11 text-muted-foreground">
          {isAi ? <span>{t("home.taskAiExecuting")}</span> : null}
          {task.waitingOn ? <span>{t("home.taskWaitingOn", { target: task.waitingOn })}</span> : null}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Current tasks section (Organization.png right ~1/3 column on wide viewports):
 * Reuses `useHomeTasks`, preserves source workshop project name (`anchorProjectName`) and real empty/error states,
 * plus active projects so members without workshop membership still find their projects and see clear responsibility.
 */
export function CurrentTasksSection({
  tasks,
  projects,
  orgId,
  className,
}: {
  tasks: Load<HomeTasks | null>;
  projects: Load<HomeProject[]> | undefined;
  orgId?: string | null;
  className?: string;
}) {
  const { t } = useI18n();
  const previewWithoutPersonalFetch = orgId === null;
  const projectItems = projects?.status === "ready" ? projects.items : [];
  const sourceProjectName = tasks.status === "ready" && tasks.items !== null ? tasks.items.anchorProjectName : null;

  return (
    <section
      aria-label={t("ui.currentTasks")}
      data-testid="home-current-tasks"
      className={cn(
        "flex min-w-0 flex-col justify-between gap-4 rounded-container border border-border bg-card p-5 text-card-foreground shadow-sm",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <SectionTitle href="/tasks">{t("ui.currentTasks")}</SectionTitle>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h3 className="text-12 font-semibold text-muted-foreground">{t("ui.myTasks")}</h3>
            {sourceProjectName !== null ? (
              <span
                data-testid="home-tasks-source-project"
                className="inline-flex max-w-full items-center gap-1 truncate rounded-control bg-muted px-2 py-0.5 text-11 font-medium text-muted-foreground"
              >
                <FolderKanban aria-hidden="true" className="h-3 w-3 shrink-0" />
                <span className="truncate">{t("home.tasksFromProject", { project: sourceProjectName })}</span>
              </span>
            ) : null}
          </div>

          {!previewWithoutPersonalFetch && tasks.status === "loading" ? (
            <div data-testid="home-tasks-loading" className="flex flex-col gap-2 animate-pulse motion-reduce:animate-none">
              <div className="h-9 rounded-control bg-muted" />
              <div className="h-9 rounded-control bg-muted" />
              <span className="sr-only">{t("ui.loading")}</span>
            </div>
          ) : null}

          {tasks.status === "error" ? (
            <p className="inline-flex items-center gap-1.5 text-12 text-muted-foreground">
              <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>{t("ui.tasksCouldNotBeLoaded")}</span>
            </p>
          ) : null}

          {(previewWithoutPersonalFetch || (tasks.status === "ready" && (tasks.items === null || tasks.items.mine.length === 0))) ? (
            <p className="rounded-control border border-dashed border-border-subtle px-3 py-2.5 text-12 text-muted-foreground" data-testid="home-tasks-empty">
              {t("ui.youHaveNoTasksToHandle")}
            </p>
          ) : null}

          {tasks.status === "ready" && tasks.items !== null && tasks.items.mine.length > 0 ? (
            <ul className="flex flex-col gap-2">{tasks.items.mine.map((item) => <TaskRow key={item.id} task={item} />)}</ul>
          ) : null}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2 border-t border-border-subtle pt-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-12 font-semibold text-muted-foreground">{t("ui.activeProjects")}</h3>
          <Link
            href="/projects"
            className="rounded-control text-11 font-medium text-brand-ink transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("ui.viewAll")}
          </Link>
        </div>

        {(previewWithoutPersonalFetch || (projects?.status === "ready" && projectItems.length === 0)) ? (
          <p className="text-12 text-muted-foreground">{t("ui.noActiveProjectsYet")}</p>
        ) : null}

        {projects?.status === "error" ? (
          <p className="inline-flex items-center gap-1.5 text-12 text-muted-foreground">
            <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>{t("ui.projectsCouldNotBeLoaded")}</span>
          </p>
        ) : null}

        {projectItems.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {projectItems.map((p) => (
              <li key={p.id}>
                <Link
                  href={projectWorkspaceHref(p)}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-12 font-medium text-card-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderKanban aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{p.name}</span>
                  </span>
                  {p.kind === "workshop" ? (
                    <span className="shrink-0 rounded-control bg-muted px-1.5 py-0.5 text-10 text-muted-foreground">{t("ui.workshop")}</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

function Group<T>({
  title, href, load, render,
}: {
  title: string;
  href: string;
  load: Load<T[]> | undefined;
  render: (item: T) => React.ReactNode;
}) {
  // Hide empty or failed groups rather than fabricating placeholders; parent handles overall empty state.
  if (!load || load.status !== "ready" || load.items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5">
      <SectionTitle href={href}>{title}</SectionTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{load.items.map(render)}</div>
    </div>
  );
}

export function RecentWorkSection({ work }: { work: ReturnType<typeof useHomeWork> }) {
  const { t } = useI18n();
  const loads = [work.threads, work.projects, work.research, work.interviews, work.surveys].filter(Boolean);
  const allDone = loads.every((l) => l.status !== "loading");
  const anyContent = loads.some((l) => l.status === "ready" && l.items.length > 0);
  return (
    <section aria-label={t("ui.continueYourWork")} className="flex flex-col gap-4" data-testid="home-recent-work">
      <h2 className="text-18 font-semibold tracking-tight text-card-foreground">{t("ui.continueYourWork")}</h2>
      <Group title={t("ui.chats")} href="/chat" load={work.threads} render={(t) => <ChatCard key={t.id} thread={t} />} />
      <Group title={t("ui.projects")} href="/projects" load={work.projects} render={(p) => <ProjectCard key={p.id} project={p} />} />
      <Group title={t("ui.deepResearch")} href="/research" load={work.research} render={(r) => <ResearchCard key={r.sessionId} item={r} />} />
      <Group title={t("ui.userInterviews")} href="/itv" load={work.interviews} render={(i) => <InterviewCard key={i.interviewId} item={i} />} />
      <Group title={t("ui.surveys")} href="/studio/survey" load={work.surveys} render={(s) => <SurveyCard key={s.id} item={s} />} />
      {allDone && !anyContent ? (
        <p className="rounded-card border border-dashed border-border px-4 py-6 text-12 text-muted-foreground" data-testid="home-recent-empty">
          {t("ui.noRecentWorkYetGetStartedWithAnActionAbove")}
        </p>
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
    <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border-subtle pt-4 text-12 text-muted-foreground" data-testid="home-feedback">
      <span>{t("ui.haveAnIdeaOrAProblem")}</span>
      <button
        type="button"
        onClick={() => feedback.openFeedback({ target: { kind: "product" }, targetLabel: null })}
        data-testid="home-feedback-button"
        className="inline-flex items-center gap-1 rounded-control px-2.5 py-1 font-medium text-brand-ink transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MessageSquarePlus aria-hidden="true" className="h-3.5 w-3.5" />
        <span>{t("ui.sendFeedback")}</span>
      </button>
    </div>
  );
}
