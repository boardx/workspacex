"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Compass,
  Crown,
  Keyboard,
  Sparkles,
  UserPlus,
} from "lucide-react";
import {
  ONBOARDING_MILESTONES,
  completeJourneyStep,
  computeJourneySummary,
  isJourneyBarCollapsed,
  loadCompletedJourneySteps,
  setJourneyBarCollapsed,
  type UserLifecycleStage,
} from "@/lib/onboarding/user-journey";
import { flushOutboxToCloud, readPendingOutbox } from "@/lib/workspace-messaging/local-sync-outbox";
import { SyncStatusPill } from "./sync-status-pill";
import { LocalModelManagerButton } from "./local-model-manager-button";
import { useEdition } from "@/lib/edition";
import { VersionUpdatePill } from "./version-update-pill";

export interface OnboardingJourneyGuideProps {
  readonly isGuest: boolean;
  readonly orgId: string;
  readonly isProPlan?: boolean;
}

export function OnboardingJourneyGuide({
  isGuest,
  orgId,
  isProPlan = false,
}: OnboardingJourneyGuideProps): React.ReactElement | null {
  const edition = useEdition();
  const stage: UserLifecycleStage = isGuest ? "guest" : isProPlan ? "pro" : "registered";
  const [completedIds, setCompletedIds] = React.useState<readonly string[]>(["try-guest-workspace"]);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [pendingCount, setPendingCount] = React.useState(0);
  const [claiming, setClaiming] = React.useState(false);
  const [claimMessage, setClaimMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCompletedIds(loadCompletedJourneySteps());
    setCollapsed(isJourneyBarCollapsed());
    setPendingCount(readPendingOutbox().length);
  }, []);

  const summary = React.useMemo(
    () => computeJourneySummary({ stage, completedIds, pendingLocalCount: pendingCount }),
    [stage, completedIds, pendingCount],
  );

  // 已注册且无待认领条目且用户已手动折叠：只保留极简复原胶囊，不打扰日常工作
  if (collapsed && !isGuest && pendingCount === 0) {
    return null;
  }

  const handleToggleStep = (milestoneId: string) => {
    setCompletedIds(completeJourneyStep(milestoneId));
  };

  const handleClaimLocalAssets = async () => {
    setClaiming(true);
    setClaimMessage(null);
    try {
      const res = await flushOutboxToCloud({
        apiBaseUrl: "/api",
        sessionToken: "session-cookie",
        targetOrgId: orgId,
      });
      setPendingCount(readPendingOutbox().length);
      setCompletedIds(completeJourneyStep("register-and-claim"));
      setClaimMessage(
        `已成功认领 ${res.acceptedOpIds.length} 项本地创作到云端（去重 ${res.skippedDuplicateOpIds.length} 项）`,
      );
    } catch {
      setClaimMessage("当前处于离线状态，联网后将自动重试认领上云");
    } finally {
      setClaiming(false);
    }
  };

  return (
    <section
      data-testid="onboarding-journey-guide"
      data-stage={stage}
      aria-label="新手上手与成长引导"
      className="shrink-0 border-b border-border bg-muted/40 text-foreground"
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 text-12">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          {isGuest ? (
            <Compass aria-hidden className="h-3.5 w-3.5 text-primary" />
          ) : (
            <Sparkles aria-hidden className="h-3.5 w-3.5 text-primary" />
          )}
          <span data-testid="onboarding-stage-label">{summary.stageLabel}</span>
        </span>

        <SyncStatusPill />

        {isGuest && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href="/studio/board"
              onClick={() => handleToggleStep("first-canvas-or-3d")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              白板
            </Link>
            <Link
              href="/workspace/messages"
              onClick={() => handleToggleStep("first-canvas-or-3d")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              3D 会议空间
            </Link>
            <Link
              href="/aidt"
              onClick={() => handleToggleStep("h2a-workflow")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              AIDT
            </Link>
            <Link
              href="/chat"
              onClick={() => handleToggleStep("first-ai-chat")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              AI 对话
            </Link>
            <Link
              href="/rec"
              onClick={() => handleToggleStep("h2a-workflow")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              实时转录
            </Link>
            <Link
              href="/itv"
              onClick={() => handleToggleStep("h2a-workflow")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              模拟访谈
            </Link>
            <Link
              href="/register?claim=1"
              data-testid="guest-register-claim-cta"
              className="inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-0.5 text-11 font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <UserPlus aria-hidden className="h-3 w-3" />
              免费注册并同步上云
            </Link>
          </div>
        )}

        {!isGuest && pendingCount > 0 && (
          <button
            type="button"
            data-testid="claim-local-bundle-btn"
            disabled={claiming}
            onClick={() => void handleClaimLocalAssets()}
            className="inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-0.5 text-11 font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-disabled disabled:text-disabled-foreground"
          >
            <CloudUpload aria-hidden className="h-3 w-3" />
            {claiming ? "正在认领上云…" : `发现 ${pendingCount} 项本地离线创作 · 一键认领上云`}
          </button>
        )}

        {claimMessage && (
          <span data-testid="claim-local-status" className="text-11 text-muted-foreground">
            {claimMessage}
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <LocalModelManagerButton />
          {edition !== "local" && <VersionUpdatePill />}
          {!isGuest && !isProPlan && (
            <Link
              href="/billing"
              data-testid="upgrade-pro-cta"
              className="inline-flex items-center gap-1 rounded-control border border-primary/30 bg-primary/10 px-2 py-0.5 text-11 font-medium text-primary transition-colors hover:bg-primary/20"
            >
              <Crown aria-hidden className="h-3 w-3" />
              升级专业/团队版
            </Link>
          )}
          <button
            type="button"
            data-testid="onboarding-shortcuts-toggle"
            onClick={() => setShortcutsOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-control px-1.5 py-0.5 text-11 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="快捷键速查"
          >
            <Keyboard aria-hidden className="h-3 w-3" />
            快捷键
          </button>
          <button
            type="button"
            data-testid="onboarding-checklist-toggle"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
          >
            上手清单 {summary.completedCount}/{summary.totalCount}（{summary.percent}%）
            {drawerOpen ? <ChevronUp aria-hidden className="h-3 w-3" /> : <ChevronDown aria-hidden className="h-3 w-3" />}
          </button>
          {!isGuest && (
            <button
              type="button"
              data-testid="onboarding-dismiss-btn"
              onClick={() => {
                setCollapsed(true);
                setJourneyBarCollapsed(true);
              }}
              className="rounded-control px-1.5 py-0.5 text-11 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              收起
            </button>
          )}
        </div>
      </div>

      {shortcutsOpen && (
        <div
          data-testid="onboarding-shortcuts-panel"
          className="flex flex-wrap items-center gap-3 border-t border-border/70 bg-card/80 px-3 py-1.5 text-11 text-muted-foreground"
        >
          <span><strong className="text-foreground">Cmd / Ctrl + K</strong> 快速搜索与跳转频道</span>
          <span><strong className="text-foreground">WASD / 点击地面</strong> 3D 办公空间自由行走</span>
          <span><strong className="text-foreground">Space + 拖拽</strong> 2D 无限白板平移</span>
          <span><strong className="text-foreground">Esc</strong> 关闭弹窗或取消当前操作</span>
        </div>
      )}

      {drawerOpen && (
        <div
          data-testid="onboarding-checklist-drawer"
          className="border-t border-border bg-card px-3 py-2.5"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-12 font-semibold text-foreground">
                从 0 到专业用户 · 三阶段成长路线（未注册体验 → 注册认领 → 团队与专业版）
              </p>
              {summary.nextBestAction && (
                <p className="text-11 text-muted-foreground">
                  推荐下一步：<strong className="text-foreground">{summary.nextBestAction.title}</strong> — {summary.nextBestAction.description}
                </p>
              )}
            </div>
            <div className="h-2 w-36 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${summary.percent}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-5">
            {ONBOARDING_MILESTONES.map((step) => {
              const done = completedIds.includes(step.id);
              return (
                <div
                  key={step.id}
                  data-testid={`onboarding-step-${step.id}`}
                  className="flex flex-col justify-between rounded-lg border border-border bg-background/70 p-2"
                >
                  <div className="flex items-start gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleStep(step.id)}
                      aria-label={`标记 ${step.title} 完成`}
                      className="mt-0.5 shrink-0 text-muted-foreground transition-colors hover:text-primary"
                    >
                      <CheckCircle2
                        className={done ? "h-4 w-4 text-primary" : "h-4 w-4 opacity-40"}
                      />
                    </button>
                    <div className="min-w-0">
                      <p className="text-11 font-semibold text-foreground">{step.title}</p>
                      <p className="mt-0.5 text-11 text-muted-foreground">{step.description}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-10 text-muted-foreground">
                      {step.stage === "guest" ? "入门" : step.stage === "registered" ? "进阶" : "专业"}
                    </span>
                    <Link
                      href={step.href}
                      onClick={() => handleToggleStep(step.id)}
                      className="text-11 font-medium text-primary transition-colors hover:underline"
                    >
                      {step.ctaLabel} →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
