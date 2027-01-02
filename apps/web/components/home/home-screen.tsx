"use client";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import { describeHomeConfigFailure } from "@/lib/home-config-failure";
import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { AlertCircle, CalendarClock } from "lucide-react";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { getHomeConfig, type HomeConfig } from "@/lib/live-home-config";
import { homeThemeStyle } from "@/lib/home-theme";
import { cn } from "@/lib/utils";
import { DevelopmentStart } from "./development-start";
import { hasCustomOrgBanner } from "./spatial/home-usability-model";
import { SubscriptionReminder } from "./subscription-reminder";
import { HomeBanner } from "./home-banner";
import { enabledQuickActions, selectPrimaryHomeAction } from "./home-primary-work";
import { useHomeTasks, useHomeWork } from "./use-home-work";
import {
  AgentsStrip,
  CapabilityRecommendations,
  CollaborationQuickEntries,
  CurrentTasksSection,
  FeedbackRow,
  QuickActionsGrid,
  RecentWorkSection,
} from "./home-sections";

/**
 * 组织首页 —— 登录后的第一落点（束: home，导航项见 `lib/navigation.ts` 的 `key: "home"`）。
 *
 * 配置（横幅/入口/推荐数字人与 Skill/板块开关）来自组织后台 `/org-admin/home-config`；
 * 「继续你的工作」「当前任务」是每个用户自己的真实数据，不是组织级配置，也不编样例。
 * 各类数据各自独立请求、独立降级（见 `use-home-work.ts`）。
 */
type ConfigState =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; config: HomeConfig };

/**
 * 首页的整页视图：给定一份配置就渲染成员看到的样子。首页（`HomeScreen`）与后台配置屏的
 * 「预览」标签共用它——预览喂的是表单里未保存的配置，所以预览即所见，不存在第二份布局。
 * `orgId` 为空时不拉个人数据（只画配置部分）。
 */
export function HomeView({
  config: c,
  orgId,
  displayName,
  useDefaultBannerCopy = false,
}: {
  config: HomeConfig;
  orgId: string | null;
  displayName: string | null;
  useDefaultBannerCopy?: boolean;
}): JSX.Element {
  const { t, locale } = useI18n();
  const [hasSkillError, setHasSkillError] = React.useState(false);
  const showRecent = c.sections.recentWork;
  const showTasks = c.sections.currentTasks;

  // 项目列表同时喂「继续你的工作」与「当前任务」，任一栏开着就要拉；`orgId === null` 时不请求个人数据。
  const work = useHomeWork(orgId, showRecent || showTasks);
  const tasks = useHomeTasks(work.projects, showTasks && orgId !== null);

  const greeting = displayName ? t("home.greeting", { name: displayName }) : t("ui.welcomeBack");
  const primaryAction = selectPrimaryHomeAction({
    orgId,
    showRecent,
    research: work.research,
    quickActions: c.quickActions,
  });
  const headerQuickActions = enabledQuickActions(c.quickActions).slice(0, 3);

  const hasRecentWork =
    showRecent &&
    [work.threads, work.projects, work.research, work.interviews, work.surveys].some(
      (load) => load?.status === "ready" && load.items.length > 0,
    );

  const workAndShortcutSections = hasRecentWork
    ? [
        { key: "recent", content: showRecent ? <RecentWorkSection work={work} /> : null },
        { key: "collab", content: <CollaborationQuickEntries actions={c.quickActions} /> },
        { key: "quick", content: <QuickActionsGrid actions={c.quickActions} /> },
      ]
    : [
        { key: "collab", content: <CollaborationQuickEntries actions={c.quickActions} /> },
        { key: "quick", content: <QuickActionsGrid actions={c.quickActions} /> },
        { key: "recent", content: showRecent ? <RecentWorkSection work={work} /> : null },
      ];

  return (
    <div
      className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-7 px-4 py-6 sm:px-8 lg:px-10 lg:py-8"
      style={homeThemeStyle(c.themeColors)}
      data-testid="home-screen"
    >
      {/* 顶栏问候与按组织配置顺序露出的前三个快捷入口（对照 Organization.png 视觉层级） */}
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h1
          data-testid="home-greeting"
          className="min-w-0 break-words text-24 font-semibold tracking-tight text-background-foreground sm:text-30"
        >
          {greeting}
        </h1>
        {headerQuickActions.length > 0 || orgId !== null ? (
          <div className="flex flex-wrap items-center gap-2" data-testid="home-header-actions">
            {orgId !== null ? (
              <Button asChild variant="outline" size="md" className="border-control-outline">
                <Link href="/brain?tab=my-projects&brief=1" data-testid="home-prepare-weekly-btn">
                  <CalendarClock aria-hidden="true" className="h-4 w-4 text-brand-ink" />
                  <span>{locale === "zh-CN" ? "准备周会" : "Prepare Weekly"}</span>
                </Link>
              </Button>
            ) : null}
            {headerQuickActions.map(({ key, item }) => {
              const Icon = item.icon;
              return (
                <Button key={key} asChild variant="outline" size="md" className="border-control-outline">
                  <Link href={item.href} data-testid={`home-header-action-${key}`}>
                    <Icon aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                    <span>{navigationLabel(item.key, item.label, t)}</span>
                  </Link>
                </Button>
              );
            })}
          </div>
        ) : null}
      </header>

      {/* 首屏：宽屏左 2/3 当前工作与组织身份 + 右 1/3 当前任务；窄屏按阅读顺序单列；任务关闭时主区铺满 */}
      <div
        data-testid="home-hero-grid"
        className={cn(
          "grid min-w-0 grid-cols-1 gap-6",
          showTasks && "lg:grid-cols-12 lg:items-stretch",
        )}
      >
        <div className={cn("min-w-0", showTasks && "lg:col-span-8")}>
          <HomeBanner
            orgId={orgId}
            title={c.title}
            orgTagline={c.tagline}
            greeting={greeting}
            hideGreeting
            headline={useDefaultBannerCopy ? t("home.defaultBannerHeadline") : c.bannerHeadline}
            tagline={useDefaultBannerCopy ? t("home.defaultBannerTagline") : c.bannerTagline}
            preset={c.bannerPreset}
            color={c.bannerColor}
            imageUrl={c.bannerImageUrl}
            primaryAction={primaryAction}
            suppressBrandAction={hasSkillError}
            className="h-full"
          />
        </div>
        {showTasks ? (
          <div className="min-w-0 lg:col-span-4">
            <CurrentTasksSection tasks={tasks} projects={work.projects} orgId={orgId} className="h-full" />
          </div>
        ) : null}
      </div>

      {workAndShortcutSections.map(({ key, content }) => (
        <React.Fragment key={key}>{content}</React.Fragment>
      ))}
      <AgentsStrip agents={c.recommendedAgents} />
      <CapabilityRecommendations items={c.recommendedCapabilities} onErrorChange={setHasSkillError} />
      <FeedbackRow />
    </div>
  );
}

const LiveHome = dynamic(() => import("./spatial/LiveHome").then((m) => m.LiveHome), { ssr: false });

type ScreenProps = { personalPricingEnabled?: boolean; experience?: string | undefined; language?: React.ReactNode };

// Only changes the layout. Authorization, organization checks and preview gates stay in their respective owners.
export function spatialHomeEnabled(origin: string, experience?: string): boolean {
  if (origin === "https://devapp.boardx.us") return experience !== "classic";
  return process.env.NODE_ENV !== "production" && experience === "workspace";
}

export function HomeScreen(props: ScreenProps = {}): JSX.Element {
  const { identity, session } = useSession();
  const orgId = identity?.org.id ?? null;
  const userId = session?.currentOrgId === orgId ? session.userId : null;
  return <ConfiguredHome key={JSON.stringify([orgId, userId])} {...props} orgId={orgId}
    userId={userId} orgName={identity?.org.name ?? ""} displayName={identity?.displayName ?? null} />;
}

function ConfiguredHome({ personalPricingEnabled = false, experience, language, orgId, userId, orgName, displayName }: ScreenProps & {
  orgId: string | null; userId: string | null; orgName: string; displayName: string | null;
}): JSX.Element {
  const { t, locale } = useI18n();
  const [origin, setOrigin] = React.useState("");
  React.useEffect(() => setOrigin(window.location.origin), []);

  const [state, setState] = React.useState<ConfigState>({ status: "loading" });
  React.useEffect(() => {
    setState({ status: "loading" });
    if (orgId === null) return;
    let cancelled = false;
    getHomeConfig(orgId)
      .then((config) => {
        if (!cancelled) setState({ status: "ready", config });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: "error", error });
      });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (state.status === "loading") {
    return (
      <div
        className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-8 lg:px-10 lg:py-8"
        data-testid="loading"
      >
        <p className="text-13 text-muted-foreground">{t("ui.loadingYourHomePage")}</p>
        <div className="grid grid-cols-1 gap-6 animate-pulse motion-reduce:animate-none lg:grid-cols-12">
          <div className="h-56 rounded-container bg-muted lg:col-span-8" />
          <div className="h-56 rounded-container bg-muted lg:col-span-4" />
        </div>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
        <div
          className="inline-flex items-center gap-2 text-13 text-destructive"
          role="alert"
          data-testid="home-screen-error"
        >
          <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{describeHomeConfigFailure(state.error, locale)}</span>
        </div>
        <FeedbackRow />
      </div>
    );
  }
  // The API uses this timestamp for the synthesized default. Saved and preview copy stays verbatim.
  const useDefaultBannerCopy =
    state.config.updatedAt === new Date(0).toISOString() && state.config.updatedBy === null;
  const live = Boolean(orgId && userId && spatialHomeEnabled(origin, experience));
  const zh = locale === "zh-CN";
  return (
    <div className="w-full min-w-0">
      {!live && (
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-end gap-2 px-3 pt-3 sm:gap-4 sm:px-4">
          {orgId && userId && <DevelopmentStart />}
          {origin && spatialHomeEnabled(origin, "workspace") ? (
            <Link
              href="/home?experience=workspace"
              prefetch={false}
              className="text-12 text-muted-foreground transition-colors duration-fast hover:text-card-foreground hover:underline"
            >
              {zh ? "空间首页" : "Spatial home"}
            </Link>
          ) : null}
          {language}
        </div>
      )}
      <SubscriptionReminder personalPricingEnabled={personalPricingEnabled} />
      {live && orgId && userId ? (
        <div data-testid="live-spatial-home">
          <LiveHome
            config={state.config}
            orgId={orgId}
            userId={userId}
            orgName={orgName}
            displayName={displayName}
            customBanner={hasCustomOrgBanner(state.config)}
            language={language}
          />
        </div>
      ) : (
        <HomeView
          key={orgId ?? "preview"}
          config={state.config}
          orgId={orgId}
          displayName={displayName}
          useDefaultBannerCopy={useDefaultBannerCopy}
        />
      )}
    </div>
  );
}
