"use client";

import * as React from "react";
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Cpu,
  Globe,
  HardDrive,
  Laptop,
  Layers,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  AIDT_PRESET_POLICY_LABELS,
  type AidtCloudVisibilityBadge,
} from "@repo/contracts/aidt-cloud-policy";
import type {
  CrossPlatformEntryMode,
  PlatformRuntimeEnv,
  PlatformTarget,
} from "@repo/contracts/cross-platform-capability-matrix";
import type {
  ConnectionModeValue,
  HostKindValue,
} from "@repo/contracts/deployment";
import type { ModelPolicyPreset } from "@repo/contracts/runtime-execution";
import { CrossPlatformCapabilityDrawer } from "./cross-platform-capability-drawer";
import { Button } from "@/components/ui/button";
import { detectClientPlatform } from "@/lib/desktop-update";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey, MessageParams } from "@/lib/i18n/messages";
import { shellRuntimeBilingualZhCN } from "@/lib/i18n/namespaces/shell-runtime-bilingual";
import { cn } from "@/lib/utils";

export type AiRuntimeBlockingReason =
  | "LOCAL_RUNTIME_NOT_RUNNING"
  | "LOCAL_MODEL_NOT_INSTALLED"
  | "CLOUD_AUTH_REQUIRED"
  | "INSUFFICIENT_DISK_SPACE"
  | "PRIVACY_LOCK_BLOCKED"
  | "OFFLINE";

export type AiRuntimeSyncStatus =
  | "unauthenticated-local"
  | "cloud-synced"
  | "offline-staging"
  | "conflict-copy"
  | "syncing";

export interface AiRuntimeStatusBarProps {
  readonly entrySurface: HostKindValue;
  readonly connectionMode: ConnectionModeValue;
  readonly preset: ModelPolicyPreset;
  readonly activeModelLabel: string;
  readonly visibilityBadge: AidtCloudVisibilityBadge;
  readonly visibilityLabel?: string;
  readonly blockingReason?: AiRuntimeBlockingReason | null;
  readonly blockingDetail?: string;
  readonly onRecoveryAction?: (reason: AiRuntimeBlockingReason) => void;
  readonly syncStatus: AiRuntimeSyncStatus;
  readonly capabilityPlatform?: PlatformTarget;
  readonly capabilityEnv?: PlatformRuntimeEnv;
  readonly showCapabilityMatrixTrigger?: boolean;
  readonly className?: string;
}

interface BlockingPresentation {
  readonly message: string;
  readonly actionLabel: string;
}

export const AI_RUNTIME_BLOCKING_META: Readonly<
  Record<AiRuntimeBlockingReason, BlockingPresentation>
> = {
  LOCAL_RUNTIME_NOT_RUNNING: {
    message: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.LOCAL_RUNTIME_NOT_RUNNING.message"],
    actionLabel: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.LOCAL_RUNTIME_NOT_RUNNING.action"],
  },
  LOCAL_MODEL_NOT_INSTALLED: {
    message: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.LOCAL_MODEL_NOT_INSTALLED.message"],
    actionLabel: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.LOCAL_MODEL_NOT_INSTALLED.action"],
  },
  CLOUD_AUTH_REQUIRED: {
    message: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.CLOUD_AUTH_REQUIRED.message"],
    actionLabel: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.CLOUD_AUTH_REQUIRED.action"],
  },
  INSUFFICIENT_DISK_SPACE: {
    message: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.INSUFFICIENT_DISK_SPACE.message"],
    actionLabel: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.INSUFFICIENT_DISK_SPACE.action"],
  },
  PRIVACY_LOCK_BLOCKED: {
    message: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.PRIVACY_LOCK_BLOCKED.message"],
    actionLabel: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.PRIVACY_LOCK_BLOCKED.action"],
  },
  OFFLINE: {
    message: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.OFFLINE.message"],
    actionLabel: shellRuntimeBilingualZhCN["shell.aiRuntime.blocking.OFFLINE.action"],
  },
};

export const AI_RUNTIME_SYNC_LABELS: Readonly<Record<AiRuntimeSyncStatus, string>> = {
  "unauthenticated-local": shellRuntimeBilingualZhCN["shell.aiRuntime.sync.unauthenticated-local"],
  "cloud-synced": shellRuntimeBilingualZhCN["shell.aiRuntime.sync.cloud-synced"],
  "offline-staging": shellRuntimeBilingualZhCN["shell.aiRuntime.sync.offline-staging"],
  "conflict-copy": shellRuntimeBilingualZhCN["shell.aiRuntime.sync.conflict-copy"],
  syncing: shellRuntimeBilingualZhCN["shell.aiRuntime.sync.syncing"],
};

const VISIBILITY_KEYS: Readonly<
  Record<AidtCloudVisibilityBadge, keyof typeof shellRuntimeBilingualZhCN>
> = {
  "local-default": "shell.aiRuntime.visibility.local-default",
  "explicit-cloud-authorized": "shell.aiRuntime.visibility.explicit-cloud-authorized",
  "explicit-cloud-overriding-preset-a": "shell.aiRuntime.visibility.explicit-cloud-overriding-preset-a",
  "explicit-private-authorized": "shell.aiRuntime.visibility.explicit-private-authorized",
  "blocked-fail-closed": "shell.aiRuntime.visibility.blocked-fail-closed",
};

const SYNC_KEYS: Readonly<Record<AiRuntimeSyncStatus, MessageKey>> = {
  "unauthenticated-local": "shell.aiRuntime.sync.unauthenticated-local",
  "cloud-synced": "shell.aiRuntime.sync.cloud-synced",
  "offline-staging": "shell.aiRuntime.sync.offline-staging",
  "conflict-copy": "shell.aiRuntime.sync.conflict-copy",
  syncing: "shell.aiRuntime.sync.syncing",
};

const PRESET_TITLE_KEYS: Readonly<Record<ModelPolicyPreset, MessageKey>> = {
  "local-only": "shell.aiRuntime.presetTitle.local-only",
  "hybrid-cn": "shell.aiRuntime.presetTitle.hybrid-cn",
  "hybrid-flagship": "shell.aiRuntime.presetTitle.hybrid-flagship",
  custom: "shell.aiRuntime.presetTitle.custom",
};

function formatEntryModeLabel(
  entrySurface: HostKindValue,
  connectionMode: ConnectionModeValue,
  t: (key: MessageKey, params?: MessageParams) => string,
): string {
  if (connectionMode === "guest-offline") {
    return t("shell.aiRuntime.entry.guestOffline");
  }
  if (entrySurface === "desktop") {
    return connectionMode === "cloud-online"
      ? t("shell.aiRuntime.entry.desktopOnline")
      : t("shell.aiRuntime.entry.desktopOffline");
  }
  return connectionMode === "cloud-online"
    ? t("shell.aiRuntime.entry.browserOnline")
    : t("shell.aiRuntime.entry.browserOffline");
}

function visibilityBadgeToneClass(badge: AidtCloudVisibilityBadge): string {
  switch (badge) {
    case "local-default":
      return "bg-success-tint text-success-tint-foreground border-success-tint-foreground/20";
    case "explicit-cloud-authorized":
    case "explicit-private-authorized":
      return "bg-ai-tint text-ai-tint-foreground border-ai-tint-foreground/20";
    case "explicit-cloud-overriding-preset-a":
      return "bg-warning-tint text-warning-tint-foreground border-warning-tint-foreground/25";
    case "blocked-fail-closed":
      return "bg-destructive/10 text-destructive border-destructive/30";
  }
}

function syncToneClass(syncStatus: AiRuntimeSyncStatus): string {
  switch (syncStatus) {
    case "cloud-synced":
      return "bg-success-tint text-success-tint-foreground border-success-tint-foreground/20";
    case "syncing":
      return "bg-ai-tint text-ai-tint-foreground border-ai-tint-foreground/20";
    case "offline-staging":
    case "conflict-copy":
      return "bg-warning-tint text-warning-tint-foreground border-warning-tint-foreground/25";
    case "unauthenticated-local":
      return "bg-muted text-muted-foreground border-border";
  }
}

export function AiRuntimeStatusBar({
  entrySurface,
  connectionMode,
  preset,
  activeModelLabel,
  visibilityBadge,
  visibilityLabel,
  blockingReason = null,
  blockingDetail,
  onRecoveryAction,
  syncStatus,
  capabilityPlatform,
  capabilityEnv,
  showCapabilityMatrixTrigger = true,
  className,
}: AiRuntimeStatusBarProps): React.ReactElement {
  const { t, locale } = useI18n();
  const [capabilityDrawerOpen, setCapabilityDrawerOpen] = React.useState(false);
  const presetMeta = AIDT_PRESET_POLICY_LABELS[preset];
  const entryModeLabel = formatEntryModeLabel(entrySurface, connectionMode, t);
  const capabilityEntryMode: CrossPlatformEntryMode =
    entrySurface === "browser"
      ? "browser-cloud"
      : connectionMode === "cloud-online"
        ? "desktop-hybrid"
        : "desktop-local";
  const resolvedCapabilityPlatform: PlatformTarget =
    capabilityPlatform ??
    (entrySurface === "browser"
      ? "browser-web"
      : detectClientPlatform() === "windows"
        ? "windows-desktop"
        : "macos-desktop");

  const defaultZhVisibility = shellRuntimeBilingualZhCN[VISIBILITY_KEYS[visibilityBadge]];
  const trimmedVisibility = visibilityLabel?.trim();
  const resolvedVisibilityLabel =
    !trimmedVisibility || (locale === "en" && trimmedVisibility === defaultZhVisibility)
      ? t(VISIBILITY_KEYS[visibilityBadge])
      : trimmedVisibility;

  const blockingMeta = blockingReason
    ? {
        message: t(`shell.aiRuntime.blocking.${blockingReason}.message`),
        actionLabel: t(`shell.aiRuntime.blocking.${blockingReason}.action`),
      }
    : null;
  const syncLabel = t(SYNC_KEYS[syncStatus]);
  const presetTooltip = locale === "en" ? t(PRESET_TITLE_KEYS[preset]) : presetMeta.title;

  const EntryIcon = entrySurface === "desktop" ? Laptop : Globe;
  const SyncIcon =
    syncStatus === "cloud-synced"
      ? Cloud
      : syncStatus === "syncing"
        ? RefreshCw
        : syncStatus === "conflict-copy"
          ? AlertTriangle
          : CloudOff;

  return (
    <section
      role="region"
      aria-label={t("shell.aiRuntime.ariaLabel")}
      data-testid="ai-runtime-status-bar"
      className={cn(
        "flex flex-col gap-2 rounded-card border border-border bg-card px-3 py-2 text-12 text-foreground",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="runtime-status-entry-mode"
            data-entry-surface={entrySurface}
            data-connection-mode={connectionMode}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-11 font-medium text-foreground"
          >
            <EntryIcon aria-hidden className="h-3.5 w-3.5 text-primary" />
            {entryModeLabel}
          </span>

          <div
            data-testid="runtime-status-model-policy"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span
              data-testid="runtime-status-preset"
              title={presetTooltip}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-11 font-semibold text-foreground"
            >
              {t("shell.aiRuntime.presetBadge", { code: presetMeta.code })}
            </span>
            <span
              data-testid="runtime-status-active-model"
              className="inline-flex items-center gap-1 text-11 font-medium text-foreground"
            >
              <Cpu aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
              {activeModelLabel}
            </span>
            <span
              data-testid="runtime-status-visibility-badge"
              data-badge={visibilityBadge}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-11 font-medium",
                visibilityBadgeToneClass(visibilityBadge),
              )}
            >
              {visibilityBadge === "blocked-fail-closed" ? (
                <ShieldAlert aria-hidden className="h-3 w-3" />
              ) : (
                <ShieldCheck aria-hidden className="h-3 w-3" />
              )}
              {resolvedVisibilityLabel}
            </span>
            {!presetMeta.allowSilentCloudFallback && (
              <span
                data-testid="runtime-status-no-silent-egress"
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-10 font-medium text-muted-foreground"
              >
                <Lock aria-hidden className="h-3 w-3" />
                {t("shell.aiRuntime.noSilentEgress")}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="runtime-status-sync"
            data-sync-status={syncStatus}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-11 font-medium",
              syncToneClass(syncStatus),
            )}
          >
            <SyncIcon
              aria-hidden
              className={cn("h-3 w-3", syncStatus === "syncing" && "animate-spin")}
            />
            {syncLabel}
          </span>
          {showCapabilityMatrixTrigger && (
            <button
              type="button"
              data-testid="open-capability-drawer-btn"
              aria-expanded={capabilityDrawerOpen}
              onClick={() => setCapabilityDrawerOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-11 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Layers aria-hidden className="h-3 w-3" />
              {t("shell.aiRuntime.capabilityMatrix")}
            </button>
          )}
        </div>
      </div>

      {showCapabilityMatrixTrigger && (
        <CrossPlatformCapabilityDrawer
          showTrigger={false}
          open={capabilityDrawerOpen}
          onOpenChange={setCapabilityDrawerOpen}
          platform={resolvedCapabilityPlatform}
          entryMode={capabilityEntryMode}
          env={capabilityEnv}
        />
      )}

      {blockingReason && blockingMeta && (
        <div
          role="alert"
          data-testid="runtime-status-blocking"
          data-blocking-reason={blockingReason}
          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warning-tint-foreground/25 bg-warning-tint px-2.5 py-1.5 text-11 text-warning-tint-foreground"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            {blockingReason === "INSUFFICIENT_DISK_SPACE" ? (
              <HardDrive aria-hidden className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {blockingDetail
                ? t("shell.aiRuntime.blockingWithDetail", {
                    message: blockingMeta.message,
                    detail: blockingDetail,
                  })
                : blockingMeta.message}
            </span>
          </span>

          {onRecoveryAction && (
            <Button
              type="button"
              size="xs"
              variant="primary"
              data-testid="runtime-status-recovery-btn"
              onClick={() => onRecoveryAction(blockingReason)}
            >
              {blockingMeta.actionLabel}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
