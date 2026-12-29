"use client";
import * as React from "react";
import { Search, FileText, PlusSquare, MessageSquare, Radio, Sparkles, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { RESOURCE_GRID_CLASS, RESOURCE_PAGE_CLASS, ResourcePageHeader } from "@/components/ui/resource-card";
import { StatePreviewSwitcher } from "@/components/state/state-shell";
import { cn } from "@/lib/utils";
import type { Identity } from "@/lib/identity";
import type { UiState } from "@/lib/ui-state";
import { useI18n } from "@/lib/i18n/provider";
import { useOptionalSession } from "@/components/session/session-provider";
import { listGuidedResearchSessions, type GuidedResearchSession } from "@/lib/guided-research-api";
import { deleteGuestResearchSession, isGuestWorkspaceSession, listGuestResearchSessions } from "@/lib/guest-workspace-store";
import { deleteGuestResearchRuntime } from "@/lib/research-guest-runtime";
import { researchStageHref } from "@/lib/guided-research-routes";
import { matchesQuery, searchPlaceholder } from "@/lib/tag-utils";
import { withProjectId } from "@/components/project/project-breadcrumb";
import { WorkflowActionButton } from "./research-workflow-actions";
import { ResearchHistoryCard } from "./research-history-card";
import { guidedResearchHomePresentation } from "./guided-research-home-status";
import {
  RS_SCREENS, RS_SCREEN_LABEL, RS_SCREEN_UC, RS_VIEWS,
  type RsScreen, type RsView,
} from "@/lib/mock/research-studio";
import { RsListScreen, RsPlanScreen, RsNewScreen, RsDetailScreen, RsLiveScreen } from "./rs-screens";
import { GuidedResearchFlow } from "./guided-research-flow";
import type { GuidedResearchStep } from "@/lib/mock/guided-research";
import type { GuidedResearchVisualStage } from "@/lib/guided-research-six-step";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * 研究 Studio（M24 / 契约束 `research`）—— UI 先行原型编排。
 *
 * ⚠ 路由 **顶层 `/research`**（不是 `/studio/research`——那条被 UC-0.2 Context Pack 占用，
 *   Q-2 阻塞级未裁，见 README）。复用已确认的三栏骨架 AppShell + 七态 StateShell。
 * ⚠ 视角 = owner / collaborator 两档（U-1 已裁 = B），**不是**工作坊四种项目角色；
 *   观察者只读落在七态的 `denied`。真实权限在服务端，`?as=` / `?state=` / `?screen=` 仅预览。
 */
const SCREEN_ICON: Record<RsScreen, React.ComponentType<{ className?: string }>> = {
  list: Search,
  plan: FileText,
  new: PlusSquare,
  detail: MessageSquare,
  live: Radio,
};

export function ResearchStudioApp({
  identity, uiState, screen, view, sub, flow, guidedSessionId, visualStage, qs, projectId = null,
}: {
  identity?: Identity;
  uiState: UiState;
  screen: RsScreen;
  view: RsView;
  sub?: string;
  flow?: GuidedResearchStep;
  guidedSessionId?: string;
  visualStage?: GuidedResearchVisualStage;
  qs: { as?: string; flow?: string };
  /** 项目中枢 B2-S2：从项目页带 `?projectId=` 进来，新建的研究会话挂回该项目。 */
  projectId?: string | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sessionContext = useOptionalSession();
  const isGuest = isGuestWorkspaceSession(sessionContext?.session?.sessionToken);
  const immersive = Boolean(flow && (pathname !== "/research" || searchParams.get("session")));
  const href = (o: Partial<{ as: string; state: string; screen: string; sub: string }>) => {
    const p = new URLSearchParams();
    const as = o.as ?? qs.as; if (as && as !== "owner") p.set("as", as);
    const st = o.state ?? uiState; if (st && st !== "default") p.set("state", st);
    const sc = o.screen ?? screen; if (sc && sc !== "list") p.set("screen", sc);
    const sb = "sub" in o ? o.sub : sub; if (sb) p.set("sub", sb);
    const s = p.toString();
    return s ? `?${s}` : "?";
  };

  return (
    <AppShell
      identity={identity}
      previewRole={null}
      hideRoleSwitcher
      fullscreen={immersive}
      left={flow ? undefined : <LeftNav screen={screen} href={href} />}
    >
      <div className="flex h-full min-h-0 flex-col">
        {!flow && <PreviewControls screen={screen} view={view} uiState={uiState} href={href} />}
        <div className={cn("min-h-0 flex-1 overflow-y-auto", !flow && "p-4")} data-testid="rs-main" data-research-scroll>
          {flow && (
            flow === "home" && !guidedSessionId && isGuest
              ? <GuestAwareResearchHome projectId={projectId} />
              : <GuidedResearchFlow step={flow} sessionId={guidedSessionId} visualStage={visualStage} projectId={projectId} />
          )}
          {!flow && screen === "list" && <RsListScreen state={uiState} view={view} sub={sub} href={href} />}
          {!flow && screen === "plan" && <RsPlanScreen state={uiState} view={view} sub={sub} />}
          {!flow && screen === "new" && <RsNewScreen state={uiState} view={view} sub={sub} />}
          {!flow && screen === "detail" && <RsDetailScreen state={uiState} view={view} sub={sub} />}
          {!flow && screen === "live" && <RsLiveScreen state={uiState} view={view} sub={sub} />}
        </div>
      </div>
    </AppShell>
  );
}

/** 左栏：研究 Studio 的五块屏 IA（不是工作坊五段导航——这是 STUDIO 内的屏切换）。 */
function LeftNav({ screen, href }: { screen: RsScreen; href: (o: Partial<{ screen: string; sub: string }>) => string }) {
  return (
    <nav className="flex flex-col gap-1 p-3" data-testid="rs-left-nav">
      <span className="px-1 pb-1 text-10 uppercase tracking-wide text-muted-foreground">研究 Studio</span>
      <a href="?flow=home" data-testid="rs-nav-guided-research" data-active="false" className="mb-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-12 text-muted-foreground transition-colors hover:bg-muted">
        <Sparkles className="h-4 w-4" aria-hidden /><span className="flex-1">引导式研究</span><Badge tone="ai">新</Badge>
      </a>
      {RS_SCREENS.map((s) => {
        const Icon = SCREEN_ICON[s];
        const active = s === screen;
        return (
          <a
            key={s}
            href={href({ screen: s, sub: undefined })}
            data-testid={`rs-nav-${s}`}
            data-active={active}
            className={cn(
              "flex items-center gap-2 rounded-md border-l-2 px-2 py-1.5 text-12 transition-colors",
              active
                ? "border-primary bg-accent text-accent-foreground"
                : "border-transparent text-muted-foreground hover:bg-muted",
            )}
          >
            <Icon className="h-4 w-4" />
            <span className="flex-1">{RS_SCREEN_LABEL[s]}</span>
            <Badge tone="outline">{RS_SCREEN_UC[s]}</Badge>
          </a>
        );
      })}
    </nav>
  );
}

/**
 * Guest-aware research home: probes the live research API first so Desktop
 * (`workspacex-core`) uses SQLite, and seamlessly falls back to localStorage
 * when pure-browser guest mode receives 401.
 */
function GuestAwareResearchHome({ projectId }: { projectId: string | null }) {
  const { t, locale } = useI18n();
  const [mode, setMode] = React.useState<"probing" | "live" | "guest">("probing");
  const [sessions, setSessions] = React.useState<GuidedResearchSession[]>([]);
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    let active = true;
    listGuidedResearchSessions()
      .then(() => {
        if (active) setMode("live");
      })
      .catch(() => {
        if (!active) return;
        setSessions(listGuestResearchSessions());
        setMode("guest");
      });
    return () => { active = false; };
  }, []);

  if (mode === "live") {
    return <GuidedResearchFlow step="home" projectId={projectId} />;
  }

  const baseNewHref = withProjectId("/research/new", projectId);
  const createHref = baseNewHref.includes("?") ? `${baseNewHref}&guest=1` : `${baseNewHref}?guest=1`;
  const visible = sessions.filter((item) =>
    matchesQuery(query, [item.title, item.brief.topic, item.brief.goal], item.tags),
  );
  const resultCount = mode === "probing"
    ? undefined
    : visible.length !== sessions.length
      ? t("research.home.matchCount", { visible: visible.length, total: sessions.length })
      : t("research.home.count", { count: sessions.length });

  return (
    <section
      data-testid="research-home-page"
      data-mode={mode === "guest" ? "guest-local" : "probing"}
      data-reference-layout="research-list"
      className={`${RESOURCE_PAGE_CLASS} flex flex-col gap-4`}
    >
      <ResourcePageHeader
        title={t("navigation.research")}
        meta={resultCount}
        action={
          <WorkflowActionButton type="button" variant="primary" data-testid="research-create" asChild>
            <a href={createHref}>
              <Plus className="size-4" aria-hidden />
              {t("research.home.create")}
            </a>
          </WorkflowActionButton>
        }
      />
      <label className="relative block w-full sm:max-w-md">
        <span className="sr-only">{t("research.home.search")}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          data-testid="research-history-search"
          maxLength={100}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={searchPlaceholder(t("research.business"), locale)}
          className="h-9 pl-9"
        />
      </label>
      <section className="space-y-3" data-testid="research-history" aria-label={t("research.home.history")}>
        {mode === "probing" ? (
          <div data-testid="research-history-loading" className={`${RESOURCE_GRID_CLASS} animate-pulse`}>
            {[1, 2, 3, 4].map((key) => <div key={key} className="h-64 rounded-lg bg-muted" />)}
          </div>
        ) : visible.length === 0 ? (
          <div
            data-testid="research-history-empty"
            className="flex min-h-64 flex-col items-center justify-center gap-4 rounded-lg border border-dashed p-6 text-center text-12 text-muted-foreground"
          >
            <p>{t(sessions.length ? "research.home.noMatches" : "research.home.empty")}</p>
            {query.trim() ? (
              <Button variant="outline" onClick={() => setQuery("")}>
                {t("research.home.clearFilters")}
              </Button>
            ) : (
              <WorkflowActionButton type="button" variant="primary" asChild>
                <a href={createHref}>
                  <Plus className="size-4" aria-hidden />
                  {t("research.home.create")}
                </a>
              </WorkflowActionButton>
            )}
          </div>
        ) : (
          <div className={RESOURCE_GRID_CLASS}>
            {visible.map((item) => {
              const presentation = guidedResearchHomePresentation(item, locale);
              return (
                <ResearchHistoryCard
                  key={item.sessionId}
                  testId={`research-history-${item.sessionId}`}
                  title={item.title}
                  status={<Badge tone={presentation.statusTone}>{presentation.statusLabel}</Badge>}
                  description={item.brief.topic}
                  tags={item.tags}
                  metadata={
                    <time dateTime={item.updatedAt}>
                      {new Date(item.updatedAt).toLocaleDateString(locale)}
                    </time>
                  }
                  primaryAction={
                    <WorkflowActionButton type="button" variant="primary" asChild>
                      <a href={(() => {
                        const baseStageHref = withProjectId(
                          researchStageHref(item.sessionId, item.resumeStage === "report" ? "report" : "plan"),
                          projectId,
                        );
                        return baseStageHref.includes("?") ? `${baseStageHref}&guest=1` : `${baseStageHref}?guest=1`;
                      })()}>
                        {presentation.action}
                      </a>
                    </WorkflowActionButton>
                  }
                  management={
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={t("survey.library.delete")}
                      data-testid={`research-history-delete-${item.sessionId}`}
                      onClick={() => {
                        deleteGuestResearchSession(item.sessionId);
                        deleteGuestResearchRuntime(item.sessionId);
                        setSessions(listGuestResearchSessions());
                      }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  }
                />
              );
            })}
          </div>
        )}
      </section>
    </section>
  );
}

/** 预览控制条：视角切换器（owner/collaborator）+ 七态切换器。生产构建不渲染。 */
function PreviewControls({
  screen, view, uiState, href,
}: {
  screen: RsScreen;
  view: RsView;
  uiState: UiState;
  href: (o: Partial<{ as: string; state: string; screen: string }>) => string;
}) {
  if (process.env.NODE_ENV === "production") return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle bg-panel px-4 py-2" data-testid="rs-preview-controls">
      <div className="flex items-center gap-1" data-testid="rs-view-switcher">
        <span className="text-10 uppercase tracking-wide text-muted-foreground">视角</span>
        {RS_VIEWS.map((v) => (
          <Button key={v.id} asChild size="xs" variant={v.id === view ? "primary" : "ghost"} data-testid={`rs-view-${v.id}`}>
            <a href={href({ as: v.id })} title={v.note}>{v.label}</a>
          </Button>
        ))}
      </div>
      <div className="hidden md:block"><StatePreviewSwitcher current={uiState} /></div>
      <span className="ml-auto text-10 text-muted-foreground">/research · {RS_SCREEN_UC[screen]}</span>
    </div>
  );
}
