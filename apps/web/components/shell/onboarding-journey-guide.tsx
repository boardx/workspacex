"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Compass,
  Crown,
  Sparkles,
  UserPlus,
  X,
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

export interface OnboardingJourneyGuideProps {
  readonly isGuest: boolean;
  readonly orgId: string;
  readonly isProPlan?: boolean;
  /** Controls the upgrade link and checklist independently of account and sync actions. */
  readonly showJourneyActions?: boolean;
}

const STAGE_TITLE_KEYS: Record<UserLifecycleStage, MessageKey> = {
  guest: "shell.onboarding.guestBadge",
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

const GUEST_CORE_QUICK_LINKS: readonly {
  readonly testId: string;
  readonly href: string;
  readonly milestoneId: KnownMilestoneId;
  readonly labelKey: MessageKey;
}[] = [
  { testId: "guest-quick-chat", href: "/chat?guest=1", milestoneId: "first-ai-chat", labelKey: "shell.onboarding.quick.aiChat" },
  { testId: "guest-quick-research", href: "/research?guest=1", milestoneId: "h2a-workflow", labelKey: "shell.onboarding.quick.deepResearch" },
  { testId: "guest-quick-projects", href: "/projects?guest=1", milestoneId: "first-canvas-or-3d", labelKey: "shell.onboarding.quick.projectBrain" },
  { testId: "guest-quick-aidt", href: "/aidt/studio?guest=1", milestoneId: "h2a-workflow", labelKey: "shell.onboarding.quick.aidt" },
  { testId: "guest-quick-skill", href: "/skill?guest=1", milestoneId: "first-ai-chat", labelKey: "shell.onboarding.quick.skills" },
  { testId: "guest-quick-agent", href: "/agent?guest=1", milestoneId: "h2h-message-or-voice", labelKey: "shell.onboarding.quick.digitalExperts" },
  { testId: "guest-quick-interview", href: "/itv?guest=1", milestoneId: "h2a-workflow", labelKey: "shell.onboarding.quick.interview" },
  { testId: "guest-quick-board", href: "/studio/board?guest=1", milestoneId: "test-offline-save", labelKey: "shell.onboarding.quick.whiteboard" },
  { testId: "guest-quick-survey", href: "/studio/survey?guest=1", milestoneId: "h2a-workflow", labelKey: "shell.onboarding.quick.survey" },
];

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
  showJourneyActions = true,
}: OnboardingJourneyGuideProps): React.ReactElement | null {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const stage: UserLifecycleStage = isGuest ? "guest" : isProPlan ? "pro" : "registered";
  const [completedIds, setCompletedIds] = React.useState<readonly string[]>(["try-guest-workspace"]);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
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

  if (collapsed && (isGuest || pendingCount === 0)) {
    return null;
  }

  // Chat places account status in the personal menu. Never hide local
  // assets waiting to be claimed or the result of an in-flight claim.
  if (!isGuest && !showJourneyActions && (pathname === "/chat" || pathname?.startsWith("/chat/"))
    && !pendingCount && !claimNotice && !claiming) return null;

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

  const stageLabel = t(STAGE_TITLE_KEYS[stage]);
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
      <div className="flex h-9 items-center gap-2 px-3 text-11">
        <span className="inline-flex shrink-0 items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 font-medium text-muted-foreground">
          {isGuest ? (
            <Compass aria-hidden className="h-3 w-3 text-primary" />
          ) : (
            <Sparkles aria-hidden className="h-3 w-3 text-primary" />
          )}
          <span data-testid="onboarding-stage-label">{stageLabel}</span>
        </span>

        {isGuest && (
          <Link
            href="/register?claim=1"
            data-testid="guest-register-claim-cta"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-11 font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <UserPlus aria-hidden className="h-3 w-3" />
            {t("shell.onboarding.quick.registerClaim")}
          </Link>
        )}

        {!isGuest && pendingCount > 0 && (
          <button
            type="button"
            data-testid="claim-local-bundle-btn"
            disabled={claiming}
            onClick={() => void handleClaimLocalAssets()}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-11 font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-disabled disabled:text-disabled-foreground"
          >
            <CloudUpload aria-hidden className="h-3 w-3" />
            {claiming
              ? t("shell.onboarding.claim.claiming")
              : t("shell.onboarding.claim.cta", { count: pendingCount })}
          </button>
        )}

        {claimMessage && (
          <span data-testid="claim-local-status" className="truncate text-11 text-muted-foreground">
            {claimMessage}
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {showJourneyActions && !isGuest && !isProPlan && (
            <Link
              href="/billing"
              data-testid="upgrade-pro-cta"
              className="inline-flex items-center gap-1 rounded-control border border-primary/30 bg-primary/10 px-2 py-0.5 text-11 font-medium text-primary transition-colors hover:bg-primary/20"
            >
              <Crown aria-hidden className="h-3 w-3" />
              {t("shell.onboarding.upgradePro")}
            </Link>
          )}
          {showJourneyActions && (
            <button
              type="button"
              data-testid="onboarding-checklist-toggle"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("shell.onboarding.checklistCompact", {
                completed: summary.completedCount,
                total: summary.totalCount,
              })}
              {drawerOpen ? <ChevronUp aria-hidden className="h-3 w-3" /> : <ChevronDown aria-hidden className="h-3 w-3" />}
            </button>
          )}
          <button
            type="button"
            data-testid="onboarding-dismiss-btn"
            aria-label={t("shell.onboarding.dismissAria")}
            title={t("shell.onboarding.dismiss")}
            onClick={() => {
              setCollapsed(true);
              setJourneyBarCollapsed(true);
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X aria-hidden className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showJourneyActions && drawerOpen && (
        <div
          data-testid="onboarding-checklist-drawer"
          className="border-t border-border bg-card px-3 py-2.5"
        >
          {isGuest && (
            <div className="mb-2.5 flex flex-wrap items-center gap-1.5 border-b border-border/70 pb-2" data-testid="guest-core-quick-links">
              <span className="mr-1 text-11 font-medium text-muted-foreground">
                {t("shell.onboarding.quickLinksHeading")}
              </span>
              {GUEST_CORE_QUICK_LINKS.map((item) => (
                <Link
                  key={item.testId}
                  href={item.href}
                  data-testid={item.testId}
                  onClick={() => handleToggleStep(item.milestoneId)}
                  className="rounded-control border border-border bg-background px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted"
                >
                  {t(item.labelKey)}
                </Link>
              ))}
            </div>
          )}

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
