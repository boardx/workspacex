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
  type OnboardingMilestone,
  type UserLifecycleStage,
} from "@/lib/onboarding/user-journey";
import { getStoredSessionToken } from "@/lib/api-client";
import { flushOutboxToCloud, readPendingOutbox } from "@/lib/workspace-messaging/local-sync-outbox";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { useEdition } from "@/lib/edition";
import { QuickLanguageToggle } from "./language-switcher";
import { LocalModelManagerButton } from "./local-model-manager-button";
import { SyncStatusPill } from "./sync-status-pill";
import { VersionUpdatePill } from "./version-update-pill";

export interface OnboardingJourneyGuideProps {
  readonly isGuest: boolean;
  readonly orgId: string;
  readonly isProPlan?: boolean;
}

const STAGE_TITLE_KEYS: Record<UserLifecycleStage, MessageKey> = {
  guest: "shell.onboarding.stage.guest",
  registered: "shell.onboarding.stage.registered",
  pro: "shell.onboarding.stage.pro",
};

const STAGE_BADGE_KEYS: Record<UserLifecycleStage, MessageKey> = {
  guest: "shell.onboarding.stageBadge.guest",
  registered: "shell.onboarding.stageBadge.registered",
  pro: "shell.onboarding.stageBadge.pro",
};

type KnownMilestoneId =
  | "try-guest-workspace"
  | "first-canvas-or-3d"
  | "test-offline-save"
  | "first-ai-chat"
  | "register-and-claim"
  | "h2h-message-or-voice"
  | "h2a-workflow"
  | "invite-teammate"
  | "explore-pro-plan"
  | "pro-shortcuts";

const KNOWN_MILESTONE_IDS: ReadonlySet<string> = new Set<KnownMilestoneId>([
  "try-guest-workspace",
  "first-canvas-or-3d",
  "test-offline-save",
  "first-ai-chat",
  "register-and-claim",
  "h2h-message-or-voice",
  "h2a-workflow",
  "invite-teammate",
  "explore-pro-plan",
  "pro-shortcuts",
]);

function localizeMilestone(
  step: OnboardingMilestone,
  locale: "zh-CN" | "en",
  t: (key: MessageKey) => string,
): { title: string; description: string; ctaLabel: string } {
  if (locale !== "en" || !KNOWN_MILESTONE_IDS.has(step.id)) {
    return {
      title: step.title,
      description: step.description,
      ctaLabel: step.ctaLabel,
    };
  }
  const id = step.id as KnownMilestoneId;
  return {
    title: t(`shell.onboarding.milestone.${id}.title`),
    description: t(`shell.onboarding.milestone.${id}.desc`),
    ctaLabel: t(`shell.onboarding.milestone.${id}.cta`),
  };
}

type ClaimNoticeState =
  | { readonly kind: "success"; readonly accepted: number; readonly skipped: number }
  | { readonly kind: "offline" }
  | null;

export function OnboardingJourneyGuide({
  isGuest,
  orgId,
  isProPlan = false,
}: OnboardingJourneyGuideProps): React.ReactElement | null {
  const edition = useEdition();
  const { t, locale } = useI18n();
  const stage: UserLifecycleStage = isGuest ? "guest" : isProPlan ? "pro" : "registered";
  const [completedIds, setCompletedIds] = React.useState<readonly string[]>(["try-guest-workspace"]);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [pendingCount, setPendingCount] = React.useState(0);
  const [claiming, setClaiming] = React.useState(false);
  const [claimNotice, setClaimNotice] = React.useState<ClaimNoticeState>(null);

  React.useEffect(() => {
    setCompletedIds(loadCompletedJourneySteps());
    setCollapsed(isJourneyBarCollapsed());
    setPendingCount(readPendingOutbox().length);
  }, []);

  const summary = React.useMemo(
    () => computeJourneySummary({ stage, completedIds, pendingLocalCount: pendingCount }),
    [stage, completedIds, pendingCount],
  );

  if (collapsed && !isGuest && pendingCount === 0) {
    return null;
  }

  const handleToggleStep = (milestoneId: string) => {
    setCompletedIds(completeJourneyStep(milestoneId));
  };

  const handleClaimLocalAssets = async () => {
    setClaiming(true);
    setClaimNotice(null);
    try {
      const sessionToken = getStoredSessionToken();
      if (!sessionToken || sessionToken === "guest-local-offline") {
        setClaimNotice({ kind: "offline" });
        return;
      }
      const res = await flushOutboxToCloud({
        apiBaseUrl: "/api",
        sessionToken,
        targetOrgId: orgId,
      });
      setPendingCount(readPendingOutbox().length);
      setCompletedIds(completeJourneyStep("register-and-claim"));
      setClaimNotice({
        kind: "success",
        accepted: res.acceptedOpIds.length,
        skipped: res.skippedDuplicateOpIds.length,
      });
    } catch {
      setClaimNotice({ kind: "offline" });
    } finally {
      setClaiming(false);
    }
  };

  const stageLabel = locale === "en" ? t(STAGE_TITLE_KEYS[stage]) : summary.stageLabel;
  const localizedNextAction = summary.nextBestAction
    ? localizeMilestone(summary.nextBestAction, locale, t)
    : null;
  const claimMessage =
    claimNotice === null
      ? null
      : claimNotice.kind === "success"
        ? t("shell.onboarding.claim.success", {
            accepted: claimNotice.accepted,
            skipped: claimNotice.skipped,
          })
        : t("shell.onboarding.claim.offline");

  return (
    <section
      data-testid="onboarding-journey-guide"
      data-stage={stage}
      aria-label={t("shell.onboarding.ariaLabel")}
      className="shrink-0 border-b border-border bg-muted/40 text-foreground"
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 text-12">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          {isGuest ? (
            <Compass aria-hidden className="h-3.5 w-3.5 text-primary" />
          ) : (
            <Sparkles aria-hidden className="h-3.5 w-3.5 text-primary" />
          )}
          <span data-testid="onboarding-stage-label">{stageLabel}</span>
        </span>

        <SyncStatusPill />

        {isGuest && (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="guest-core-quick-links">
            <Link
              href="/chat?guest=1"
              data-testid="guest-quick-chat"
              onClick={() => handleToggleStep("first-ai-chat")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.aiChat")}
            </Link>
            <Link
              href="/research?guest=1"
              data-testid="guest-quick-research"
              onClick={() => handleToggleStep("h2a-workflow")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.deepResearch")}
            </Link>
            <Link
              href="/projects?guest=1"
              data-testid="guest-quick-projects"
              onClick={() => handleToggleStep("first-canvas-or-3d")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.projectBrain")}
            </Link>
            <Link
              href="/aidt/studio?guest=1"
              data-testid="guest-quick-aidt"
              onClick={() => handleToggleStep("h2a-workflow")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.aidt")}
            </Link>
            <Link
              href="/skill?guest=1"
              data-testid="guest-quick-skill"
              onClick={() => handleToggleStep("first-ai-chat")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.skills")}
            </Link>
            <Link
              href="/agent?guest=1"
              data-testid="guest-quick-agent"
              onClick={() => handleToggleStep("h2h-message-or-voice")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.digitalExperts")}
            </Link>
            <Link
              href="/itv?guest=1"
              data-testid="guest-quick-interview"
              onClick={() => handleToggleStep("h2a-workflow")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.interview")}
            </Link>
            <Link
              href="/studio/board?guest=1"
              data-testid="guest-quick-board"
              onClick={() => handleToggleStep("test-offline-save")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.whiteboard")}
            </Link>
            <Link
              href="/studio/survey?guest=1"
              data-testid="guest-quick-survey"
              onClick={() => handleToggleStep("h2a-workflow")}
              className="rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.quick.survey")}
            </Link>
            <Link
              href="/register?claim=1"
              data-testid="guest-register-claim-cta"
              className="inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-0.5 text-11 font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <UserPlus aria-hidden className="h-3 w-3" />
              {t("shell.onboarding.quick.registerClaim")}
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
            {claiming
              ? t("shell.onboarding.claim.claiming")
              : t("shell.onboarding.claim.cta", { count: pendingCount })}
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
              {t("shell.onboarding.upgradePro")}
            </Link>
          )}
          <button
            type="button"
            data-testid="onboarding-shortcuts-toggle"
            onClick={() => setShortcutsOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-control px-1.5 py-0.5 text-11 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title={t("shell.onboarding.shortcutsTitle")}
          >
            <Keyboard aria-hidden className="h-3 w-3" />
            {t("shell.onboarding.shortcutsLabel")}
          </button>
          <button
            type="button"
            data-testid="onboarding-checklist-toggle"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
          >
            {t("shell.onboarding.checklistToggle", {
              completed: summary.completedCount,
              total: summary.totalCount,
              percent: summary.percent,
            })}
            {drawerOpen ? <ChevronUp aria-hidden className="h-3 w-3" /> : <ChevronDown aria-hidden className="h-3 w-3" />}
          </button>
          <QuickLanguageToggle testId="onboarding-language-toggle" />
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
              {t("shell.onboarding.dismiss")}
            </button>
          )}
        </div>
      </div>

      {shortcutsOpen && (
        <div
          data-testid="onboarding-shortcuts-panel"
          className="flex flex-wrap items-center gap-3 border-t border-border/70 bg-card/80 px-3 py-1.5 text-11 text-muted-foreground"
        >
          <span>
            <strong className="text-foreground">{t("shell.onboarding.shortcut.searchKey")}</strong>{" "}
            {t("shell.onboarding.shortcut.searchDesc")}
          </span>
          <span>
            <strong className="text-foreground">{t("shell.onboarding.shortcut.walkKey")}</strong>{" "}
            {t("shell.onboarding.shortcut.walkDesc")}
          </span>
          <span>
            <strong className="text-foreground">{t("shell.onboarding.shortcut.panKey")}</strong>{" "}
            {t("shell.onboarding.shortcut.panDesc")}
          </span>
          <span>
            <strong className="text-foreground">{t("shell.onboarding.shortcut.escKey")}</strong>{" "}
            {t("shell.onboarding.shortcut.escDesc")}
          </span>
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
                {t("shell.onboarding.drawerHeading")}
              </p>
              {localizedNextAction && (
                <p className="text-11 text-muted-foreground">
                  {t("shell.onboarding.nextRecommended")}
                  <strong className="text-foreground">{localizedNextAction.title}</strong> —{" "}
                  {localizedNextAction.description}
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
              const copy = localizeMilestone(step, locale, t);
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
                      aria-label={t("shell.onboarding.markCompleteAria", { title: copy.title })}
                      className="mt-0.5 shrink-0 text-muted-foreground transition-colors hover:text-primary"
                    >
                      <CheckCircle2
                        className={done ? "h-4 w-4 text-primary" : "h-4 w-4 opacity-40"}
                      />
                    </button>
                    <div className="min-w-0">
                      <p className="text-11 font-semibold text-foreground">{copy.title}</p>
                      <p className="mt-0.5 text-11 text-muted-foreground">{copy.description}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-10 text-muted-foreground">
                      {t(STAGE_BADGE_KEYS[step.stage])}
                    </span>
                    <Link
                      href={step.href}
                      onClick={() => handleToggleStep(step.id)}
                      className="text-11 font-medium text-primary transition-colors hover:underline"
                    >
                      {copy.ctaLabel} →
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
