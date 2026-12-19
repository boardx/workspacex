"use client";

import * as React from "react";
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import {
  cancelDesktopUpdateDownload,
  checkWorkspaceXUpdate,
  detectClientArch,
  detectClientPlatform,
  detectDesktopBridgeModeSync,
  formatBytesPair,
  formatPlatformArchLabel,
  installDesktopUpdate,
  normalizeExpectedSha256,
  pollDesktopUpdateStatus,
  readCurrentVersionInfo,
  resolveDesktopUpdateRuntime,
  startDesktopUpdateDownload,
  WORKSPACEX_CURRENT_VERSION,
  type DesktopUpdateCheckState,
  type DesktopUpdateRuntimeMode,
  type NativeUpdateExecutionMode,
  type UpdateDownloadState,
} from "@/lib/desktop-update";
import type { Locale } from "@/lib/i18n/locale";
import { translate, type MessageKey, type MessageParams } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const UPDATE_POLL_INTERVAL_MS = 300;
const MAX_CONSECUTIVE_POLL_ERRORS = 3;

type ComponentRuntimePhase = "probing" | DesktopUpdateRuntimeMode;

type ActionNoticeState = {
  readonly key: MessageKey;
  readonly params?: MessageParams;
};

function computeInitialRuntimePhase(): ComponentRuntimePhase {
  if (typeof window === "undefined") return "browser";
  return detectDesktopBridgeModeSync() ?? "browser";
}

function sanitizeDownloadState(
  nextState: UpdateDownloadState,
  expectedSha256: string | null | undefined,
  locale: Locale,
): UpdateDownloadState {
  if (nextState.status !== "ready") return nextState;
  const actualSha = normalizeExpectedSha256(nextState.sha256);
  const expectedSha = normalizeExpectedSha256(expectedSha256);
  const digestMatches = !expectedSha || actualSha === expectedSha;
  if (nextState.verified === false || !actualSha || !digestMatches) {
    return {
      ...nextState,
      status: "error",
      file_path: null,
      sha256: null,
      verified: false,
      percent: 0,
      error: !digestMatches
        ? translate(locale, "shell.updater.shaMismatchBlocked")
        : translate(locale, "shell.updater.shaUnverifiedBlocked"),
    };
  }
  return nextState;
}

function isNativeMode(mode: ComponentRuntimePhase): mode is NativeUpdateExecutionMode {
  return mode === "tauri" || mode === "electron" || mode === "core";
}

/**
 * Desktop client version indicator and 1-click upgrade popover.
 * Returns null in normal web browsers without probing local update endpoints.
 */
export function VersionUpdatePill({
  className,
  align = "left",
}: {
  className?: string;
  align?: "left" | "right";
}): React.ReactElement | null {
  const { t, locale } = useI18n();
  const localeRef = React.useRef<Locale>(locale);
  localeRef.current = locale;

  const [runtimePhase, setRuntimePhase] = React.useState<ComponentRuntimePhase>(computeInitialRuntimePhase);
  const [open, setOpen] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [versionLabel, setVersionLabel] = React.useState<string>(WORKSPACEX_CURRENT_VERSION);
  const [state, setState] = React.useState<DesktopUpdateCheckState | null>(null);
  const [execMode, setExecMode] = React.useState<NativeUpdateExecutionMode | null>(() => {
    const initial = computeInitialRuntimePhase();
    return isNativeMode(initial) ? initial : null;
  });
  const [downloadState, setDownloadState] = React.useState<UpdateDownloadState | null>(null);
  const [startingAction, setStartingAction] = React.useState(false);
  const [actionNotice, setActionNotice] = React.useState<ActionNoticeState | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const pollTimerRef = React.useRef<number | null>(null);
  const pollInFlightRef = React.useRef(false);
  const pollGenerationRef = React.useRef(0);
  const pollErrorCountRef = React.useRef(0);
  const mountedRef = React.useRef(true);
  const runtimePhaseRef = React.useRef<ComponentRuntimePhase>(runtimePhase);
  runtimePhaseRef.current = runtimePhase;

  const stopPolling = React.useCallback(() => {
    pollGenerationRef.current += 1;
    pollInFlightRef.current = false;
    pollErrorCountRef.current = 0;
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const startPolling = React.useCallback(
    (mode: NativeUpdateExecutionMode) => {
      stopPolling();
      const generation = pollGenerationRef.current;
      pollTimerRef.current = window.setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
        if (pollInFlightRef.current || pollGenerationRef.current !== generation) return;
        pollInFlightRef.current = true;
        void pollDesktopUpdateStatus(mode)
          .then((nextState) => {
            if (!mountedRef.current || pollGenerationRef.current !== generation) return;
            pollErrorCountRef.current = 0;
            if (!nextState) return;
            const sanitized = sanitizeDownloadState(nextState, targetShaRef.current, localeRef.current);
            setDownloadState(sanitized);
            if (sanitized.status !== "downloading" && sanitized.status !== "verifying") {
              stopPolling();
            }
          })
          .catch((err) => {
            if (!mountedRef.current || pollGenerationRef.current !== generation) return;
            pollErrorCountRef.current += 1;
            if (pollErrorCountRef.current >= MAX_CONSECUTIVE_POLL_ERRORS) {
              stopPolling();
              const errMsg =
                err instanceof Error
                  ? translate(localeRef.current, "shell.updater.pollFailedDetail", { error: err.message })
                  : translate(localeRef.current, "shell.updater.pollFailedGeneric");
              setDownloadState((prev) => ({
                status: "error",
                version: prev?.version ?? null,
                downloaded_bytes: prev?.downloaded_bytes ?? 0,
                total_bytes: prev?.total_bytes ?? 0,
                percent: prev?.percent ?? 0,
                filename: prev?.filename ?? null,
                error: errMsg,
              }));
            }
          })
          .finally(() => {
            if (pollGenerationRef.current === generation) {
              pollInFlightRef.current = false;
            }
          });
      }, UPDATE_POLL_INTERVAL_MS);
    },
    [stopPolling],
  );

  const applyCheckResult = React.useCallback(
    (next: DesktopUpdateCheckState, mode: DesktopUpdateRuntimeMode) => {
      setVersionLabel(next.versionLabel || next.currentVersion);
      setState(next);
      if (next.downloadState && next.downloadState.status !== "idle") {
        const sanitized = sanitizeDownloadState(next.downloadState, next.sha256, localeRef.current);
        setDownloadState(sanitized);
        if (isNativeMode(mode)) {
          setExecMode(mode);
          if (sanitized.status === "downloading" || sanitized.status === "verifying") {
            startPolling(mode);
          }
        }
      }
    },
    [startPolling],
  );

  const runCheck = React.useCallback(
    async (explicitMode?: DesktopUpdateRuntimeMode) => {
      const currentPhase = runtimePhaseRef.current;
      const targetMode = explicitMode ?? (currentPhase === "probing" ? undefined : currentPhase);
      if (!targetMode || targetMode === "browser") return;
      setChecking(true);
      try {
        const next = await checkWorkspaceXUpdate(targetMode, localeRef.current);
        if (!mountedRef.current) return;
        applyCheckResult(next, targetMode);
      } finally {
        if (mountedRef.current) {
          setChecking(false);
        }
      }
    },
    [applyCheckResult],
  );

  React.useEffect(() => {
    mountedRef.current = true;
    let initialTimer: number | null = null;
    let interval: number | null = null;

    void resolveDesktopUpdateRuntime().then(({ mode, initialCheck }) => {
      if (!mountedRef.current) return;
      setRuntimePhase(mode);
      if (mode === "browser") {
        setExecMode(null);
        return;
      }
      if (isNativeMode(mode)) {
        setExecMode(mode);
      }
      if (initialCheck) {
        applyCheckResult(initialCheck, mode);
      } else {
        void readCurrentVersionInfo().then((info) => {
          if (mountedRef.current && info.label) setVersionLabel(info.label);
        });
        initialTimer = window.setTimeout(() => {
          if (mountedRef.current) void runCheck(mode);
        }, 1500);
      }
      interval = window.setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
        if (mountedRef.current) void runCheck(mode);
      }, AUTO_CHECK_INTERVAL_MS);
    });

    return () => {
      mountedRef.current = false;
      if (initialTimer !== null) window.clearTimeout(initialTimer);
      if (interval !== null) window.clearInterval(interval);
      stopPolling();
    };
  }, [applyCheckResult, runCheck, stopPolling]);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const isDesktopClient = runtimePhase !== "browser" && runtimePhase !== "probing";
  const hasUpdate = state?.hasUpdate ?? false;
  const platform = state?.platform ?? detectClientPlatform();
  const arch = state?.arch ?? detectClientArch(platform);
  const shortVersion = versionLabel.replace(/^v/i, "").split(" ")[0] || WORKSPACEX_CURRENT_VERSION;
  const targetVersion = (hasUpdate ? state?.latestVersion : state?.latestVersion || shortVersion) || shortVersion;
  const targetUrl = state?.downloadUrl ?? "";
  const targetFilename = state?.filename ?? "";
  const targetSha256 = state?.sha256 ?? "";
  const targetShaRef = React.useRef<string>(targetSha256);
  targetShaRef.current = targetSha256;
  const checkError = state?.error ?? null;

  const status = downloadState?.status ?? "idle";
  const percent = Math.max(0, Math.min(100, Number(downloadState?.percent ?? 0)));

  const handleStartDownload = React.useCallback(async () => {
    if (startingAction || !isDesktopClient) return;
    if (!targetUrl) {
      setDownloadState({
        status: "error",
        version: targetVersion,
        downloaded_bytes: 0,
        total_bytes: 0,
        percent: 0,
        filename: targetFilename || null,
        error:
          checkError ||
          translate(localeRef.current, "shell.updater.noPackageForHost", { platform, arch }),
      });
      return;
    }
    setStartingAction(true);
    setActionNotice(null);
    try {
      const result = await startDesktopUpdateDownload({
        url: targetUrl,
        version: targetVersion,
        filename: targetFilename || undefined,
        expectedSha256: targetSha256 || undefined,
        runtimeMode: runtimePhase,
        locale: localeRef.current,
      });
      if (!mountedRef.current) return;

      if (result.mode === "tauri" || result.mode === "electron" || result.mode === "core") {
        setExecMode(result.mode);
        const rawNextState: UpdateDownloadState = result.downloadState ?? {
          status: "downloading",
          version: targetVersion,
          downloaded_bytes: 0,
          total_bytes: state?.size ?? 0,
          percent: 0,
          filename: targetFilename || null,
        };
        const nextState = sanitizeDownloadState(rawNextState, targetSha256, localeRef.current);
        setDownloadState(nextState);
        if (nextState.status === "downloading" || nextState.status === "verifying") {
          startPolling(result.mode);
        } else {
          stopPolling();
        }
      } else {
        setActionNotice({
          key: "shell.updater.openedViaDesktop",
          params: { target: targetFilename || targetVersion },
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      stopPolling();
      setDownloadState({
        status: "error",
        version: targetVersion,
        downloaded_bytes: 0,
        total_bytes: 0,
        percent: 0,
        filename: targetFilename || null,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (mountedRef.current) {
        setStartingAction(false);
      }
    }
  }, [
    arch,
    checkError,
    isDesktopClient,
    platform,
    runtimePhase,
    startingAction,
    state?.size,
    startPolling,
    stopPolling,
    targetFilename,
    targetSha256,
    targetUrl,
    targetVersion,
  ]);

  const handleCancelDownload = React.useCallback(async () => {
    if (!execMode) return;
    stopPolling();
    setActionNotice(null);
    const cancelled = await cancelDesktopUpdateDownload(execMode).catch(() => null);
    if (!mountedRef.current) return;
    setDownloadState(
      cancelled?.status === "idle"
        ? cancelled
        : {
            status: "idle",
            version: targetVersion,
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            filename: targetFilename || null,
          },
    );
  }, [execMode, stopPolling, targetFilename, targetVersion]);

  const handleInstall = React.useCallback(async () => {
    if (!execMode || startingAction) return;
    const isVerifiedReady =
      downloadState?.status === "ready" &&
      downloadState?.verified !== false &&
      Boolean(normalizeExpectedSha256(downloadState?.sha256));
    if (!isVerifiedReady) {
      setDownloadState((prev) => ({
        status: "error",
        version: prev?.version ?? targetVersion,
        downloaded_bytes: prev?.downloaded_bytes ?? 0,
        total_bytes: prev?.total_bytes ?? 0,
        percent: 0,
        file_path: null,
        filename: prev?.filename ?? (targetFilename || null),
        sha256: null,
        verified: false,
        error: translate(localeRef.current, "shell.updater.shaUnverifiedRejected"),
      }));
      return;
    }
    setStartingAction(true);
    setActionNotice(null);
    setDownloadState((prev) => ({
      status: "installing",
      version: prev?.version ?? targetVersion,
      downloaded_bytes: prev?.downloaded_bytes ?? 0,
      total_bytes: prev?.total_bytes ?? 0,
      percent: 100,
      file_path: prev?.file_path ?? null,
      filename: prev?.filename ?? (targetFilename || null),
      sha256: prev?.sha256 ?? null,
    }));
    try {
      const res = await installDesktopUpdate(execMode, downloadState?.file_path);
      if (!mountedRef.current) return;
      if (!res.ok) {
        setDownloadState((prev) => ({
          status: "error",
          version: prev?.version ?? targetVersion,
          downloaded_bytes: prev?.downloaded_bytes ?? 0,
          total_bytes: prev?.total_bytes ?? 0,
          percent: 0,
          file_path: prev?.file_path ?? null,
          filename: prev?.filename ?? (targetFilename || null),
          error: res.error || translate(localeRef.current, "shell.updater.installStartFailed"),
        }));
      } else if (
        res.auto_install === false ||
        res.dry_run === true ||
        (execMode === "electron" && res.auto_install !== true)
      ) {
        setDownloadState((prev) => ({
          status: "ready",
          version: prev?.version ?? targetVersion,
          downloaded_bytes: prev?.downloaded_bytes ?? 0,
          total_bytes: prev?.total_bytes ?? 0,
          percent: 100,
          file_path: res.file_path ?? prev?.file_path ?? null,
          filename: prev?.filename ?? (targetFilename || null),
          sha256: prev?.sha256 ?? null,
          verified: true,
        }));
        setActionNotice({
          key: "shell.updater.openedInstaller",
          params: { target: targetFilename || targetVersion },
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setDownloadState((prev) => ({
        status: "error",
        version: prev?.version ?? targetVersion,
        downloaded_bytes: prev?.downloaded_bytes ?? 0,
        total_bytes: prev?.total_bytes ?? 0,
        percent: 0,
        file_path: prev?.file_path ?? null,
        filename: prev?.filename ?? (targetFilename || null),
        error: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      if (mountedRef.current) {
        setStartingAction(false);
      }
    }
  }, [
    downloadState?.file_path,
    downloadState?.sha256,
    downloadState?.status,
    downloadState?.verified,
    execMode,
    startingAction,
    targetFilename,
    targetVersion,
  ]);

  if (!isDesktopClient) {
    return null;
  }

  const isBusy =
    startingAction || status === "downloading" || status === "verifying" || status === "installing";

  const isIndeterminate = status === "downloading" && (downloadState?.total_bytes ?? 0) <= 0;
  const hasActiveUpgradeFlow = status !== "idle";
  const showUpgradeAction = (hasUpdate && Boolean(targetUrl)) || hasActiveUpgradeFlow;

  const primaryButtonLabel = (() => {
    if (status === "downloading") {
      return isIndeterminate
        ? t("shell.updater.btn.downloadingIndeterminate")
        : t("shell.updater.btn.downloadingPercent", { percent });
    }
    if (status === "verifying") {
      return t("shell.updater.btn.verifying");
    }
    if (status === "ready") {
      return execMode === "electron"
        ? t("shell.updater.btn.openInstaller")
        : t("shell.updater.btn.installRestart");
    }
    if (status === "installing") {
      return execMode === "electron"
        ? t("shell.updater.btn.openingInstaller")
        : t("shell.updater.btn.replacingRestarting");
    }
    if (status === "error") {
      return t("shell.updater.btn.retryVersion", { version: targetVersion });
    }
    return t("shell.updater.btn.updateNowVersion", { version: targetVersion });
  })();

  const progressText = (() => {
    if (status === "downloading") {
      const pair = formatBytesPair(downloadState?.downloaded_bytes ?? 0, downloadState?.total_bytes ?? 0);
      if (isIndeterminate) {
        return downloadState?.downloaded_bytes
          ? t("shell.updater.progress.downloadingBytes", { pair })
          : t("shell.updater.progress.connecting");
      }
      return downloadState?.total_bytes || downloadState?.downloaded_bytes
        ? t("shell.updater.progress.downloadingPercentBytes", { percent, pair })
        : t("shell.updater.progress.downloadingPercentOnly", { percent });
    }
    if (status === "verifying") {
      return t("shell.updater.progress.verifying");
    }
    if (status === "ready") {
      const pair = formatBytesPair(downloadState?.downloaded_bytes ?? 0, downloadState?.total_bytes ?? 0);
      const hasVerifiedDigest =
        downloadState?.verified !== false && Boolean(normalizeExpectedSha256(downloadState?.sha256));
      return hasVerifiedDigest
        ? t("shell.updater.progress.verifiedBytes", { pair })
        : t("shell.updater.progress.waitingVerifyBytes", { pair });
    }
    if (status === "installing") {
      return execMode === "electron"
        ? t("shell.updater.progress.openingInstallerWait")
        : t("shell.updater.progress.replacingWait");
    }
    return null;
  })();

  const progressWidth =
    status === "verifying"
      ? 99
      : status === "ready" || status === "installing"
        ? 100
        : isIndeterminate
          ? 35
          : percent;

  return (
    <div ref={rootRef} className={cn("relative shrink-0", className)}>
      <button
        type="button"
        data-testid="topbar-version-badge"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-11 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          hasUpdate || status === "ready"
            ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
            : "border-border bg-panel text-foreground hover:bg-accent",
        )}
      >
        {hasUpdate || status === "ready" ? (
          <>
            <ArrowUpCircle aria-hidden className="h-3.5 w-3.5 shrink-0" />
            <span>
              {status === "downloading"
                ? t("shell.updater.badge.downloading", { version: targetVersion, percent })
                : status === "ready"
                  ? t("shell.updater.badge.ready", { version: targetVersion })
                  : t("shell.updater.badge.available", {
                      current: shortVersion,
                      latest: targetVersion,
                    })}
            </span>
          </>
        ) : (
          <>
            <Sparkles aria-hidden className="h-3 w-3 shrink-0 text-primary" />
            <span>v{shortVersion}</span>
          </>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("shell.updater.dialogAria")}
          data-testid="version-update-popover"
          className={cn(
            "absolute top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-13 font-semibold text-foreground">
                WorkspaceX v{shortVersion}
                <span className="ml-1.5 text-11 font-normal text-muted-foreground">
                  ({formatPlatformArchLabel(platform, arch)})
                </span>
              </p>
              <p className="mt-0.5 text-11 text-muted-foreground">
                {hasUpdate
                  ? t("shell.updater.subtitleAvailable", {
                      version: state?.latestVersion ?? targetVersion,
                    })
                  : checkError
                    ? t("shell.updater.subtitleError")
                    : t("shell.updater.subtitleUpToDate")}
              </p>
            </div>
            <button
              type="button"
              aria-label={t("shell.updater.closeAria")}
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {hasUpdate && state?.notes && (
            <p className="mt-2.5 rounded-lg border border-border-subtle bg-muted/40 p-2 text-11 leading-relaxed text-muted-foreground">
              {state.notes}
            </p>
          )}

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-11 text-muted-foreground">
              <CheckCircle2 aria-hidden className="h-3.5 w-3.5 text-primary" />
              {checkError
                ? t("shell.updater.latestUnavailable")
                : t("shell.updater.latestVersion", { version: hasUpdate ? targetVersion : shortVersion })}
            </span>
            <button
              type="button"
              data-testid="version-check-now-btn"
              disabled={checking || isBusy}
              onClick={() => {
                void runCheck();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-11 font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground"
            >
              <RefreshCw aria-hidden className={cn("h-3 w-3", checking && "animate-spin")} />
              {checking
                ? t("shell.updater.checking")
                : checkError
                  ? t("shell.updater.recheck")
                  : t("shell.updater.check")}
            </button>
          </div>

          <div className="mt-3 border-t border-border-subtle pt-3">
            {showUpgradeAction ? (
              <>
                {targetFilename && (
                  <p
                    data-testid="version-matched-artifact"
                    className="mb-2 truncate text-11 text-muted-foreground"
                    title={targetFilename}
                  >
                    {t("shell.updater.matchedArtifact", { filename: targetFilename })}
                  </p>
                )}
                <button
                  type="button"
                  data-testid="version-primary-update-btn"
                  disabled={isBusy}
                  onClick={() => {
                    if (status === "ready") {
                      void handleInstall();
                    } else {
                      void handleStartDownload();
                    }
                  }}
                  className={cn(
                    "inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-12 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground",
                    "bg-primary text-primary-foreground hover:bg-primary/90",
                  )}
                >
                  {status === "downloading" || status === "verifying" || status === "installing" || startingAction ? (
                    <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                  ) : status === "ready" ? (
                    <RotateCw aria-hidden className="h-3.5 w-3.5" />
                  ) : (
                    <Download aria-hidden className="h-3.5 w-3.5" />
                  )}
                  <span>{primaryButtonLabel}</span>
                </button>
              </>
            ) : checkError ? (
              <p
                data-testid="version-check-error"
                role="alert"
                className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-11 text-destructive"
              >
                <AlertCircle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{checkError}</span>
              </p>
            ) : (
              <p
                data-testid="version-up-to-date-notice"
                className="flex items-center gap-1.5 rounded-md border border-border-subtle bg-muted/40 px-2.5 py-2 text-11 text-muted-foreground"
              >
                <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{t("shell.updater.upToDateNotice", { version: shortVersion })}</span>
              </p>
            )}

            {progressText && (
              <div className="mt-2.5 space-y-1.5" data-testid="version-update-progress">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    role="progressbar"
                    aria-valuenow={isIndeterminate ? undefined : progressWidth}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className={cn(
                      "h-full rounded-full bg-primary transition-[width] duration-base",
                      isIndeterminate && "animate-pulse",
                    )}
                    style={{ width: `${progressWidth}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p
                    data-testid="version-update-status-text"
                    className="text-11 text-muted-foreground"
                  >
                    {progressText}
                  </p>
                  {(status === "downloading" || status === "ready") && execMode && (
                    <button
                      type="button"
                      data-testid="version-cancel-download-btn"
                      onClick={() => {
                        void handleCancelDownload();
                      }}
                      className="shrink-0 text-11 text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("shell.updater.cancel")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {status === "error" && downloadState?.error && (
              <p
                data-testid="version-update-error"
                role="alert"
                className="mt-2 flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-11 text-destructive"
              >
                <AlertCircle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{downloadState.error}</span>
              </p>
            )}

            {actionNotice && (
              <p
                data-testid="version-fallback-feedback"
                role="status"
                className="mt-2 flex items-center gap-1.5 rounded-md border border-border-subtle bg-muted/40 px-2 py-1.5 text-11 text-foreground"
              >
                <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{t(actionNotice.key, actionNotice.params)}</span>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
