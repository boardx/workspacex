"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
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
import { ChatCard, InterviewCard, ProjectCard, ResearchCard, SurveyCard } from "../home-work-cards";
import "./header.css";
import "./map.css";
import "./home.css";
import "./dashboard.css";
import "./missions.css";
import { LiveMap } from "./LiveMap";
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
    card: <ProjectCard key={"project-" + p.id} project={p} />,
  }));
  const research = [
    ...items(work.research).map((r) => ({
      zone: 2,
      text: r.title,
      card: <ResearchCard key={"study-" + r.sessionId} item={r} />,
    })),
    ...items(work.interviews).map((r) => ({
      zone: 2,
      text: r.name,
      card: <InterviewCard key={"interview-" + r.interviewId} item={r} />,
    })),
    ...items(work.surveys).map((r) => ({
      zone: 2,
      text: r.title,
      card: <SurveyCard key={"survey-" + r.id} item={r} />,
    })),
  ];
  const threads = items(work.threads).map((t) => ({
    zone: -1,
    text: t.title,
    card: <ChatCard key={"thread-" + t.id} thread={t} />,
  }));
  const areas = [
    { name: zh ? "设计工作坊" : "Workshops", href: "/aidt/studio", Icon: Compass, sources: [work.projects] },
    { name: zh ? "团队项目" : "Projects", href: "/projects", Icon: FolderOpen, sources: [work.projects] },
    {
      name: zh ? "研究与访谈" : "Research",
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
  orgId,
  userId,
  area,
  zh,
  scope,
  showExamples,
}: {
  orgId: string;
  userId: string;
  area: string | undefined;
  zh: boolean;
  scope: string;
  showExamples: boolean;
}) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [blocked, setBlocked] = useState<string | null>(null);
  const value = drafts[scope] ?? "";
  const label = zh ? "在 AI 对话中打开草稿" : "Open draft in AI chat";
  function openDraft(prompt: string) {
    if (prompt) {
      const text = area ? (zh ? "在「" + area + "」中，" + prompt : "In " + area + ": " + prompt) : prompt;
      if (!seedComposerDraft({ orgId, userId, projectId: null, threadId: null }, text)) {
        setBlocked(scope);
        return;
      }
    }
    router.push("/chat");
  }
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
                ? "围绕" + area + "，和 AI 起草下一步…"
                : "和 AI 一起工作，先写下你想做的事…"
              : "What would you like to work on with AI?"
          }
          onChange={(e) => {
            setDrafts({ ...drafts, [scope]: e.target.value });
            setBlocked(null);
          }}
        />
        <span className="wx-context">
          <span>{area ?? (zh ? "AI 对话" : "AI chat")}</span>
        </span>
        <button type="submit" className="wx-send" data-testid="live-draft" aria-label={label} title={label}>
          <ArrowRight size={18} />
        </button>
      </form>
      {showExamples && !value && blocked !== scope && <FirstAiExamples home onChoose={openDraft} />}
      {blocked === scope && (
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
    ...areas,
    { name: zh ? "智能协作白板" : "AI whiteboard", href: "/studio/board", Icon: Presentation },
    { name: zh ? "AI 转型项目大脑" : "Project brain", href: CONSULTING_ENTRY.href, Icon: Brain },
    { name: zh ? "用户访谈" : "Interviews", href: "/itv", Icon: Mic },
  ];
  const context =
    zone < 0
      ? [0, 4, 2]
      : [
          [0, 3, 5],
          [1, 4, 3],
          [2, 5, 3],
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
            <Link className="wx-task" key={task.id} href="/tasks" prefetch={false}>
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
            <h2>{areas[zone]?.name ?? (zh ? "开始工作" : "Get started")}</h2>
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
  const [zone, setZone] = useState(-1);
  const [settings, configure] = useState(false);
  const [search, filter] = useState("");
  const [expanded, expand] = useState(false);
  const { areas, projects, research, threads } = workspaceFeed(work, recentWork, zh);
  const area = areas[zone];
  const sources = area?.sources ?? Object.values(work);
  const records = mode === "personal" ? [...threads, ...research, ...projects] : [...projects, ...research, ...threads];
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
              <button className="wx-quick" data-testid="space-settings" onClick={() => configure(true)}>
                <SlidersHorizontal size={16} />
                {zh ? "配置空间" : "Customize"}
              </button>
            </div>
          </div>
          <div className="wx-pair">
            <div className={"wx-suite nx-look-" + preferences.preset}>
              <LiveMap
                zone={zone}
                select={select}
                mode={mode}
                config={preferences}
                areas={areas}
                zh={zh}
                onSettings={() => configure(true)}
                onMode={(m) => {
                  layout.switchMode(m);
                  select(-1);
                }}
                stage={practice ? level(training.mission) : 0}
              />
              <Draft
                showExamples={recentWork && !preferences.quiet && !area && work.threads.status === "ready" && work.threads.items.length === 0}
                orgId={orgId} userId={userId} area={area?.name} zh={zh} scope={mode + "/" + zone} />
            </div>
            <div className="nx-side">
              {practice && <MissionStrip session={training} practice={zh ? "zh" : "en"} />}
              <SidePanel tasks={tasks} showTasks={currentTasks} zone={zone} zh={zh} areas={areas} />
            </div>
          </div>
        </div>
        {settings && (
          <Sheet title={zh ? "配置空间" : "Customize workspace"} close={close}>
            <LiveSpaces layout={layout} zh={zh} close={close} />
          </Sheet>
        )}
        {practice && <MissionPanel session={training} practice route={(href) => router.push(href)} />}
      </div>
      <div className="wx-live-below flex min-w-0 flex-col gap-7">
        {recentWork && (
          <section data-testid="live-recent" className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-18 font-semibold text-card-foreground">
                {area?.name ?? (zh ? "继续你的工作" : "Continue your work")}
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
                {(expanded ? results : results.slice(0, 4)).map((r) => r.card)}
              </div>
            ) : (
              <p className="text-13 text-muted-foreground">
                {sources.some((s) => s.status === "loading")
                  ? t("ui.loading")
                  : query
                    ? zh
                      ? "没有匹配的工作"
                      : "No matches"
                    : zh
                      ? "打开空间开始工作，最近的记录会显示在这里。"
                      : "Open a room to get started. Your recent work will appear here."}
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
