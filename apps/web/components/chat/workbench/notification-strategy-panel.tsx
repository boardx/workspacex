"use client";
import * as React from "react";
import { Mail, Moon, ShieldAlert, Sparkles, Volume2, VolumeX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { requestDesktopNotificationPermission } from "@/lib/workspace-messaging/audio-cues";
import type {
  Notification,
  NotificationEmailMode,
  NotificationKind,
  NotificationPreferences,
} from "@repo/contracts/notifications";
import type { UnreadTriageSummary } from "@/lib/notifications/notification-triage";

const CONFIGURABLE_KINDS: readonly NotificationKind[] = [
  "mention",
  "huddle",
  "task",
  "friend_request",
  "message",
  "system",
];

const EMAIL_MODES: readonly NotificationEmailMode[] = [
  "smart_offline",
  "instant_urgent",
  "daily_digest",
  "off",
];

export interface AiTriageDigestCardProps<
  T extends { readonly head: Notification; readonly ids: readonly string[] },
> {
  readonly unreadGroupCount: number;
  readonly summary: UnreadTriageSummary<T>;
  readonly busy: boolean;
  readonly onOpenGroup: (group: T) => void;
  readonly onSweepPassiveReceipts: (ids: string[]) => void;
}

export function AiTriageDigestCard<
  T extends { readonly head: Notification; readonly ids: readonly string[] },
>({
  unreadGroupCount,
  summary,
  busy,
  onOpenGroup,
  onSweepPassiveReceipts,
}: AiTriageDigestCardProps<T>) {
  const { t } = useI18n();
  return (
    <div
      data-testid="notifications-ai-digest"
      className="space-y-2 rounded-card border border-border bg-ai-tint/40 p-2.5 text-11"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-popover-foreground">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          {t("notifications.ai.heading")}
        </span>
        <span className="text-10 text-muted-foreground">
          {t("bilingualR13R14.notifications.aiDigestHeading", { count: unreadGroupCount })}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {summary.actionCount > 0 && (
          <Badge tone="attention">
            {t("notifications.ai.actionCount", { count: summary.actionCount })}
          </Badge>
        )}
        {summary.failedCount > 0 && (
          <Badge tone="danger">
            {t("notifications.ai.failedCount", { count: summary.failedCount })}
          </Badge>
        )}
        {summary.socialCount > 0 && (
          <Badge tone="primary">
            {t("notifications.ai.socialCount", { count: summary.socialCount })}
          </Badge>
        )}
        {summary.passiveReceiptCount > 0 && (
          <Badge tone="neutral">
            {t("notifications.ai.receiptCount", { count: summary.passiveReceiptCount })}
          </Badge>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
        {summary.topPriority && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            data-testid="notifications-ai-open-top"
            className="h-6 px-2 text-11"
            onClick={() => onOpenGroup(summary.topPriority!)}
          >
            {t("notifications.ai.openTop")}
          </Button>
        )}
        {summary.passiveReceiptIds.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="notifications-sweep-receipts"
            disabled={busy}
            title={t("notifications.sweepReceiptsHint")}
            className="h-6 px-2 text-11"
            onClick={() => onSweepPassiveReceipts(summary.passiveReceiptIds)}
          >
            {t("notifications.sweepReceipts")}
          </Button>
        )}
      </div>
    </div>
  );
}

export interface NotificationStrategyPanelProps {
  readonly preferences: NotificationPreferences;
  readonly onUpdatePreferences: (next: NotificationPreferences) => void | Promise<void>;
  readonly onToggleMutedKind: (kind: NotificationKind) => void | Promise<void>;
  readonly onToggleEmailKind: (kind: NotificationKind) => void | Promise<void>;
  readonly onSetEmailMode: (mode: NotificationEmailMode) => void | Promise<void>;
}

export function NotificationStrategyPanel({
  preferences,
  onUpdatePreferences,
  onToggleMutedKind,
  onToggleEmailKind,
  onSetEmailMode,
}: NotificationStrategyPanelProps) {
  const { t } = useI18n();

  return (
    <div
      data-testid="notifications-strategy-panel"
      className="space-y-2.5 rounded-card border border-border bg-muted/40 p-2.5 text-12"
    >
      {/* 1. DND & Scheduled Quiet Hours */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="font-medium text-popover-foreground">{t("bilingualR13R14.notifications.dndLabel")}</span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="notifications-dnd-30m"
              className="h-6 px-1.5 text-10"
              onClick={() =>
                void onUpdatePreferences({
                  ...preferences,
                  dndEnabled: true,
                  dndUntil: new Date(Date.now() + 30 * 60_000).toISOString(),
                })
              }
            >
              30m
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="notifications-dnd-1h"
              className="h-6 px-1.5 text-10"
              onClick={() =>
                void onUpdatePreferences({
                  ...preferences,
                  dndEnabled: true,
                  dndUntil: new Date(Date.now() + 60 * 60_000).toISOString(),
                })
              }
            >
              {t("notifications.strategy.dnd1h")}
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="notifications-dnd-toggle"
              variant={preferences.dndEnabled ? "primary" : "outline"}
              className="h-6 px-2 text-11"
              onClick={() =>
                void onUpdatePreferences({
                  ...preferences,
                  dndEnabled: !preferences.dndEnabled,
                  dndUntil: null,
                })
              }
            >
              {preferences.dndEnabled
                ? t("bilingualR13R14.notifications.dndOn")
                : t("bilingualR13R14.notifications.dndOff")}
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 text-11 text-muted-foreground">
            <Moon className="h-3 w-3" />
            {t("notifications.strategy.quietHours")}
          </span>
          <Button
            type="button"
            size="sm"
            data-testid="notifications-quiet-hours-toggle"
            variant={preferences.quietHoursEnabled ? "secondary" : "outline"}
            className="h-6 px-2 text-11"
            onClick={() =>
              void onUpdatePreferences({
                ...preferences,
                quietHoursEnabled: !preferences.quietHoursEnabled,
              })
            }
          >
            {preferences.quietHoursEnabled
              ? t("bilingualR13R14.notifications.dndOn")
              : t("bilingualR13R14.notifications.dndOff")}
          </Button>
        </div>

        <div className="flex items-center justify-between gap-1" title={t("notifications.strategy.urgentHint")}>
          <span className="flex items-center gap-1 text-11 text-muted-foreground">
            <ShieldAlert className="h-3 w-3 text-primary" />
            {t("notifications.strategy.urgentBreakthrough")}
          </span>
          <Button
            type="button"
            size="sm"
            data-testid="notifications-urgent-breakthrough-toggle"
            variant={preferences.allowUrgentBreakthrough ? "secondary" : "outline"}
            className="h-6 px-2 text-11"
            onClick={() =>
              void onUpdatePreferences({
                ...preferences,
                allowUrgentBreakthrough: !preferences.allowUrgentBreakthrough,
              })
            }
          >
            {preferences.allowUrgentBreakthrough
              ? t("bilingualR13R14.notifications.dndOn")
              : t("bilingualR13R14.notifications.dndOff")}
          </Button>
        </div>
      </div>

      {/* 2. Sound & Desktop Push */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-border/60 pt-2">
        <Button
          type="button"
          size="sm"
          variant={preferences.soundEnabled ? "secondary" : "outline"}
          data-testid="notifications-sound-toggle"
          className="h-7 justify-between px-2 text-11"
          onClick={() =>
            void onUpdatePreferences({
              ...preferences,
              soundEnabled: !preferences.soundEnabled,
            })
          }
        >
          <span className="flex items-center gap-1 truncate">
            {preferences.soundEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
            {t("bilingualR13R14.notifications.soundLabel")}
          </span>
          <span>
            {preferences.soundEnabled
              ? t("bilingualR13R14.notifications.soundOn")
              : t("bilingualR13R14.notifications.soundMuted")}
          </span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant={preferences.desktopEnabled ? "secondary" : "outline"}
          data-testid="notifications-desktop-toggle"
          className="h-7 justify-between px-2 text-11"
          onClick={() => {
            void requestDesktopNotificationPermission().then((perm) => {
              void onUpdatePreferences({
                ...preferences,
                desktopEnabled: perm === "granted" ? !preferences.desktopEnabled : false,
              });
            });
          }}
        >
          <span className="truncate">{t("bilingualR13R14.notifications.desktopLabel")}</span>
          <span>
            {preferences.desktopEnabled
              ? t("bilingualR13R14.notifications.desktopAuthorized")
              : t("bilingualR13R14.notifications.desktopEnable")}
          </span>
        </Button>
      </div>

      {/* 3. Aliyun DirectMail Email Notification Strategy */}
      <div className="space-y-1.5 border-t border-border/60 pt-2">
        <div className="flex items-center gap-1.5 text-11 font-medium text-popover-foreground">
          <Mail className="h-3.5 w-3.5 text-primary" />
          <span>{t("notifications.strategy.emailHeading")}</span>
        </div>
        <div className="grid grid-cols-2 gap-1" role="group" aria-label={t("notifications.strategy.emailHeading")}>
          {EMAIL_MODES.map((mode) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              data-testid={`notifications-email-mode-${mode}`}
              variant={preferences.emailMode === mode ? "primary" : "outline"}
              className="h-6 justify-start truncate px-2 text-10"
              onClick={() => void onSetEmailMode(mode)}
            >
              {t(`notifications.strategy.emailMode.${mode}`)}
            </Button>
          ))}
        </div>

        {preferences.emailMode !== "off" && (
          <div className="space-y-1 pt-0.5">
            <span className="block text-10 text-muted-foreground">
              {t("notifications.strategy.emailKindsLabel")}
            </span>
            <div className="flex flex-wrap gap-1">
              {CONFIGURABLE_KINDS.map((kind) => {
                const enabled = preferences.emailKinds.includes(kind);
                return (
                  <Button
                    key={`email-${kind}`}
                    type="button"
                    size="sm"
                    data-testid={`notifications-email-kind-${kind}`}
                    variant={enabled ? "secondary" : "ghost"}
                    className={cn(
                      "h-6 rounded-full px-2 text-10",
                      !enabled && "text-muted-foreground",
                    )}
                    onClick={() => void onToggleEmailKind(kind)}
                  >
                    {t(`notifications.kind.${kind}`)}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 4. Per-Kind In-App Mute */}
      <div className="space-y-1 border-t border-border/60 pt-2">
        <span className="block text-10 text-muted-foreground">
          {t("notifications.strategy.mutedKindsLabel")}
        </span>
        <div className="flex flex-wrap gap-1">
          {CONFIGURABLE_KINDS.map((kind) => {
            const muted = preferences.mutedKinds.includes(kind);
            return (
              <Button
                key={`mute-${kind}`}
                type="button"
                size="sm"
                data-testid={`notifications-mute-kind-${kind}`}
                variant={muted ? "destructive" : "outline"}
                className="h-6 rounded-full px-2 text-10"
                onClick={() => void onToggleMutedKind(kind)}
              >
                {t(`notifications.kind.${kind}`)}
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
