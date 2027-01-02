"use client";
import * as React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n/provider";
import { useSession } from "@/components/session/session-provider";
import { StateShell } from "@/components/state/state-shell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isScopeOpen, ORGANIZATION_BRAIN_HREF, sessionTotals } from "@/lib/brain-view";
import type { PersonalKnowledge } from "@/lib/knowledge-graph-api";
import { useEdition } from "@/lib/edition";
import { AboutMe } from "./about-me";
import { ConsolidationHistory } from "./consolidation-history";
import { EdgeBrainConsole } from "./edge-brain-console";
import { MyProjectsQuickStart } from "./my-projects-quick-start";
import { PersonalMemory } from "./personal-memory";
import { SessionMemory } from "./session-memory";
import { SharedLayers } from "./shared-layers";
import { WeeklyBriefCard } from "./weekly-brief-card";
import { useBrainData, type BrainData } from "./use-brain-data";
import { isGuestWorkspaceSession, loadGuestPersonalBrain } from "@/lib/guest-workspace-store";

/**
 * 大脑（/brain）—— 只显示登录者自己的真实记忆（2026-09-24 人类指令「取消所有的 mockup 的数据」）。
 *
 *   · 关于我（issue #4360）：长期记忆里描述「你」的条目，按目标 / 偏好 / 约束与身份 / 在做的事分组，可改写、忘掉、挂到目标；
 *   · 我的长期记忆：个人空间里记下的每一条（按类型），带「来自你 {M/D} 的对话」、每条能点回它出自的对话；
 *     被改口取代的旧记忆折叠在新的那条下面；可以「忘掉这条」「撤销取代」（issue #4302，人类决定 2026-09-26）；
 *   · 对话里的记忆：每个记下了东西的对话一行计数，点进去就是那个对话的「记忆」页签；
 *   · 项目与组织：入口引导，内容由各自的实际作用域读取。
 *
 * 数据来自 `GET /knowledge-graph/personal` 与 `GET /knowledge-graph/me/overview`，
 * 当前组织切换时重读。
 */
export function BrainScreen({
  initialTab = "personal",
  openWeeklyBrief = false,
}: {
  initialTab?: "personal" | "sessions" | "my-projects" | "shared" | "edge";
  openWeeklyBrief?: boolean;
} = {}) {
  const { session } = useSession();
  if (!session) throw new Error("BrainScreen requires an authenticated session");
  const isGuest = isGuestWorkspaceSession(session.sessionToken);
  const { state, reload, refresh } = useBrainData(session.currentOrgId);
  const effectiveState: BrainData = React.useMemo(() => {
    if (isGuest && (state.status === "failed" || state.status === "denied")) {
      const snapshot = loadGuestPersonalBrain();
      return { status: "ready", personal: snapshot.personal, overview: snapshot.overview };
    }
    return state;
  }, [isGuest, state]);
  const effectiveRefresh = React.useCallback(async () => {
    if (isGuest && (state.status === "failed" || state.status === "denied")) {
      return loadGuestPersonalBrain().personal;
    }
    return refresh();
  }, [isGuest, refresh, state.status]);
  return (
    <BrainView
      state={effectiveState}
      reload={reload}
      refresh={effectiveRefresh}
      initialTab={initialTab}
      openWeeklyBrief={openWeeklyBrief}
      orgId={session.currentOrgId}
    />
  );
}

/** 与取数分开，方便对每一种状态单独渲染（组件测试直接喂状态）。 */
export function BrainView({
  state,
  reload,
  refresh,
  initialTab = "personal",
  openWeeklyBrief = false,
  orgId = "",
}: {
  state: BrainData;
  reload: () => void;
  refresh: () => Promise<PersonalKnowledge>;
  initialTab?: "personal" | "sessions" | "my-projects" | "shared" | "edge";
  openWeeklyBrief?: boolean;
  orgId?: string;
}) {
  const { t, locale } = useI18n();
  const edition = useEdition();
  const isLocalDesktop = edition === "local";
  const [tab, setTab] = React.useState<string>(initialTab === "edge" && !isLocalDesktop ? "personal" : initialTab);
  const hasRecordedThreads = state.status === "ready" && state.overview.threads.length > 0;
  const [briefExpanded, setBriefExpanded] = React.useState<boolean>(openWeeklyBrief);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-5" data-testid="brain-screen">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h1 className="text-20 font-semibold tracking-tight">{t("brain.heading")}</h1>
          <p className="text-12 text-muted-foreground">
            {t("brain.description")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isScopeOpen("org") ? (
            <Button asChild size="sm" variant="outline">
              <Link href={ORGANIZATION_BRAIN_HREF}>{t("brain.organization.title")}</Link>
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={reload} disabled={state.status === "loading"} data-testid="brain-refresh">
            {state.status === "loading" ? t("brain.loading") : t("brain.refresh")}
          </Button>
        </div>
      </header>

      {state.status === "loading" ? <StateShell state="loading" skeletonRows={5}>{null}</StateShell> : null}
      {state.status === "failed" ? (
        <StateShell
          state="dep-failed"
          depFailure={{ what: t("brain.failed"), retry: reload }}
        >
          {null}
        </StateShell>
      ) : null}
      {state.status === "denied" ? (
        <StateShell
          state="denied"
          denial={{ layer: "organization", reason: t("brain.denied") }}
        >
          {null}
        </StateShell>
      ) : null}

      {state.status === "ready" ? (
        <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-4">
          <TabsList data-testid="brain-tabs">
            <TabsTrigger value="personal" data-testid="brain-tab-personal">
              {t("brain.personal")}
              <span className="tabular-nums text-10 text-muted-foreground" data-testid="brain-tab-personal-count">
                {state.personal.claims.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="sessions" data-testid="brain-tab-sessions">
              {t("brain.sessions")}
              <span className="tabular-nums text-10 text-muted-foreground" data-testid="brain-tab-sessions-count">
                {sessionTotals(state.overview.threads).threads}
              </span>
            </TabsTrigger>
            <TabsTrigger value="my-projects" data-testid="brain-tab-my-projects">
              {t("brain.myProjects")}
            </TabsTrigger>
            <TabsTrigger value="shared" data-testid="brain-tab-shared">{t("brain.shared")}</TabsTrigger>
            {isLocalDesktop ? (
              <TabsTrigger value="edge" data-testid="brain-tab-edge">
                {locale === "zh-CN" ? "端侧智能与知识源" : "Edge AI & Sources"}
              </TabsTrigger>
            ) : null}
          </TabsList>
          <TabsContent value="personal" className="flex flex-col gap-4">
            {/* issue #4360：个人空间顶部的「关于我」——目标 / 偏好 / 约束与身份 / 在做的事 */}
            <AboutMe personal={state.personal} origins={state.overview.personalOrigins} onChanged={refresh} />
            <PersonalMemory
              personal={state.personal}
              origins={state.overview.personalOrigins}
              onShowSessions={() => setTab("sessions")}
              onChanged={refresh}
            />
            {/* S8（#4365）：后台记忆整合的记录与撤销；没有记录时不出现。 */}
            <ConsolidationHistory onChanged={refresh} />
          </TabsContent>
          <TabsContent value="sessions">
            <SessionMemory threads={state.overview.threads} />
          </TabsContent>
          <TabsContent value="my-projects" className="flex flex-col gap-4">
            {tab === "my-projects" ? (
              <>
                {briefExpanded || hasRecordedThreads ? (
                  <WeeklyBriefCard orgId={orgId} />
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-card p-3.5">
                    <span className="text-12 text-muted-foreground">
                      {locale === "zh-CN"
                        ? "已有跨项目会议或承诺记录？打开周会准备卡核查时段重叠与单项目预览。"
                        : "Open Weekly Preparation Card to check cross-project overlaps and single-project previews."}
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => setBriefExpanded(true)}
                      data-testid="open-weekly-brief-btn"
                    >
                      {locale === "zh-CN" ? "打开周会准备卡" : "Open Weekly Brief"}
                    </Button>
                  </div>
                )}
                <MyProjectsQuickStart
                  orgId={orgId}
                  threads={state.overview.threads}
                  onSaved={() => {
                    setBriefExpanded(true);
                    void refresh().catch(() => undefined);
                  }}
                />
              </>
            ) : null}
          </TabsContent>
          <TabsContent value="shared">
            <SharedLayers />
          </TabsContent>
          {isLocalDesktop ? (
            <TabsContent value="edge">
              <EdgeBrainConsole personal={state.personal} onChanged={refresh} />
            </TabsContent>
          ) : null}
        </Tabs>
      ) : null}
    </div>
  );
}
