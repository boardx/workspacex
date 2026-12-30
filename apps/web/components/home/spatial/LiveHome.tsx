"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Activity as ActivityIcon,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Brain,
  ChevronRight,
  CircleCheckBig,
  Compass,
  FileSearch,
  FolderOpen,
  MessageSquare,
  Mic,
  Presentation,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Video,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { FirstAiExamples } from "@/components/chat/first-ai-examples";
import { seedComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { isAidtProject } from "@/lib/project-aidt";
import { homeThemeStyle } from "@/lib/home-theme";
import type { HomeConfig } from "@/lib/live-home-config";
import { CONSULTING_ENTRY } from "@/lib/navigation";
import { useHomeTasks, useHomeWork, type Load, type HomeTasks } from "../use-home-work";
import { HomeBanner } from "../home-banner";
import { AgentsStrip, CapabilityRecommendations, FeedbackRow, QuickActionsGrid } from "../home-sections";
import { ChatCard, InterviewCard, ProjectCard, ResearchCard, SurveyCard, workLinks } from "../home-work-cards";
import "./header.css";
import "./map.css";
import "./home.css";
import "./dashboard.css";
import "./missions.css";
import { ActivityPanel } from "./Activity";
import { useHomeNotifications } from "@/lib/notifications/home-notifications";
import { arrangeRooms } from "./room-signals";
import { projectActivity } from "./activity-model";
import { useSpaceActivity } from "./use-space-activity";
import { taskFocusHref } from "@/lib/task-focus-href";
import { LiveMap } from "./LiveMap";
import { useRoomHistory } from "./use-room-history";
import { useLiveLayout } from "./use-live-layout";
import { LiveSpaces } from "./Spaces";
import { Sheet } from "./shared";
import { level } from "./mission";
import { MissionPanel, MissionStrip } from "./Missions";
import { useCollaboration } from "./use-collaboration";
import "./LiveHome.css";

type Props = {
  config: HomeConfig;
  customBanner?: boolean;
  orgId: string;
  userId: string;
  orgName: string;
  displayName: string | null;
};

function items<T>(load: Load<T[]>) {
  return load.status === "ready" ? load.items : [];
}

// Counts are for the home feed only. A missing source must not look like an empty room.
function workspaceFeed(work: ReturnType<typeof useHomeWork>, enabled: boolean, zh: boolean) {
  const projects = items(work.projects).map((p) => ({
    zone: p.kind === "workshop" || isAidtProject(p) ? 0 : 1,
    text: [p.name, ...p.tags, ...(p.collaborators ?? []).map((m) => m.displayName)].join(" "),
    id: "project:" + p.id,
    title: p.name,
    href: workLinks.project(p),
    card: <ProjectCard key={"project-" + p.id} project={p} />,
  }));
  const research = [
    ...items(work.research).map((r) => ({
      zone: 2,
      text: r.title,
      id: "research:" + r.sessionId,
      title: r.title,
      href: workLinks.research(r),
      card: <ResearchCard key={"study-" + r.sessionId} item={r} />,
    })),
    ...items(work.interviews).map((r) => ({
      zone: 2,
      text: r.name,
      id: "interview:" + r.interviewId,
      title: r.name,
      href: workLinks.interview(r),
      card: <InterviewCard key={"interview-" + r.interviewId} item={r} />,
    })),
    ...items(work.surveys).map((r) => ({
      zone: 2,
      text: r.title,
      id: "survey:" + r.id,
      title: r.title,
      href: workLinks.survey(r),
      card: <SurveyCard key={"survey-" + r.id} item={r} />,
    })),
  ];
  const threads = items(work.threads).map((t) => ({
    zone: -1,
    text: t.title,
    id: "thread:" + t.id,
    title: t.title,
    href: workLinks.thread(t),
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

function Draft({
  area,
  zh,
  value,
  onChange,
  showExamples,
  openDraft,
  blocked,
}: {
  area: string | undefined;
  zh: boolean;
  value: string;
  onChange: (value: string) => void;
  showExamples: boolean;
  openDraft: (prompt: string) => void;
  blocked: boolean;
}) {
  const label = zh ? "在 AI 对话中打开草稿" : "Open draft in AI chat";
  return (
    <div className="wx-composer">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          openDraft(value.trim());
        }}
      >
        <Sparkles size={19} />
        <input
          data-testid="live-input"
          aria-label={zh ? "AI 对话草稿" : "AI chat draft"}
          maxLength={1900}
          value={value}
          placeholder={
            zh
              ? area
                ? "写下你的问题，在个人对话中继续…"
                : "和 AI 一起工作，先写下你想做的事…"
              : "What would you like to work on with AI?"
          }
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="wx-context">
          <span>{zh ? "个人 AI 对话" : "Personal AI chat"}</span>
        </span>
        <button type="submit" className="wx-send" data-testid="live-draft" aria-label={label} title={label}>
          <ArrowRight size={18} />
        </button>
      </form>
      {showExamples && !value && !blocked && <FirstAiExamples home onChoose={openDraft} />}
      {blocked && (
        <p role="alert">
          {zh ? "已有未发送的草稿，已保留原文。" : "An existing draft was kept. "}
          <Link href="/chat" className="wx-link" prefetch={false}>
            {zh ? "查看草稿" : "View draft"}
          </Link>
        </p>
      )}
    </div>
  );
}

function SidePanel({
  tasks,
  showTasks,
  zone,
  zh,
  areas,
}: {
  tasks: Load<HomeTasks | null>;
  showTasks: boolean;
  zone: number;
  zh: boolean;
  areas: ReturnType<typeof workspaceFeed>["areas"];
}) {
  const { t } = useI18n();
  const mine = showTasks && tasks.status === "ready" ? tasks.items : null;
  const shortcuts = [
    ...areas.map((a) => ({ ...a, name: a.action })),
    { name: zh ? "智能协作白板" : "AI whiteboard", href: "/studio/board", Icon: Presentation },
    { name: zh ? "AI 转型项目大脑" : "Project brain", href: CONSULTING_ENTRY.href, Icon: Brain },
    { name: zh ? "用户访谈" : "Interviews", href: "/itv", Icon: Mic },
  ];
  const context =
    zone < 0
      ? [0, 4, 2]
      : [
          [3, 5],
          [4, 3],
          [5, 3],
        ][zone]!;
  const rows = mine?.mine.slice(0, 3) ?? [];
  return (
    <aside className="wx-tasks" data-testid={showTasks ? "home-current-tasks" : "room-tools"}>
      {showTasks && (
        <>
          <header>
            <h2>{t("ui.currentTasks")}</h2>
            <Link className="wx-text" href="/tasks" prefetch={false}>
              {zh ? "全部任务" : "All tasks"} <ChevronRight size={14} />
            </Link>
          </header>
          {rows.length === 0 && (
            <p className="wx-live-status" role="status">
              {tasks.status === "error"
                ? t("ui.tasksCouldNotBeLoaded")
                : tasks.status === "loading"
                  ? t("ui.loading")
                  : mine
                    ? t("ui.youHaveNoTasksToHandle")
                    : zh
                      ? "暂无任务预览，可前往全部任务查看。"
                      : "No preview available. Open All tasks to check."}
            </p>
          )}
          {rows.map((task) => (
            <Link className="wx-task" key={task.id} href={taskFocusHref(task.id)} prefetch={false}>
              <span className="wx-face">
                <CircleCheckBig size={18} />
              </span>
              <span className="wx-body">
                {task.dueAt && (
                  <small>
                    {zh ? "截止日期" : "Due"} {task.dueAt.slice(0, 10)}
                  </small>
                )}
                <strong>{task.title}</strong>
              </span>
              <ChevronRight size={16} />
            </Link>
          ))}
        </>
      )}
      {rows.length > 0 ? (
        <nav className="wx-live-tools" aria-label={zh ? "空间工具" : "Room tools"}>
          {context.map((i) => {
            const { href, name, Icon } = shortcuts[i]!;
            return (
              <Link key={href} href={href} className="wx-text" prefetch={false}>
                <Icon size={14} />
                {name}
              </Link>
            );
          })}
        </nav>
      ) : (
        <>
          <header>
            <h2>{zone < 0 ? (zh ? "开始工作" : "Get started") : zh ? "相关工具" : "Related tools"}</h2>
          </header>
          {context.map((i) => {
            const { href, name, Icon } = shortcuts[i]!;
            return (
              <Link key={href} href={href} className="wx-task" prefetch={false}>
                <span className="wx-face">
                  <Icon size={18} />
                </span>
                <span className="wx-body">
                  <strong>{name}</strong>
                </span>
                <ArrowUpRight size={16} />
              </Link>
            );
          })}
        </>
      )}
    </aside>
  );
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
  const [zone, setZone] = useState(-1);
  const [settings, configure] = useState(false);
  const [search, filter] = useState("");
  const [expanded, expand] = useState(false);
  const { areas, projects, research, threads } = workspaceFeed(work, recentWork, zh);
  const area = areas[zone];
  const overview = active && !area;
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
  const query = search.trim().toLowerCase();
  const results = records.filter((r) => (!area || zone === r.zone) && r.text.toLowerCase().includes(query));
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
    filter("");
    expand(false);
  }
  const close = () => configure(false);

  return (
    <div data-testid="home-screen" style={homeThemeStyle(config.themeColors)}>
      <div className="wx-home wx-live">
        <div className="wx-main">
          <div className="wx-welcome">
            <div className="nx-greeting">
              <p>{orgName}</p>
              <h1>
                <span>{displayName ? t("home.greeting", { name: displayName }) : t("ui.welcomeBack")}</span>
                <Sun className="wx-sun" size={23} />
              </h1>
            </div>
            <div className="wx-actions nx-actions">
              {!preferences.quiet && (
                <>
                  <Link className="wx-quick" data-testid="start-chat" href="/workspace/messages" prefetch={false}>
                    <MessageSquare size={16} />
                    {zh ? "团队消息" : "Messages"}
                  </Link>
                  <Link className="wx-quick" data-testid="start-meet" href="/workspace/meetings" prefetch={false}>
                    <Video size={17} />
                    {zh ? "视频会议" : "Meetings"}
                  </Link>
                  <Link
                    className="wx-quick"
                    aria-label={zh ? "通知中心" : "Notifications"}
                    title={zh ? "通知中心" : "Notifications"}
                    data-testid="inbox"
                    href="/inbox"
                    prefetch={false}
                  >
                    <Bell size={16} />
                  </Link>
                </>
              )}
              {overview && (
                <button
                  type="button"
                  className="wx-quick wx-open-feed"
                  data-testid="show-activity"
                  onClick={() => openActivity(true)}
                  aria-haspopup="dialog"
                >
                  <ActivityIcon size={16} />
                  {zh ? "全部动态" : "Activity"}
                  {groups.some((g) => g.incomplete) && (
                    <span role="status" aria-label={zh ? "部分动态不可用" : "Partial results"}>
                      !
                    </span>
                  )}
                </button>
              )}
              <button className="wx-quick" data-testid="space-settings" onClick={() => configure(true)}>
                <SlidersHorizontal size={16} />
                {zh ? "配置空间" : "Customize"}
              </button>
            </div>
          </div>
          {layout.saveFailed && (
            <p className="wx-live-status" role="status">
              {zh
                ? "已应用布局。浏览器未能保存全部更改，下次打开时可能需要重新设置。"
                : "Layout applied. Your browser couldn't save all changes for next time."}
            </p>
          )}
          <div className={overview ? "wx-pair wx-scene" : "wx-pair"}>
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
              <Draft
                showExamples={recentWork && !area && work.threads.status === "ready" && work.threads.items.length === 0}
                area={area?.name}
                zh={zh}
                value={value}
                onChange={(next) => {
                  setDrafts((prev) => ({ ...prev, [scope]: next }));
                  setBlocked(null);
                }}
                openDraft={openDraft}
                blocked={blocked === scope}
              />
            </div>
            {!overview && (
              <div className="nx-side">
                <SidePanel tasks={tasks} showTasks={currentTasks} zone={zone} zh={zh} areas={areas} />
                {practice && <MissionStrip session={training} practice={zh ? "zh" : "en"} />}
              </div>
            )}
          </div>
        </div>
        {overview && activityOpen && (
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
          <Sheet title={zh ? "配置空间" : "Customize workspace"} close={close}>
            <LiveSpaces layout={layout} zh={zh} close={close} />
          </Sheet>
        )}
        {practice && <MissionPanel session={training} practice route={(href) => router.push(href)} />}
      </div>
      <div className="wx-live-below flex min-w-0 flex-col gap-7">
        {recentWork && (query || results.length > 0 || sources.some((s) => s.status !== "ready")) && (
          <section data-testid="live-recent" className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-18 font-semibold text-card-foreground">
                {area ? (zh ? "房间里的工作" : "In this room") : zh ? "继续你的工作" : "Continue your work"}
              </h2>
              <label className="flex min-w-0 items-center gap-2 rounded-control border border-border px-3 py-2 text-12 text-muted-foreground focus-within:border-primary">
                <Search size={15} />
                <input
                  type="search"
                  className="min-w-0 bg-transparent text-card-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={zh ? "筛选最近工作" : "Filter recent work"}
                  placeholder={zh ? "筛选最近工作" : "Filter recent work"}
                  value={search}
                  onChange={(e) => {
                    filter(e.target.value);
                    expand(false);
                  }}
                />
              </label>
            </div>
            {sources.some((s) => s.status === "error") && (
              <p role="status" className="text-13 text-destructive">
                {zh
                  ? "部分最近工作加载失败，可从对应空间直接进入。"
                  : "Some recent work is unavailable. Open its room directly."}
              </p>
            )}
            {results.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
              <div className="flex gap-4 text-13 text-primary">
                {area && <button onClick={() => select(-1)}>{zh ? "所有空间" : "All rooms"}</button>}
                {results.length > 4 && (
                  <button onClick={() => expand(!expanded)}>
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
        <QuickActionsGrid actions={config.quickActions} />
        <AgentsStrip agents={config.recommendedAgents} />
        <CapabilityRecommendations items={config.recommendedCapabilities} />
        <FeedbackRow />
      </div>
    </div>
  );
}
