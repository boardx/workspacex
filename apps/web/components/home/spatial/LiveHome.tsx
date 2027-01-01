"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Activity as ActivityIcon,
  Compass,
  FileSearch,
  FolderOpen,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { workbenchThreadPath } from "@/lib/chat-workbench/project-scope";
import { seedComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { isAidtProject } from "@/lib/project-aidt";
import { homeActionAccentStyle } from "@/lib/home-theme";
import type { HomeConfig } from "@/lib/live-home-config";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useHomeTasks, useHomeWork, type Load } from "../use-home-work";
import { HomeBanner } from "../home-banner";
import { AgentsStrip, CapabilityRecommendations, FeedbackRow, QuickActionsGrid } from "../home-sections";
import { ChatCard, InterviewCard, ProjectCard, ResearchCard, SurveyCard, workLinks, workVisualSpecs } from "../home-work-cards";
import { assignGalleryArtworks } from "../home-work-card-visual";
import { ActivityPanel } from "./Activity";
import { useHomeNotifications } from "@/lib/notifications/home-notifications";
import { arrangeRooms } from "./room-signals";
import { projectActivity } from "./activity-model";
import { useSpaceActivity } from "./use-space-activity";
import { useLiveLayout } from "./use-live-layout";
import { LiveSpaces } from "./Spaces";
import { LiveSpatialViewport } from "./LiveSpatialViewport";
import { HomeSpotlightComposer } from "./home-spotlight-composer";
import { HomeActionStrip } from "./home-action-strip";
import {
  buildActionRequiredProjection,
  isStalePlaceholderThread,
  shouldShowOrgEyebrow,
} from "./home-usability-model";

type Props = {
  config: HomeConfig;
  customBanner?: boolean;
  language?: React.ReactNode;
  orgId: string;
  userId: string;
  orgName: string;
  displayName: string | null;
};

type WorkCategory = "all" | "chat" | "project" | "research";

const DEFAULT_VISIBLE_WORK_COUNT = 6;

function items<T>(load: Load<T[]>) {
  return load.status === "ready" ? load.items : [];
}

// Counts are for the home feed only. A missing source must not look like an empty room.
function workspaceFeed(work: ReturnType<typeof useHomeWork>, enabled: boolean, zh: boolean) {
  const rawProjects = items(work.projects);
  const rawResearch = items(work.research);
  const rawInterviews = items(work.interviews);
  const rawSurveys = items(work.surveys);
  const rawThreads = items(work.threads);

  const hasNonPlaceholderWork =
    rawProjects.length > 0 ||
    rawResearch.length > 0 ||
    rawInterviews.length > 0 ||
    rawSurveys.length > 0 ||
    rawThreads.some((t) => !isStalePlaceholderThread(t, { hasMeaningfulWork: false }));

  const projects = rawProjects.map((p) => ({
    zone: p.kind === "workshop" || isAidtProject(p) ? 0 : 1,
    category: "project" as const,
    text: [p.name, ...p.tags, ...(p.collaborators ?? []).map((m) => m.displayName)].join(" "),
    id: "project:" + p.id,
    title: p.name,
    href: workLinks.project(p),
    stalePlaceholder: false,
    visualSpec: workVisualSpecs.project(p),
    renderCard: (artworkSrc?: string) => <ProjectCard key={"project-" + p.id} project={p} artworkSrc={artworkSrc} />,
  }));
  const research = [
    ...rawResearch.map((r) => ({
      zone: 2,
      category: "research" as const,
      text: r.title,
      id: "research:" + r.sessionId,
      title: r.title,
      href: workLinks.research(r),
      stalePlaceholder: false,
      visualSpec: workVisualSpecs.research(r),
      renderCard: (artworkSrc?: string) => <ResearchCard key={"study-" + r.sessionId} item={r} artworkSrc={artworkSrc} />,
    })),
    ...rawInterviews.map((r) => ({
      zone: 2,
      category: "research" as const,
      text: r.name,
      id: "interview:" + r.interviewId,
      title: r.name,
      href: workLinks.interview(r),
      stalePlaceholder: false,
      visualSpec: workVisualSpecs.interview(r),
      renderCard: (artworkSrc?: string) => <InterviewCard key={"interview-" + r.interviewId} item={r} artworkSrc={artworkSrc} />,
    })),
    ...rawSurveys.map((r) => ({
      zone: 2,
      category: "research" as const,
      text: r.title,
      id: "survey:" + r.id,
      title: r.title,
      href: workLinks.survey(r),
      stalePlaceholder: false,
      visualSpec: workVisualSpecs.survey(r),
      renderCard: (artworkSrc?: string) => <SurveyCard key={"survey-" + r.id} item={r} artworkSrc={artworkSrc} />,
    })),
  ];
  const threads = rawThreads.map((t) => ({
    zone: -1,
    category: "chat" as const,
    text: [t.title, t.subtitle].filter(Boolean).join(" "),
    id: "thread:" + t.id,
    title: t.title,
    href: workLinks.thread(t),
    stalePlaceholder: isStalePlaceholderThread(t, { hasMeaningfulWork: hasNonPlaceholderWork }),
    visualSpec: workVisualSpecs.thread(t),
    renderCard: (artworkSrc?: string) => <ChatCard key={"thread-" + t.id} thread={t} artworkSrc={artworkSrc} />,
  }));

  const areas = [
    {
      name: zh ? "设计工作坊" : "Workshops",
      purpose: zh ? "一起想点子、做原型" : "Explore ideas and build prototypes",
      action: zh ? "打开工作坊" : "Open workshops",
      assist: zh ? "AI 拟议程" : "AI agenda",
      prompt: zh
        ? "帮我设计一场 45 分钟的小团队工作坊。先问我想解决的问题和参与人数，再按时间列出每个环节的活动、材料和预期成果。"
        : "Plan a 45-minute team workshop. Ask about the problem and group size first, then outline timings, activities, materials and outcomes.",
      href: "/aidt/studio",
      Icon: Compass,
      sources: [work.projects],
    },
    {
      name: zh ? "团队项目" : "Projects",
      purpose: zh ? "分配任务、跟进进度" : "Assign tasks and track progress",
      action: zh ? "查看项目" : "View projects",
      assist: zh ? "AI 拆任务" : "AI task plan",
      prompt: zh
        ? "帮我把项目目标拆成一周内可以执行的任务。先问我目标、截止时间和团队成员，再列出任务、建议负责人和验收标准。缺失的信息标为待确认。"
        : "Help me plan one week of work. Ask for the goal, deadline and team first. List tasks, proposed owners and acceptance criteria. Flag unknowns.",
      href: "/projects",
      Icon: FolderOpen,
      sources: [work.projects],
    },
    {
      name: zh ? "研究与访谈" : "Research",
      purpose: zh ? "查找资料、了解用户" : "Find sources and understand users",
      action: zh ? "打开研究" : "Open research",
      assist: zh ? "AI 写提纲" : "AI interview guide",
      prompt: zh
        ? "先问我想了解哪类用户、需要做什么决定，再为一次 20 分钟的用户访谈拟一份提纲。用开放式问题，包含追问和时间分配。"
        : "Ask who I want to interview and which decision I need to make. Then draft a 20-minute user interview guide with open questions, follow-ups and timing.",
      href: "/research",
      Icon: FileSearch,
      sources: [work.research, work.interviews, work.surveys],
    },
  ].map((area, i) => ({
    ...area,
    count:
      !enabled || area.sources.some((s) => s.status !== "ready")
        ? null
        : i === 2
          ? research.length
          : projects.filter((p) => p.zone === i).length,
  }));
  return { projects, research, threads, areas };
}

/**
 * WorkspaceX Unified Focus Home (Wave 2 — 9.5/10 UI Unity & IA Overhaul, Refs #8988).
 *
 * Architectural guarantees:
 * 1. Zero legacy `.wx-home` / `.wx-sheet` CSS imports — 100% Tailwind + shadcn/ui semantic tokens
 *    with native Light & Dark Mode support and consistent visual grammar with `/inbox`.
 * 2. Strict One-Accent Color Discipline via `homeActionAccentStyle`: ONLY Spotlight `开始对话 →`
 *    uses `--action`; all tabs, toggles, switches, and focus rings stay calm monochrome neutral.
 * 3. Single 4-layer IA: Calm Header → L2 Spotlight Stage → Zero-Inbox Warm Action Strip →
 *    3-Column Full-Visual Work Gallery (`h-28`, uncropped SVGs) + Compact 3-Column Capabilities.
 * 4. Pure on-demand 3D WebGL viewport (zero list-mode nesting) & zero demo toy game leaks.
 */
export function LiveHome({ config, orgId, userId, orgName, displayName, customBanner, language }: Props) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const { recentWork, currentTasks } = config.sections;
  const work = useHomeWork(orgId, recentWork || currentTasks);
  const tasks = useHomeTasks(work.projects, currentTasks);
  const layout = useLiveLayout(orgId, userId);
  const { mode, config: preferences } = layout;
  const center = useHomeNotifications();
  const source = useSpaceActivity({
    orgId,
    userId,
    team: recentWork,
    tasks: currentTasks,
    onRefresh: () => {
      if (recentWork) work.threads.refresh?.();
      if (currentTasks) tasks.refresh?.();
    },
  });
  const projected = projectActivity({
    source,
    userId,
    threads: work.threads,
    tasks,
    recent: recentWork,
    showTasks: currentTasks,
    personal: mode === "personal",
    zh,
  });
  const active = source.enabled;
  const groups = arrangeRooms(projected, active ? center : null, zh);

  const [activityOpen, openActivity] = useState(false);
  const [spatialOpen, setSpatialOpen] = useState(false);
  const [zone, setZone] = useState(-1);
  const [settings, configure] = useState(false);
  const [search, filter] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<WorkCategory>("all");
  const [expanded, expand] = useState(false);

  React.useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const { areas, projects, research, threads } = workspaceFeed(work, recentWork, zh);
  const area = spatialOpen ? areas[zone] : undefined;
  const sources = Object.values(work);
  const records = mode === "personal" ? [...threads, ...research, ...projects] : [...projects, ...research, ...threads];

  const scope = JSON.stringify([orgId, userId, mode]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const value = drafts[scope] ?? "";
  const [blocked, setBlocked] = useState<{ scope: string; href: string } | null>(null);

  function openDraft(prompt: string, projectId: string | null = null) {
    const href = workbenchThreadPath(null, projectId);
    if (prompt) {
      if (!seedComposerDraft({ orgId, userId, projectId, threadId: null }, prompt)) {
        setBlocked({ scope, href });
        return;
      }
    }
    router.push(href);
  }

  // Unified Zero-Inbox Action Required projection & strict cross-section deduplication
  const actionProjection = buildActionRequiredProjection({
    groups: active ? groups : null,
    threads: work.threads,
    tasks,
    showRecent: recentWork,
    showTasks: currentTasks,
    zh,
  });

  const query = search.trim().toLowerCase();
  const visibleRecords = records.filter((r) => {
    if (!query && r.stalePlaceholder) return false;
    if (!query && !expanded && actionProjection.deduplicatedHrefs.has(r.href)) return false;
    return true;
  });

  const distinctCategories = Array.from(new Set(visibleRecords.map((r) => r.category)));
  const activeCategory: WorkCategory =
    category !== "all" && !distinctCategories.includes(category) ? "all" : category;

  const results = visibleRecords.filter((r) => {
    if (activeCategory !== "all" && r.category !== activeCategory) return false;
    if (query && !r.text.toLowerCase().includes(query)) return false;
    return true;
  });

  const totalActivityCount = active ? groups.reduce((acc, g) => acc + g.entries.length, 0) : 0;
  const showOrgCaption = shouldShowOrgEyebrow(orgName, displayName);
  const showSearchField = searchOpen || Boolean(query);

  const categoryLabels: ReadonlyArray<{ id: WorkCategory; label: string }> = [
    { id: "all", label: zh ? "全部" : "All" },
    { id: "chat", label: zh ? "对话" : "Chats" },
    { id: "project", label: zh ? "项目" : "Projects" },
    { id: "research", label: zh ? "研究" : "Research" },
  ];

  // For brand-new users with 0 work records, surface only top 3 starter tools (no 9-card wall).
  const starterQuickActions = config.quickActions
    .filter((a) => a.enabled)
    .sort((a, b) => a.order - b.order)
    .slice(0, 3);

  const closeSettings = () => configure(false);

  return (
    <div
      data-testid="home-screen"
      style={homeActionAccentStyle(config.themeColors)}
      className="w-full min-w-0"
    >
      <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-6 px-4 pt-6 pb-16 sm:px-8 lg:px-10">
        {/* Layer 1 & 2 · Luminous Animated Abstract Hero Stage (Painterly Horizon + Subtle Living Drift + Glass Spotlight) */}
        <section className="relative overflow-hidden rounded-container border border-border-subtle bg-card px-5 py-5 shadow-sm sm:px-7 sm:py-6">
          {/* Vibrant Abstract Animated Illustration Horizon anchored to the right, fading smoothly into left card surface */}
          {/* eslint-disable-next-line @next/next/no-img-element -- Stylized abstract animated sunrise horizon backdrop */}
          <img
            src="/images/home/home-visual-hero-ribbon.jpg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 h-full w-full select-none object-cover object-right opacity-95 dark:opacity-45 dark:brightness-90 dark:saturate-110"
          />
          {/* Subtle animated atmospheric light drift (respects prefers-reduced-motion via globals.css) */}
          <div
            aria-hidden="true"
            className="wx-home-aurora-1 pointer-events-none absolute -right-12 -top-16 h-56 w-72 rounded-pill bg-ai/15 blur-3xl dark:bg-ai/20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-card via-card/85 to-transparent dark:from-card dark:via-card/85 dark:to-card/25"
          />

          <div className="relative z-10 flex flex-col gap-4">
            <header className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                {showOrgCaption && (
                  <p className="truncate text-12 font-medium text-muted-foreground">{orgName}</p>
                )}
                <h1
                  data-testid="home-greeting"
                  className="min-w-0 break-words text-24 font-semibold tracking-tight text-card-foreground sm:text-30"
                >
                  {displayName ? t("home.greeting", { name: displayName }) : t("ui.welcomeBack")}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="toggle-3d-space"
                  aria-pressed={spatialOpen}
                  onClick={() => {
                    setSpatialOpen((prev) => {
                      if (prev) setZone(-1);
                      return !prev;
                    });
                  }}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-control border pl-1.5 pr-3 text-12 font-medium backdrop-blur-md transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    spatialOpen
                      ? "border-inverse bg-inverse text-inverse-foreground shadow-sm"
                      : "border-border bg-card/85 text-card-foreground hover:border-control-outline hover:bg-card",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- Live miniature preview of selected 3D space scene */}
                  <img
                    src={`/images/home/space-${String(preferences.preset)}.webp`}
                    alt=""
                    aria-hidden="true"
                    className="h-5 w-7 rounded-sm object-cover"
                  />
                  <span>{zh ? "3D 空间" : "3D Space"}</span>
                </button>

                {active && (
                  <button
                    type="button"
                    data-testid="show-activity"
                    onClick={() => openActivity(true)}
                    aria-haspopup="dialog"
                    className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border bg-card/85 px-3 text-12 font-medium text-muted-foreground backdrop-blur-md transition-colors duration-fast hover:border-control-outline hover:bg-card hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ActivityIcon size={14} aria-hidden="true" />
                    <span>{zh ? "动态" : "Activity"}</span>
                    {totalActivityCount > 0 && (
                      <span className="rounded-pill bg-muted px-1.5 text-10 font-semibold text-card-foreground">
                        {totalActivityCount}
                      </span>
                    )}
                    {groups.some((g) => g.incomplete) && (
                      <span role="status" aria-label={zh ? "部分动态不可用" : "Partial results"} className="text-warning">
                        !
                      </span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  data-testid="space-settings"
                  aria-label={zh ? "视图偏好" : "View preferences"}
                  title={zh ? "视图偏好" : "View preferences"}
                  onClick={() => configure(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border bg-card/85 px-2.5 text-12 font-medium text-muted-foreground backdrop-blur-md transition-colors duration-fast hover:border-control-outline hover:bg-card hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span className="hidden sm:inline">{zh ? "偏好" : "View"}</span>
                </button>
              </div>
            </header>

            {layout.saveFailed && (
              <p
                role="status"
                className="rounded-control border border-border bg-muted/60 px-3 py-2 text-12 text-muted-foreground"
              >
                {zh
                  ? "已应用布局。浏览器未能保存全部更改，下次打开时可能需要重新设置。"
                  : "Layout applied. Your browser couldn't save all changes for next time."}
              </p>
            )}

            {/* Integrated Single-Row Glass Spotlight Stage (Position #1 + SOLE Brand CTA) */}
            <HomeSpotlightComposer
              zh={zh}
              orgId={orgId}
              userId={userId}
              value={value}
              onChange={(next) => {
                setDrafts((prev) => ({ ...prev, [scope]: next }));
                setBlocked(null);
              }}
              openDraft={openDraft}
              showExamples={recentWork && work.threads.status === "ready" && work.threads.items.length === 0}
              blockedHref={blocked?.scope === scope ? blocked.href : null}
            />
          </div>
        </section>

        {/* Layer 3 · Warm Zero-Inbox Action Required Strip (0 items = completely absent) */}
        {(recentWork || currentTasks) && (
          <HomeActionStrip
            projection={actionProjection}
            showTasks={currentTasks}
            zh={zh}
            onOpenAllActivity={active ? () => openActivity(true) : undefined}
          />
        )}

        {/* Layer 3.5 · On-Demand Pure 3D Spatial Campus Viewport (ZERO list-mode nesting) */}
        {spatialOpen && (
          <LiveSpatialViewport
            zone={zone}
            select={setZone}
            mode={mode}
            config={preferences}
            areas={areas}
            groups={active ? groups : null}
            onDraft={(prompt) => {
              const prefix = area
                ? zh
                  ? `在「${area.name}」中，${prompt}`
                  : `In ${area.name}: ${prompt}`
                : prompt;
              openDraft(value.trim() ? `${prefix}\n\n${value.trim()}` : prefix);
            }}
            zh={zh}
            onSettings={() => configure(true)}
            onMode={(m) => {
              layout.switchMode(m);
              setZone(-1);
            }}
            onClose={() => {
              setSpatialOpen(false);
              setZone(-1);
            }}
          />
        )}

        {/* Layer 4 · "Continue Your Work" 3-Column Visual Gallery + Neutral Segmented Filter */}
        {recentWork && (query || visibleRecords.length > 0 || sources.some((s) => s.status !== "ready")) && (
          <section data-testid="live-recent" className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-16 font-semibold tracking-tight text-background-foreground">
                  {zh ? "继续你的工作" : "Continue your work"}
                </h2>

                {/* Mobile search trigger stays cleanly tucked right beside the heading */}
                <div className="sm:hidden">
                  {!showSearchField && visibleRecords.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={zh ? "搜索最近工作" : "Search recent work"}
                      onClick={() => setSearchOpen(true)}
                      className="h-8 w-8 text-muted-foreground"
                    >
                      <Search size={14} aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 sm:ml-auto">
                {distinctCategories.length > 1 && (
                  <div
                    role="group"
                    aria-label={zh ? "按类型筛选" : "Filter by type"}
                    className="grid w-full grid-cols-4 gap-0.5 rounded-control bg-muted p-0.5 sm:inline-flex sm:w-auto"
                  >
                    {categoryLabels
                      .filter((c) => c.id === "all" || distinctCategories.includes(c.id))
                      .map((c) => {
                        const selected = activeCategory === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            data-testid={`recent-category-${c.id}`}
                            aria-pressed={selected}
                            onClick={() => {
                              setCategory(c.id);
                              expand(false);
                            }}
                            className={cn(
                              "h-7 rounded-control px-2.5 text-12 transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              selected
                                ? "bg-card font-semibold text-card-foreground shadow-sm dark:bg-popover dark:ring-1 dark:ring-border"
                                : "font-medium text-muted-foreground hover:text-card-foreground",
                            )}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                  </div>
                )}

                {showSearchField ? (
                  <label className="flex h-8 w-full min-w-0 items-center gap-1.5 rounded-control border border-border bg-card px-2.5 text-12 text-muted-foreground transition-colors duration-fast focus-within:border-control-outline sm:w-auto">
                    <Search size={13} aria-hidden="true" className="shrink-0" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      className="min-w-0 flex-1 rounded-control bg-transparent text-12 text-card-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-44"
                      aria-label={zh ? "筛选最近工作" : "Filter recent work"}
                      placeholder={zh ? "搜索标题或标签…" : "Search recent work…"}
                      value={search}
                      onChange={(e) => {
                        filter(e.target.value);
                        expand(false);
                      }}
                    />
                    <button
                      type="button"
                      aria-label={zh ? "清空筛选" : "Clear filter"}
                      onClick={() => {
                        filter("");
                        setSearchOpen(false);
                      }}
                      className="rounded-control p-0.5 text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </label>
                ) : (
                  visibleRecords.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid="toggle-recent-search"
                      onClick={() => setSearchOpen(true)}
                      className="hidden h-8 gap-1.5 px-2.5 text-12 text-muted-foreground sm:inline-flex"
                    >
                      <Search size={13} aria-hidden="true" />
                      <span>{zh ? "搜索" : "Search"}</span>
                    </Button>
                  )
                )}
              </div>
            </div>

            {sources.some((s) => s.status === "error") && (
              <p role="status" className="text-12 text-destructive">
                {zh
                  ? "部分最近工作加载失败，可从左侧导航直接进入对应模块。"
                  : "Some recent work is unavailable. Open its module directly from the sidebar."}
              </p>
            )}

            {results.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(() => {
                  const visibleSlice = expanded ? results : results.slice(0, DEFAULT_VISIBLE_WORK_COUNT);
                  const galleryArtworks = assignGalleryArtworks(visibleSlice.map((r) => r.visualSpec));
                  return visibleSlice.map((r, idx) => (
                    <React.Fragment key={r.id}>{r.renderCard(galleryArtworks[idx])}</React.Fragment>
                  ));
                })()}
              </div>
            ) : (
              <p className="text-13 text-muted-foreground">
                {sources.some((s) => s.status === "loading")
                  ? t("ui.loading")
                  : query
                    ? zh
                      ? "没有匹配的工作"
                      : "No matches"
                    : null}
              </p>
            )}

            {results.length > DEFAULT_VISIBLE_WORK_COUNT && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="toggle-expand-recent"
                  onClick={() => expand(!expanded)}
                  className="px-2 text-12 text-muted-foreground transition-colors duration-fast hover:text-card-foreground"
                >
                  {expanded
                    ? zh
                      ? "收起"
                      : "Show less"
                    : `${zh ? "展开全部" : "Show all"} (${String(results.length)})`}
                </Button>
              </div>
            )}
          </section>
        )}

        {/* Custom Organization Announcement (ONLY when org admin explicitly uploaded art or wrote custom copy) */}
        {customBanner && (
          <HomeBanner
            orgId={orgId}
            title={config.title}
            greeting={orgName}
            headline={config.bannerHeadline}
            tagline={config.bannerTagline}
            preset={config.bannerPreset}
            color={config.bannerColor}
            imageUrl={config.bannerImageUrl}
            showComposer={false}
          />
        )}

        {/* Recommended Organization AI Partners & Compact 3-Column Capabilities */}
        <AgentsStrip agents={config.recommendedAgents} />
        <CapabilityRecommendations items={config.recommendedCapabilities} />

        {/* Brand-New Empty Workspace Onboarding (0 records only; active users use left IconRail) */}
        {records.length === 0 && starterQuickActions.length > 0 && (
          <QuickActionsGrid actions={starterQuickActions} />
        )}

        <FeedbackRow />
      </div>

      {/* Right Slide-Over Activity Drawer (Radix Dialog, 100% Tailwind + shadcn, ZERO .wx-sheet) */}
      <Dialog open={active && activityOpen} onOpenChange={openActivity}>
        <DialogContent
          data-testid="activity-drawer"
          closeTestId="activity-drawer-close"
          className="fixed inset-y-0 left-auto right-0 top-0 flex h-dvh max-h-dvh w-full max-w-md translate-x-0 translate-y-0 flex-col gap-4 rounded-none border-y-0 border-l border-r-0 border-border bg-popover p-5 shadow-lg animate-wsx-panel-in motion-reduce:animate-none"
        >
          <DialogHeader className="border-b border-border-subtle pb-3 pr-8">
            <DialogTitle>{zh ? "全部动态" : "All activity"}</DialogTitle>
            <DialogDescription className="sr-only">
              {zh ? "查看待处理事项、团队频道与 AI 实时进展" : "View pending items, team activity, and AI updates"}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-hidden">
            <ActivityPanel
              groups={groups}
              source={{
                ...source,
                refresh: () => {
                  source.refresh();
                  center?.refresh();
                },
              }}
              zh={zh}
              showTasks={currentTasks}
              embedded
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Centered View Preferences Dialog (Radix Dialog, 100% Tailwind + shadcn, ZERO .wx-sheet) */}
      <Dialog open={settings} onOpenChange={configure}>
        <DialogContent
          data-testid="preferences-dialog"
          closeTestId="preferences-dialog-close"
          className="max-w-xl gap-5 overflow-y-auto p-6"
        >
          <DialogHeader>
            <DialogTitle>{zh ? "视图偏好" : "View preferences"}</DialogTitle>
            <DialogDescription>
              {zh
                ? "自定义工作台视角、3D 空间主题与本机显示选项。"
                : "Customize your workspace perspective, 3D scene theme, and local display options."}
            </DialogDescription>
          </DialogHeader>
          <LiveSpaces layout={layout} zh={zh} close={closeSettings} language={language} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
