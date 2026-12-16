"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  Globe,
  HardDrive,
  Laptop,
  Monitor,
  Server,
  ShieldAlert,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import {
  ENTRY_MODE_LABELS,
  PLATFORM_TARGET_LABELS,
  PlatformTargetSchema,
  RESOLVED_STATUS_LABELS,
  SUPPORT_TIER_LABELS,
  VERIFICATION_STATUS_LABELS,
  inferDefaultPlatformForEntryMode,
  resolvePlatformCapabilities,
  summarizePlatformCapabilities,
} from "@repo/contracts/cross-platform-capability-matrix";
import type {
  CapabilitySupportTier,
  CapabilityVerificationStatus,
  CrossPlatformEntryMode,
  PlatformCapabilityId,
  PlatformRuntimeEnv,
  PlatformTarget,
  ResolvedCapabilityStatus,
} from "@repo/contracts/cross-platform-capability-matrix";
import { detectClientPlatform } from "@/lib/desktop-update";
import { cn } from "@/lib/utils";

const CAPABILITY_FRIENDLY_NAMES: Readonly<Record<PlatformCapabilityId, string>> = {
  skills: "技能（Skills）",
  mcp: "MCP 工具连接",
  "digital-experts": "数字专家（Digital Experts）",
  "aidt-7step": "AIDT 7 步创新工作流",
  "local-models-8": "本地 8 款模型",
  "cloud-models-abcd": "云端显式路由（A/B/C/D 策略）",
  "cloud-sync": "云端同步",
};

const SUPPORT_MODE_EXPLANATIONS: Readonly<Record<CapabilitySupportTier, string>> = {
  "offline-native": "真正离线可用：无需联网即可在本机完整运行，数据不离开这台电脑",
  "requires-local-api": "需连接本机服务：依赖桌面客户端自带的本地服务，绝不悄悄发往云端",
  "requires-cloud-service": "需连接云端服务：需保持联网并经本人登录或明确授权后才调用云端",
  "degraded-fallback": "离线优雅降级：断网或未登录时先安全保存在本机，恢复连接后自动同步",
  "not-implemented": "当前端不支持：网页浏览器无法直接运行本机模型，请切换至桌面客户端",
};

const RUNTIME_DEPENDENCY_LABELS: Readonly<Record<string, string>> = {
  "apps/api": "桌面本机服务",
  pglite: "本机离线数据存储",
  "skill-sandbox": "技能安全运行环境",
  "mcp-bridge": "本机工具连接服务",
  "mcp-gateway": "云端工具连接服务",
  ollama: "本机模型运行服务",
  "aidt-engine": "AIDT 本机工作流服务",
  "local-model-store": "本机 8 款模型库",
  "cloud-api": "云端在线服务",
  "cloud-auth-session": "账号登录与本人授权",
  "local-sync-queue": "本机离线暂存队列",
  "desktop-host": "桌面客户端环境",
};

/** Fail-closed default environment when caller does not supply live runtime probes. */
const FAIL_CLOSED_DEFAULT_ENV: PlatformRuntimeEnv = {
  online: false,
  localApiReady: false,
  localModelsReady: false,
  cloudAuthorized: false,
};

export interface CrossPlatformCapabilityDrawerProps {
  readonly platform?: PlatformTarget;
  readonly entryMode?: CrossPlatformEntryMode;
  readonly env?: PlatformRuntimeEnv;
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly allowPlatformSwitch?: boolean;
  readonly showTrigger?: boolean;
  readonly className?: string;
}

function statusBadgeStyle(status: ResolvedCapabilityStatus): string {
  switch (status) {
    case "available":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "degraded":
      return "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "unavailable":
      return "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300";
  }
}

function tierBadgeStyle(tier: CapabilitySupportTier): string {
  switch (tier) {
    case "offline-native":
      return "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    case "requires-local-api":
      return "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300";
    case "requires-cloud-service":
      return "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
    case "degraded-fallback":
      return "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "not-implemented":
      return "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300";
  }
}

function verificationBadgeStyle(status: CapabilityVerificationStatus): string {
  switch (status) {
    case "untested-no-windows-host":
      return "border-orange-500/40 bg-orange-500/15 text-orange-800 dark:text-orange-300";
    case "untested-gui-blocked":
      return "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "synthetic-only":
      return "border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300";
  }
}

function StatusIcon({ status }: { status: ResolvedCapabilityStatus }): React.ReactElement {
  switch (status) {
    case "available":
      return <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0" />;
    case "degraded":
      return <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />;
    case "unavailable":
      return <XCircle aria-hidden className="h-3.5 w-3.5 shrink-0" />;
  }
}

function TierIcon({ tier }: { tier: CapabilitySupportTier }): React.ReactElement {
  switch (tier) {
    case "offline-native":
      return <HardDrive aria-hidden className="h-3 w-3 shrink-0" />;
    case "requires-local-api":
      return <Server aria-hidden className="h-3 w-3 shrink-0" />;
    case "requires-cloud-service":
      return <Cloud aria-hidden className="h-3 w-3 shrink-0" />;
    case "degraded-fallback":
      return <WifiOff aria-hidden className="h-3 w-3 shrink-0" />;
    case "not-implemented":
      return <ShieldAlert aria-hidden className="h-3 w-3 shrink-0" />;
  }
}

function PlatformIcon({ platform }: { platform: PlatformTarget }): React.ReactElement {
  switch (platform) {
    case "macos-desktop":
      return <Laptop aria-hidden className="h-3.5 w-3.5 shrink-0" />;
    case "windows-desktop":
      return <Monitor aria-hidden className="h-3.5 w-3.5 shrink-0" />;
    case "browser-web":
      return <Globe aria-hidden className="h-3.5 w-3.5 shrink-0" />;
  }
}

export function CrossPlatformCapabilityDrawer({
  platform,
  entryMode,
  env = FAIL_CLOSED_DEFAULT_ENV,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  allowPlatformSwitch = true,
  showTrigger = true,
  className,
}: CrossPlatformCapabilityDrawerProps): React.ReactElement {
  const detectedDesktopOs = detectClientPlatform() === "windows" ? "windows" : "macos";
  const initialPlatform: PlatformTarget =
    platform ??
    (entryMode
      ? inferDefaultPlatformForEntryMode(entryMode, detectedDesktopOs)
      : detectedDesktopOs === "windows"
        ? "windows-desktop"
        : "macos-desktop");

  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const [selectedPlatform, setSelectedPlatform] = React.useState<PlatformTarget>(initialPlatform);

  React.useEffect(() => {
    setSelectedPlatform(initialPlatform);
  }, [initialPlatform]);

  const isOpen = controlledOpen ?? uncontrolledOpen;
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, setOpen]);

  const resolved = React.useMemo(
    () => resolvePlatformCapabilities(selectedPlatform, env),
    [selectedPlatform, env],
  );
  const summary = React.useMemo(
    () => summarizePlatformCapabilities(resolved),
    [resolved],
  );

  return (
    <div className={cn("relative inline-flex items-center", className)}>
      {showTrigger && (
        <button
          type="button"
          data-testid="capability-drawer-trigger"
          aria-expanded={isOpen}
          aria-controls="cross-platform-capability-drawer-panel"
          onClick={() => setOpen(!isOpen)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
            summary.hasAnyGap
              ? "border-amber-500/40 bg-amber-500/10 text-amber-800 hover:bg-amber-500/15 dark:text-amber-200"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-200",
          )}
        >
          <PlatformIcon platform={selectedPlatform} />
          <span>能力状态</span>
          <span data-testid="capability-trigger-summary" className="font-mono text-[11px] opacity-85">
            {summary.available}/{summary.total}
            {summary.degraded > 0 ? ` · ${summary.degraded} 降级` : ""}
            {summary.unavailable > 0 ? ` · ${summary.unavailable} 不可用` : ""}
            {summary.untestedWindowsCount > 0 ? " · Win 未实机验证" : ""}
          </span>
        </button>
      )}

      {isOpen && (
        <div
          id="cross-platform-capability-drawer-panel"
          role="dialog"
          aria-modal="true"
          aria-label="跨平台能力状态抽屉"
          data-testid="cross-platform-capability-drawer"
          data-platform={selectedPlatform}
          data-entry-mode={entryMode ?? "unspecified"}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l border-border bg-background text-foreground shadow-xl"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">跨平台能力状态矩阵</h2>
                <span
                  data-testid="capability-active-platform-badge"
                  className="inline-flex items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium"
                >
                  <PlatformIcon platform={selectedPlatform} />
                  {PLATFORM_TARGET_LABELS[selectedPlatform]}
                </span>
                {entryMode && (
                  <span
                    data-testid="capability-entry-mode-badge"
                    className="inline-flex items-center rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                  >
                    {ENTRY_MODE_LABELS[entryMode]}
                  </span>
                )}
              </div>
              <p data-testid="capability-drawer-summary" className="text-xs text-muted-foreground">
                共 {summary.total} 项能力：可用 {summary.available} · 降级 {summary.degraded} · 不可用{" "}
                {summary.unavailable}
              </p>
            </div>
            <button
              type="button"
              data-testid="capability-drawer-close"
              aria-label="关闭能力状态抽屉"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>

          {/* Optional Platform Comparison Tabs */}
          {allowPlatformSwitch && (
            <div
              role="tablist"
              aria-label="切换查看平台"
              className="flex items-center gap-1 border-b border-border bg-muted/30 px-4 py-2"
            >
              {PlatformTargetSchema.options.map((target) => {
                const active = target === selectedPlatform;
                return (
                  <button
                    key={target}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`capability-platform-tab-${target}`}
                    onClick={() => setSelectedPlatform(target)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      active
                        ? "bg-background text-foreground shadow-sm ring-1 ring-border"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <PlatformIcon platform={target} />
                    <span>{PLATFORM_TARGET_LABELS[target]}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Live Runtime Environment Probes */}
          <div
            data-testid="capability-runtime-env-strip"
            className="grid grid-cols-2 gap-2 border-b border-border bg-muted/20 px-4 py-2.5 text-[11px] sm:grid-cols-4"
          >
            <div className="flex items-center gap-1.5" data-testid="env-probe-online">
              <Cloud aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>网络：{env.online ? "在线" : "离线"}</span>
            </div>
            <div className="flex items-center gap-1.5" data-testid="env-probe-local-api">
              <Server aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>本机服务：{env.localApiReady ? "就绪" : "未启动"}</span>
            </div>
            <div className="flex items-center gap-1.5" data-testid="env-probe-local-models">
              <Cpu aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>本地模型：{env.localModelsReady ? "就绪" : "未就绪"}</span>
            </div>
            <div className="flex items-center gap-1.5" data-testid="env-probe-cloud-auth">
              <ShieldAlert aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>云端授权：{env.cloudAuthorized ? "已授权" : "未授权"}</span>
            </div>
          </div>

          {/* Plain-language 3-mode distinction strip (Offline vs Service Connection vs Graceful Degradation) */}
          <div
            data-testid="capability-mode-legend"
            className="grid grid-cols-1 gap-1.5 border-b border-border bg-muted/10 px-4 py-2 text-[11px] text-muted-foreground sm:grid-cols-3"
          >
            <div data-testid="mode-pill-offline-native" className="flex items-start gap-1.5">
              <HardDrive aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>
                <strong className="text-foreground">真正离线可用</strong>：断网照常运行，数据留在本机
              </span>
            </div>
            <div data-testid="mode-pill-service-connection" className="flex items-start gap-1.5">
              <Server aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>
                <strong className="text-foreground">需连接服务</strong>：需启动本机服务或联网显式授权
              </span>
            </div>
            <div data-testid="mode-pill-graceful-degradation" className="flex items-start gap-1.5">
              <WifiOff aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong className="text-foreground">离线优雅降级</strong>：断网本地暂存，恢复后自动续传
              </span>
            </div>
          </div>

          {/* Windows Untested Banner */}
          {summary.untestedWindowsCount > 0 && (
            <div
              role="alert"
              data-testid="windows-untested-banner"
              className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-xs text-orange-900 dark:text-orange-200"
            >
              <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">Windows 未实机验证（untested-no-windows-host）</p>
                <p className="mt-0.5 opacity-90">
                  当前矩阵中 {summary.untestedWindowsCount} 项 Windows 桌面端能力仅完成契约与合成测试，尚未在真实
                  Windows 宿主机完成打包与端到端验收。
                </p>
              </div>
            </div>
          )}

          {/* Capability List */}
          <div className="flex-1 overflow-y-auto px-4 py-3">
            <ul data-testid="capability-list" className="space-y-2.5">
              {resolved.map((item) => (
                <li
                  key={item.capability}
                  data-testid={`capability-row-${item.capability}`}
                  data-status={item.status}
                  data-tier={item.supportTier}
                  data-reason={item.reasonCode}
                  data-verification={item.verificationStatus}
                  className="rounded-lg border border-border bg-card p-3 text-card-foreground"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold">
                        {CAPABILITY_FRIENDLY_NAMES[item.capability] ?? item.label}
                      </span>
                      <code className="rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                        {item.entryRoute}
                      </code>
                    </div>
                    <span
                      data-testid={`capability-status-badge-${item.capability}`}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                        statusBadgeStyle(item.status),
                      )}
                    >
                      <StatusIcon status={item.status} />
                      {RESOLVED_STATUS_LABELS[item.status]}
                    </span>
                  </div>

                  {/* Support Tier & Verification Badges */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      data-testid={`capability-tier-badge-${item.capability}`}
                      className={cn(
                        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium",
                        tierBadgeStyle(item.supportTier),
                      )}
                    >
                      <TierIcon tier={item.supportTier} />
                      {SUPPORT_TIER_LABELS[item.supportTier]}
                    </span>
                    <span
                      data-testid={`capability-verification-badge-${item.capability}`}
                      className={cn(
                        "inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium",
                        verificationBadgeStyle(item.verificationStatus),
                      )}
                    >
                      {VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                    </span>
                    <span
                      data-testid={`capability-reason-code-${item.capability}`}
                      className="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                    >
                      {item.reasonCode}
                    </span>
                  </div>

                  {/* Plain-language support mode distinction */}
                  <p
                    data-testid={`capability-mode-summary-${item.capability}`}
                    className="mt-2 text-[11px] font-medium text-foreground/85"
                  >
                    {SUPPORT_MODE_EXPLANATIONS[item.supportTier]}
                  </p>

                  {/* Actionable User Guidance */}
                  <p
                    data-testid={`capability-user-hint-${item.capability}`}
                    className="mt-1 text-xs leading-relaxed text-muted-foreground"
                  >
                    {item.userHint}
                  </p>

                  {/* Runtime Conditions (plain language, no internal repo paths) */}
                  <div className="mt-2 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                    <span className="font-medium">运行条件：</span>
                    {item.runtimeDependencies.map((dep) => (
                      <span
                        key={dep}
                        data-dep={dep}
                        className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5"
                      >
                        {RUNTIME_DEPENDENCY_LABELS[dep] ?? dep}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
