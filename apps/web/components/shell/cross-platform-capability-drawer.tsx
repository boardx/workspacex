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
  PlatformTargetSchema,
  inferDefaultPlatformForEntryMode,
  resolvePlatformCapabilities,
  summarizePlatformCapabilities,
} from "@repo/contracts/cross-platform-capability-matrix";
import type {
  CapabilityResolutionReasonCode,
  CapabilitySupportTier,
  CapabilityVerificationStatus,
  CrossPlatformEntryMode,
  PlatformCapabilityId,
  PlatformRuntimeEnv,
  PlatformTarget,
  ResolvedCapabilityStatus,
  ResolvedPlatformCapability,
} from "@repo/contracts/cross-platform-capability-matrix";
import { detectClientPlatform } from "@/lib/desktop-update";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey, MessageParams } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";

const CAPABILITY_NAME_KEYS: Readonly<Record<PlatformCapabilityId, MessageKey>> = {
  skills: "shell.capDrawer.capName.skills",
  mcp: "shell.capDrawer.capName.mcp",
  "digital-experts": "shell.capDrawer.capName.digital-experts",
  "aidt-7step": "shell.capDrawer.capName.aidt-7step",
  "local-models-8": "shell.capDrawer.capName.local-models-8",
  "cloud-models-abcd": "shell.capDrawer.capName.cloud-models-abcd",
  "cloud-sync": "shell.capDrawer.capName.cloud-sync",
};

const PLATFORM_LABEL_KEYS: Readonly<Record<PlatformTarget, MessageKey>> = {
  "macos-desktop": "shell.capDrawer.platform.macos-desktop",
  "windows-desktop": "shell.capDrawer.platform.windows-desktop",
  "browser-web": "shell.capDrawer.platform.browser-web",
};

const ENTRY_MODE_LABEL_KEYS: Readonly<Record<CrossPlatformEntryMode, MessageKey>> = {
  "browser-cloud": "shell.capDrawer.entryMode.browser-cloud",
  "desktop-local": "shell.capDrawer.entryMode.desktop-local",
  "desktop-hybrid": "shell.capDrawer.entryMode.desktop-hybrid",
  "embedded-aidt": "shell.capDrawer.entryMode.embedded-aidt",
  "standalone-aidt": "shell.capDrawer.entryMode.standalone-aidt",
};

const SUPPORT_TIER_LABEL_KEYS: Readonly<Record<CapabilitySupportTier, MessageKey>> = {
  "offline-native": "shell.capDrawer.tier.offline-native",
  "requires-local-api": "shell.capDrawer.tier.requires-local-api",
  "requires-cloud-service": "shell.capDrawer.tier.requires-cloud-service",
  "degraded-fallback": "shell.capDrawer.tier.degraded-fallback",
  "not-implemented": "shell.capDrawer.tier.not-implemented",
};

const VERIFICATION_LABEL_KEYS: Readonly<Record<CapabilityVerificationStatus, MessageKey>> = {
  "synthetic-only": "shell.capDrawer.verification.synthetic-only",
  "untested-no-windows-host": "shell.capDrawer.verification.untested-no-windows-host",
  "untested-gui-blocked": "shell.capDrawer.verification.untested-gui-blocked",
};

const RESOLVED_STATUS_LABEL_KEYS: Readonly<Record<ResolvedCapabilityStatus, MessageKey>> = {
  available: "shell.capDrawer.status.available",
  degraded: "shell.capDrawer.status.degraded",
  unavailable: "shell.capDrawer.status.unavailable",
};

const SUPPORT_MODE_EXPLAIN_KEYS: Readonly<Record<CapabilitySupportTier, MessageKey>> = {
  "offline-native": "shell.capDrawer.modeExplain.offline-native",
  "requires-local-api": "shell.capDrawer.modeExplain.requires-local-api",
  "requires-cloud-service": "shell.capDrawer.modeExplain.requires-cloud-service",
  "degraded-fallback": "shell.capDrawer.modeExplain.degraded-fallback",
  "not-implemented": "shell.capDrawer.modeExplain.not-implemented",
};

const RUNTIME_DEPENDENCY_KEYS: Readonly<Record<string, MessageKey | undefined>> = {
  "apps/api": "shell.capDrawer.dep.apps/api",
  pglite: "shell.capDrawer.dep.pglite",
  "skill-sandbox": "shell.capDrawer.dep.skill-sandbox",
  "mcp-bridge": "shell.capDrawer.dep.mcp-bridge",
  "mcp-gateway": "shell.capDrawer.dep.mcp-gateway",
  ollama: "shell.capDrawer.dep.ollama",
  "aidt-engine": "shell.capDrawer.dep.aidt-engine",
  "local-model-store": "shell.capDrawer.dep.local-model-store",
  "cloud-api": "shell.capDrawer.dep.cloud-api",
  "cloud-auth-session": "shell.capDrawer.dep.cloud-auth-session",
  "local-sync-queue": "shell.capDrawer.dep.local-sync-queue",
  "desktop-host": "shell.capDrawer.dep.desktop-host",
};

const SHARED_HINT_REASON_KEYS: Readonly<Partial<Record<CapabilityResolutionReasonCode, MessageKey>>> = {
  READY_OFFLINE_NATIVE: "shell.capDrawer.hintReason.READY_OFFLINE_NATIVE",
  READY_LOCAL_API: "shell.capDrawer.hintReason.READY_LOCAL_API",
  READY_CLOUD_SERVICE: "shell.capDrawer.hintReason.READY_CLOUD_SERVICE",
  READY_CLOUD_SYNC: "shell.capDrawer.hintReason.READY_CLOUD_SYNC",
  LOCAL_MODELS_NOT_READY_CLOUD_EXPLICIT_ONLY:
    "shell.capDrawer.hintReason.LOCAL_MODELS_NOT_READY_CLOUD_EXPLICIT_ONLY",
  OFFLINE_LOCAL_ONLY_DEGRADED: "shell.capDrawer.hintReason.OFFLINE_LOCAL_ONLY_DEGRADED",
};

function localizeCapabilityUserHint(
  item: ResolvedPlatformCapability,
  locale: "zh-CN" | "en",
  t: (key: MessageKey, params?: MessageParams) => string,
): string {
  if (locale !== "en") {
    return item.userHint;
  }
  const sharedKey = SHARED_HINT_REASON_KEYS[item.reasonCode];
  if (sharedKey) {
    return t(sharedKey);
  }
  const cellKey = `shell.capDrawer.cellHint.${item.platform}.${item.capability}` as MessageKey;
  return t(cellKey);
}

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
      return "border-success/30 bg-success/10 text-success";
    case "degraded":
      return "border-warning/30 bg-warning-tint text-warning-tint-foreground";
    case "unavailable":
      return "border-destructive/30 bg-destructive/10 text-destructive";
  }
}

function tierBadgeStyle(tier: CapabilitySupportTier): string {
  switch (tier) {
    case "offline-native":
      return "border-primary/30 bg-primary/10 text-primary";
    case "requires-local-api":
      return "border-accent bg-accent text-accent-foreground";
    case "requires-cloud-service":
      return "border-secondary bg-secondary text-secondary-foreground";
    case "degraded-fallback":
      return "border-warning/30 bg-warning-tint text-warning-tint-foreground";
    case "not-implemented":
      return "border-border bg-muted text-muted-foreground";
  }
}

function verificationBadgeStyle(status: CapabilityVerificationStatus): string {
  switch (status) {
    case "untested-no-windows-host":
      return "border-warning/40 bg-warning-tint text-warning-tint-foreground";
    case "untested-gui-blocked":
      return "border-warning/30 bg-warning-tint text-warning-tint-foreground";
    case "synthetic-only":
      return "border-border bg-muted text-muted-foreground";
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
  const { t, locale } = useI18n();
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
              ? "border-warning/40 bg-warning-tint text-warning-tint-foreground hover:bg-warning/20"
              : "border-success/30 bg-success/10 text-success hover:bg-success/15",
          )}
        >
          <PlatformIcon platform={selectedPlatform} />
          <span>{t("shell.capDrawer.triggerLabel")}</span>
          <span data-testid="capability-trigger-summary" className="font-mono text-11 opacity-85">
            {summary.available}/{summary.total}
            {summary.degraded > 0 ? t("shell.capDrawer.triggerDegraded", { count: summary.degraded }) : ""}
            {summary.unavailable > 0 ? t("shell.capDrawer.triggerUnavailable", { count: summary.unavailable }) : ""}
            {summary.untestedWindowsCount > 0 ? t("shell.capDrawer.triggerWinUntested") : ""}
          </span>
        </button>
      )}

      {isOpen && (
        <div
          id="cross-platform-capability-drawer-panel"
          role="dialog"
          aria-modal="true"
          aria-label={t("shell.capDrawer.dialogAria")}
          data-testid="cross-platform-capability-drawer"
          data-platform={selectedPlatform}
          data-entry-mode={entryMode ?? "unspecified"}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l border-border bg-background text-foreground shadow-xl"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">{t("shell.capDrawer.heading")}</h2>
                <span
                  data-testid="capability-active-platform-badge"
                  className="inline-flex items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 text-11 font-medium"
                >
                  <PlatformIcon platform={selectedPlatform} />
                  {t(PLATFORM_LABEL_KEYS[selectedPlatform])}
                </span>
                {entryMode && (
                  <span
                    data-testid="capability-entry-mode-badge"
                    className="inline-flex items-center rounded border border-border bg-muted/60 px-1.5 py-0.5 text-11 text-muted-foreground"
                  >
                    {t(ENTRY_MODE_LABEL_KEYS[entryMode])}
                  </span>
                )}
              </div>
              <p data-testid="capability-drawer-summary" className="text-xs text-muted-foreground">
                {t("shell.capDrawer.summary", {
                  total: summary.total,
                  available: summary.available,
                  degraded: summary.degraded,
                  unavailable: summary.unavailable,
                })}
              </p>
            </div>
            <button
              type="button"
              data-testid="capability-drawer-close"
              aria-label={t("shell.capDrawer.closeAria")}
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
              aria-label={t("shell.capDrawer.tabsAria")}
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
                    <span>{t(PLATFORM_LABEL_KEYS[target])}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Live Runtime Environment Probes */}
          <div
            data-testid="capability-runtime-env-strip"
            className="grid grid-cols-2 gap-2 border-b border-border bg-muted/20 px-4 py-2.5 text-11 sm:grid-cols-4"
          >
            <div className="flex items-center gap-1.5" data-testid="env-probe-online">
              <Cloud aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>
                {env.online ? t("shell.capDrawer.probe.online") : t("shell.capDrawer.probe.offline")}
              </span>
            </div>
            <div className="flex items-center gap-1.5" data-testid="env-probe-local-api">
              <Server aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>
                {env.localApiReady
                  ? t("shell.capDrawer.probe.localApiReady")
                  : t("shell.capDrawer.probe.localApiStopped")}
              </span>
            </div>
            <div className="flex items-center gap-1.5" data-testid="env-probe-local-models">
              <Cpu aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>
                {env.localModelsReady
                  ? t("shell.capDrawer.probe.localModelsReady")
                  : t("shell.capDrawer.probe.localModelsNotReady")}
              </span>
            </div>
            <div className="flex items-center gap-1.5" data-testid="env-probe-cloud-auth">
              <ShieldAlert aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>
                {env.cloudAuthorized
                  ? t("shell.capDrawer.probe.cloudAuthorized")
                  : t("shell.capDrawer.probe.cloudUnauthorized")}
              </span>
            </div>
          </div>

          {/* Plain-language 3-mode distinction strip */}
          <div
            data-testid="capability-mode-legend"
            className="grid grid-cols-1 gap-1.5 border-b border-border bg-muted/10 px-4 py-2 text-11 text-muted-foreground sm:grid-cols-3"
          >
            <div data-testid="mode-pill-offline-native" className="flex items-start gap-1.5">
              <HardDrive aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                <strong className="text-foreground">{t("shell.capDrawer.legend.offlineTitle")}</strong>
                {t("shell.capDrawer.legend.offlineDesc")}
              </span>
            </div>
            <div data-testid="mode-pill-service-connection" className="flex items-start gap-1.5">
              <Server aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-foreground" />
              <span>
                <strong className="text-foreground">{t("shell.capDrawer.legend.serviceTitle")}</strong>
                {t("shell.capDrawer.legend.serviceDesc")}
              </span>
            </div>
            <div data-testid="mode-pill-graceful-degradation" className="flex items-start gap-1.5">
              <WifiOff aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              <span>
                <strong className="text-foreground">{t("shell.capDrawer.legend.degradedTitle")}</strong>
                {t("shell.capDrawer.legend.degradedDesc")}
              </span>
            </div>
          </div>

          {/* Windows Untested Banner */}
          {summary.untestedWindowsCount > 0 && (
            <div
              role="alert"
              data-testid="windows-untested-banner"
              className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-warning/40 bg-warning-tint px-3 py-2 text-xs text-warning-tint-foreground"
            >
              <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">{t("shell.capDrawer.winUntestedTitle")}</p>
                <p className="mt-0.5 opacity-90">
                  {t("shell.capDrawer.winUntestedBody", { count: summary.untestedWindowsCount })}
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
                        {t(CAPABILITY_NAME_KEYS[item.capability])}
                      </span>
                      <code className="rounded bg-muted px-1 py-0.5 text-10 text-muted-foreground">
                        {item.entryRoute}
                      </code>
                    </div>
                    <span
                      data-testid={`capability-status-badge-${item.capability}`}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-11 font-medium",
                        statusBadgeStyle(item.status),
                      )}
                    >
                      <StatusIcon status={item.status} />
                      {t(RESOLVED_STATUS_LABEL_KEYS[item.status])}
                    </span>
                  </div>

                  {/* Support Tier & Verification Badges */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      data-testid={`capability-tier-badge-${item.capability}`}
                      className={cn(
                        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-10 font-medium",
                        tierBadgeStyle(item.supportTier),
                      )}
                    >
                      <TierIcon tier={item.supportTier} />
                      {t(SUPPORT_TIER_LABEL_KEYS[item.supportTier])}
                    </span>
                    <span
                      data-testid={`capability-verification-badge-${item.capability}`}
                      className={cn(
                        "inline-flex items-center rounded border px-1.5 py-0.5 text-10 font-medium",
                        verificationBadgeStyle(item.verificationStatus),
                      )}
                    >
                      {t(VERIFICATION_LABEL_KEYS[item.verificationStatus])}
                    </span>
                    <span
                      data-testid={`capability-reason-code-${item.capability}`}
                      className="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-10 text-muted-foreground"
                    >
                      {item.reasonCode}
                    </span>
                  </div>

                  {/* Plain-language support mode distinction */}
                  <p
                    data-testid={`capability-mode-summary-${item.capability}`}
                    className="mt-2 text-11 font-medium text-foreground/85"
                  >
                    {t(SUPPORT_MODE_EXPLAIN_KEYS[item.supportTier])}
                  </p>

                  {/* Actionable User Guidance */}
                  <p
                    data-testid={`capability-user-hint-${item.capability}`}
                    className="mt-1 text-xs leading-relaxed text-muted-foreground"
                  >
                    {localizeCapabilityUserHint(item, locale, t)}
                  </p>

                  {/* Runtime Conditions (plain language, no internal repo paths) */}
                  <div className="mt-2 flex flex-wrap items-center gap-1 text-10 text-muted-foreground">
                    <span className="font-medium">{t("shell.capDrawer.requirementsPrefix")}</span>
                    {item.runtimeDependencies.map((dep) => {
                      const depKey = RUNTIME_DEPENDENCY_KEYS[dep];
                      return (
                        <span
                          key={dep}
                          data-dep={dep}
                          className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5"
                        >
                          {depKey ? t(depKey) : dep}
                        </span>
                      );
                    })}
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
