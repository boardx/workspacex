"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Activity as ActivityIcon,
  Box,
  ChevronDown,
  Compass,
  FileSearch,
  FolderOpen,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { seedComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { isAidtProject } from "@/lib/project-aidt";
import { homeThemeStyle } from "@/lib/home-theme";
import type { HomeConfig } from "@/lib/live-home-config";
import { cn } from "@/lib/utils";
import { useHomeTasks, useHomeWork, type Load } from "../use-home-work";
import { HomeBanner } from "../home-banner";
import { AgentsStrip, CapabilityRecommendations, FeedbackRow, QuickActionsGrid } from "../home-sections";
import { ChatCard, InterviewCard, ProjectCard, ResearchCard, SurveyCard, workLinks } from "../home-work-cards";
import "./header.css";
import "./map.css";
import "./home.css";
import "./missions.css";
import "./LiveHome.css";
import { ActivityPanel } from "./Activity";
import { useHomeNotifications } from "@/lib/notifications/home-notifications";
import { arrangeRooms } from "./room-signals";
import { projectActivity } from "./activity-model";
import { useSpaceActivity } from "./use-space-activity";
import { LiveMap } from "./LiveMap";
import { useRoomHistory } from "./use-room-history";
import { useLiveLayout } from "./use-live-layout";
import { LiveSpaces } from "./Spaces";
import { Sheet } from "./shared";
import { level } from "./mission";
import { MissionPanel, MissionStrip } from "./Missions";
import { useCollaboration } from "./use-collaboration";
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
  orgId: string;
  userId: string;
  orgName: string;
  displayName: string | null;
};

type WorkCategory = "all" | "chat" | "project" | "research";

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
    card: <ProjectCard key={"project-" + p.id} project={p} />,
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
      card: <ResearchCard key={"study-" + r.sessionId} item={r} />,
    })),
    ...rawInterviews.map((r) => ({
      zone: 2,
      category: "research" as const,
      text: r.name,
      id: "interview:" + r.interviewId,
      title: r.name,
      href: workLinks.interview(r),
      stalePlaceholder: false,
      card: <InterviewCard key={"interview-" + r.interviewId} item={r} />,
    })),
    ...rawSurveys.map((r) => ({
      zone: 2,
      category: "research" as const,
      text: r.title,
      id: "survey:" + r.id,
      title: r.title,
      href: workLinks.survey(r),
      stalePlaceholder: false,
      card: <SurveyCard key={"survey-" + r.id} item={r} />,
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
    card: <ChatCard key={"thread-" + t.id} thread={t} />,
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

export function LiveHome({ config, orgId, userId, orgName, displayName, customBanner }: Props) {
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
  const [category, setCategory] = useState<WorkCategory>("all");
  const [expanded, expand] = useState(false);

  const { areas, projects, research, threads } = workspaceFeed(work, recentWork, zh);
  const area = areas[zone];
  const sources = area?.sources ?? Object.values(work);
  const records = mode === "personal" ? [...threads, ...research, ...projects] : [...projects, ...research, ...threads];
  const history = useRoomHistory(orgId, userId, recentWork ? records : [], zone);
  const scope = JSON.stringify([orgId, userId, mode, zone]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const value = drafts[scope] ?? "";
  const [blocked, setBlocked] = useState<string | null>(null);

  function openDraft(prompt: string) {
    if (prompt) {
      const text = area ? (zh ? "在「" + area.name + "」中，" + prompt : "In " + area.name + ": " + prompt) : prompt;
      if (!seedComposerDraft({ orgId, userId, projectId: null, threadId: null }, text)) {
        setBlocked(scope);
        return;
      }
    }
    router.push("/chat");
  }

  // Unified Zero-Inbox Action Required projection & cross-section deduplication set
  const actionProjection = buildActionRequiredProjection({
    groups: active ? groups : null,
    threads: work.threads,
    tasks,
    showRecent: recentWork,
    showTasks: currentTasks,
    zh,
  });

  const query = search.trim().toLowerCase();
  const zoneScopedRecords = records.filter((r) => {
    if (area && zone !== r.zone) return false;
    if (!query && r.stalePlaceholder) return false;
    if (!query && !expanded && actionProjection.deduplicatedHrefs.has(r.href)) return false;
    return true;
  });

  const distinctCategories = Array.from(new Set(zoneScopedRecords.map((r) => r.category)));
  const activeCategory: WorkCategory =
    category !== "all" && !distinctCategories.includes(category) ? "all" : category;

  const results = zoneScopedRecords.filter((r) => {
    if (!area && activeCategory !== "all" && r.category !== activeCategory) return false;
    if (query && !r.text.toLowerCase().includes(query)) return false;
    return true;
  });

  const training = useCollaboration(
    zone,
    zone,
    () => {},
    () => {},
  );
  const practice = preferences.showGame;

  function select(index: number) {
    if (zone === index) return;
    setZone(index);
    setCategory("all");
    filter("");
    expand(false);
  }
  const close = () => configure(false);

  const totalActivityCount = active ? groups.reduce((acc, g) => acc + g.entries.length, 0) : 0;
  const showOrgCaption = shouldShowOrgEyebrow(orgName, displayName);
  const showSearchField = searchOpen || Boolean(query) || zoneScopedRecords.length > 4;

  const categoryLabels: ReadonlyArray<{ id: WorkCategory; label: string }> = [
    { id: "all", label: zh ? "全部" : "All" },
    { id: "chat", label: zh ? "对话" : "Chats" },
    { id: "project", label: zh ? "项目" : "Projects" },
    { id: "research", label: zh ? "研究" : "Research" },
  ];

  return (
    <div data-testid="home-screen" style={homeThemeStyle(config.themeColors)} className="w-full min-w-0">
      <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6 px-4 pt-6 pb-20 sm:px-8 lg:pt-8">
        {/* R1: Calm Single-Row Greeting + Quiet Auxiliary Controls (<= 3 low-noise pills) */}
        <header className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            {showOrgCaption && (
              <p className="truncate text-12 font-medium text-muted-foreground">{orgName}</p>
            )}
            <h1
              data-testid="home-greeting"
              className="min-w-0 break-words text-24 font-semibold tracking-tight text-background-foreground sm:text-30"
            >
              {displayName ? t("home.greeting", { name: displayName }) : t("ui.welcomeBack")}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="toggle-3d-space"
              aria-pressed={spatialOpen}
              onClick={() => setSpatialOpen((prev) => !prev)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-pill border px-3 text-12 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                spatialOpen
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-card text-muted-foreground hover:border-control-outline hover:bg-muted/50 hover:text-card-foreground",
              )}
            >
              <Box size={14} aria-hidden="true" />
              <span>{zh ? "3D 空间" : "3D Space"}</span>
            </button>

            {active && (
              <button
                type="button"
                data-testid="show-activity"
                onClick={() => openActivity(true)}
                aria-haspopup="dialog"
                className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-border bg-card px-3 text-12 font-medium text-muted-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted/50 hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-border bg-card px-2.5 text-12 font-medium text-muted-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted/50 hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span className="hidden sm:inline">{zh ? "偏好" : "View"}</span>
            </button>
          </div>
        </header>

        {layout.saveFailed && (
          <p
            role="status"
            className="rounded-control border border-border bg-muted/50 px-3 py-2 text-12 text-muted-foreground"
          >
            {zh
              ? "已应用布局。浏览器未能保存全部更改，下次打开时可能需要重新设置。"
              : "Layout applied. Your browser couldn't save all changes for next time."}
          </p>
        )}

        {/* R2: Position #1 Hero — Unified Spotlight AI Command Composer (< 180px from top) */}
        <HomeSpotlightComposer
          zh={zh}
          value={value}
          onChange={(next) => {
            setDrafts((prev) => ({ ...prev, [scope]: next }));
            setBlocked(null);
          }}
          openDraft={openDraft}
          onAssistDraft={(prompt) => openDraft(value.trim() ? prompt + "\n\n" + value : prompt)}
          showExamples={recentWork && !area && work.threads.status === "ready" && work.threads.items.length === 0}
          blocked={blocked === scope}
          zone={zone}
          onSelectZone={select}
          areas={areas}
          showSignalCounts={preferences.signals}
          history={history}
        />

        {/* R4: Position #2 — Zero-Inbox "Action Required" Strip (0 items = completely hidden; strict deduplication) */}
        {(recentWork || currentTasks) && (
          <HomeActionStrip
            projection={actionProjection}
            showTasks={currentTasks}
            zh={zh}
            onOpenAllActivity={active ? () => openActivity(true) : undefined}
          />
        )}

        {/* R3 (Option A): On-Demand 3D Spatial Campus Drawer (unmounted by default for instant calm focus) */}
        {spatialOpen && (
          <section
            data-testid="spatial-campus-panel"
            aria-label={zh ? "三维团队空间" : "3D Team Space"}
            className="flex flex-col gap-2 rounded-container border border-border bg-card p-3 shadow-sm"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-12 font-medium text-muted-foreground">
                {zh ? "三维团队空间画布" : "3D Spatial Workspace"}
              </span>
              <button
                type="button"
                onClick={() => setSpatialOpen(false)}
                className="inline-flex h-7 items-center gap-1 rounded-pill px-2 text-12 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X size={13} aria-hidden="true" />
                <span>{zh ? "收起" : "Close"}</span>
              </button>
            </div>
            <div className="wx-home wx-live">
              <div className={"wx-suite nx-look-" + preferences.preset}>
                <LiveMap
                zone={zone}
                select={select}
                mode={mode}
                config={preferences}
                areas={areas}
                groups={active ? groups : null}
                history={history}
                onDraft={(prompt) => openDraft(value.trim() ? prompt + "\n\n" + value : prompt)}
                viewKey={"wsx.home.list.v1:" + JSON.stringify([orgId, userId])}
                zh={zh}
                onSettings={() => configure(true)}
                onMode={(m) => {
                  layout.switchMode(m);
                  select(-1);
                }}
                  stage={practice ? level(training.mission) : 0}
                />
              </div>
            </div>
          </section>
        )}

        {/* R5 & R6: High Signal-to-Noise "Continue Your Work" (2x2 Balanced Bento Grid + Progressive Disclosure Filter) */}
        {recentWork && (query || zoneScopedRecords.length > 0 || sources.some((s) => s.status !== "ready")) && (
          <section data-testid="live-recent" className="flex min-w-0 flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-16 font-semibold tracking-tight text-card-foreground">
                  {area ? (zh ? `「${area.name}」最近工作` : `Recent in ${area.name}`) : zh ? "继续你的工作" : "Continue your work"}
                </h2>

                {!area && distinctCategories.length > 1 && (
                  <div
                    role="group"
                    aria-label={zh ? "按类型筛选" : "Filter by type"}
                    className="flex flex-wrap items-center gap-1"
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
                              "rounded-pill px-2.5 py-0.5 text-11 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              selected
                                ? "bg-secondary text-secondary-foreground"
                                : "text-muted-foreground hover:bg-muted/60 hover:text-card-foreground",
                            )}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              {showSearchField ? (
                <label className="flex h-8 min-w-0 items-center gap-1.5 rounded-pill border border-border bg-card px-3 text-12 text-muted-foreground transition-colors duration-fast focus-within:border-control-outline">
                  <Search size={13} aria-hidden="true" className="shrink-0" />
                  <input
                    type="search"
                    className="w-36 min-w-0 bg-transparent text-12 text-card-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-44"
                    aria-label={zh ? "筛选最近工作" : "Filter recent work"}
                    placeholder={zh ? "筛选最近工作…" : "Filter recent work…"}
                    value={search}
                    onChange={(e) => {
                      filter(e.target.value);
                      expand(false);
                    }}
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label={zh ? "清空筛选" : "Clear filter"}
                      onClick={() => filter("")}
                      className="rounded-pill p-0.5 text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </label>
              ) : (
                zoneScopedRecords.length > 1 && (
                  <button
                    type="button"
                    data-testid="toggle-recent-search"
                    onClick={() => setSearchOpen(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-pill px-2.5 text-12 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Search size={13} aria-hidden="true" />
                    <span>{zh ? "筛选" : "Filter"}</span>
                  </button>
                )
              )}
            </div>

            {sources.some((s) => s.status === "error") && (
              <p role="status" className="text-12 text-destructive">
                {zh
                  ? "部分最近工作加载失败，可从左侧导航直接进入对应模块。"
                  : "Some recent work is unavailable. Open its module directly from the sidebar."}
              </p>
            )}

            {results.length > 0 ? (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {(expanded ? results : results.slice(0, 4)).map((r) => (
                  <div
                    className="contents"
                    key={r.id}
                    onClickCapture={(e) => {
                      if (e.target instanceof Element && e.target.closest("a[href]")) history.remember(r.id);
                    }}
                  >
                    {r.card}
                  </div>
                ))}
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

            {(results.length > 4 || area) && (
              <div className="flex items-center gap-4 text-12 font-medium text-brand-ink">
                {area && (
                  <button
                    type="button"
                    onClick={() => select(-1)}
                    className="rounded-control transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {zh ? "查看所有空间" : "All areas"}
                  </button>
                )}
                {results.length > 4 && (
                  <button
                    type="button"
                    onClick={() => expand(!expanded)}
                    className="rounded-control transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {expanded
                      ? zh
                        ? "收起"
                        : "Show less"
                      : (zh ? "展开全部" : "Show all") + " (" + results.length + ")"}
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {/* Custom Organization Banner (only when org admin explicitly configured non-default banner) */}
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

        {/* Recommended Organization AI Partners & Capabilities */}
        <AgentsStrip agents={config.recommendedAgents} />
        <CapabilityRecommendations items={config.recommendedCapabilities} />

        {/* R6: Progressive Disclosure for QuickActionsGrid — open for brand-new users, quietly folded for active users */}
        {config.quickActions.some((a) => a.enabled) &&
          (records.length === 0 ? (
            <QuickActionsGrid actions={config.quickActions} />
          ) : (
            <details
              data-testid="home-more-tools-disclosure"
              className="group rounded-container border border-border-subtle bg-card/50 px-4 py-3"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-13 font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span>{zh ? "浏览更多工作台工具" : "Browse more workspace tools"}</span>
                <ChevronDown
                  size={15}
                  aria-hidden="true"
                  className="shrink-0 transition-transform duration-fast group-open:rotate-180"
                />
              </summary>
              <div className="pt-3.5">
                <QuickActionsGrid actions={config.quickActions} />
              </div>
            </details>
          ))}

        <FeedbackRow />
      </div>

      {/* Drawers & Modals (Activity Feed, View Preferences, Practice Mission) */}
      {active && activityOpen && (
        <Sheet title={zh ? "全部动态" : "All activity"} close={() => openActivity(false)}>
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
          />
          {practice && <MissionStrip session={training} practice={zh ? "zh" : "en"} />}
        </Sheet>
      )}

      {settings && (
        <Sheet title={zh ? "视图偏好" : "View preferences"} close={close}>
          <LiveSpaces layout={layout} zh={zh} close={close} />
        </Sheet>
      )}

      {practice && <MissionPanel session={training} practice route={(href) => router.push(href)} />}
    </div>
  );
}
