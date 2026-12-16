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

const DEFAULT_VISIBILITY_LABELS: Readonly<Record<AidtCloudVisibilityBadge, string>> = {
  "local-default": "本地默认（零外发）",
  "explicit-cloud-authorized": "已显式授权云端",
  "explicit-cloud-overriding-preset-a": "已显式授权云端（覆盖策略 A 本地默认）",
  "explicit-private-authorized": "已显式授权私有云",
  "blocked-fail-closed": "未授权已安全拦截（不自动外发）",
};

interface BlockingPresentation {
  readonly message: string;
  readonly actionLabel: string;
}

export const AI_RUNTIME_BLOCKING_META: Readonly<
  Record<AiRuntimeBlockingReason, BlockingPresentation>
> = {
  LOCAL_RUNTIME_NOT_RUNNING: {
    message: "本地运行时未启动（Ollama 离线）",
    actionLabel: "启动本地 Ollama",
  },
  LOCAL_MODEL_NOT_INSTALLED: {
    message: "本地模型尚未安装",
    actionLabel: "前往下载模型",
  },
  CLOUD_AUTH_REQUIRED: {
    message: "云端调用需本人确认授权，当前请求已安全拦截",
    actionLabel: "显式授权云端",
  },
  INSUFFICIENT_DISK_SPACE: {
    message: "本机磁盘空间不足，无法下载或加载模型",
    actionLabel: "清理磁盘空间",
  },
  PRIVACY_LOCK_BLOCKED: {
    message: "隐私锁已拦截外发请求（本地附件 / 敏感文档保护中）",
    actionLabel: "显式授权云端",
  },
  OFFLINE: {
    message: "当前处于离线状态，云端模型不可达",
    actionLabel: "重试连接",
  },
};

export const AI_RUNTIME_SYNC_LABELS: Readonly<Record<AiRuntimeSyncStatus, string>> = {
  "unauthenticated-local": "未登录 · 本地模式",
  "cloud-synced": "已注册 · 云端持久化",
  "offline-staging": "离线暂存待同步",
  "conflict-copy": "存在冲突副本",
  syncing: "同步中…",
};

function formatEntryModeLabel(
  entrySurface: HostKindValue,
  connectionMode: ConnectionModeValue,
): string {
  if (connectionMode === "guest-offline") {
    return "访客本地模式";
  }
  if (entrySurface === "desktop") {
    return connectionMode === "cloud-online"
      ? "桌面端 · 在线超集"
      : "桌面端 · 本地离线";
  }
  return connectionMode === "cloud-online"
    ? "浏览器端 · 在线"
    : "浏览器端 · 离线";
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
  const [capabilityDrawerOpen, setCapabilityDrawerOpen] = React.useState(false);
  const presetMeta = AIDT_PRESET_POLICY_LABELS[preset];
  const entryModeLabel = formatEntryModeLabel(entrySurface, connectionMode);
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
  const resolvedVisibilityLabel =
    visibilityLabel?.trim() || DEFAULT_VISIBILITY_LABELS[visibilityBadge];
  const blockingMeta = blockingReason
    ? AI_RUNTIME_BLOCKING_META[blockingReason]
    : null;
  const syncLabel = AI_RUNTIME_SYNC_LABELS[syncStatus];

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
      aria-label="AI 运行时状态栏"
      data-testid="ai-runtime-status-bar"
      className={cn(
        "flex flex-col gap-2 rounded-card border border-border bg-card px-3 py-2 text-12 text-foreground",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Pillar 1: Entry & Connection Mode */}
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

          {/* Pillar 2: Policy Preset, Active Model, Visibility Badge & No-Silent-Egress Guarantee */}
          <div
            data-testid="runtime-status-model-policy"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span
              data-testid="runtime-status-preset"
              title={presetMeta.title}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-11 font-semibold text-foreground"
            >
              策略 {presetMeta.code}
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
                无静默外发
              </span>
            )}
          </div>
        </div>

        {/* Pillar 4: Registered Cloud Sync Status & Optional Capability Matrix Trigger */}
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
              能力矩阵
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

      {/* Pillar 3: Offline / Failure State & Recovery Action */}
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
              {blockingMeta.message}
              {blockingDetail ? `：${blockingDetail}` : ""}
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
