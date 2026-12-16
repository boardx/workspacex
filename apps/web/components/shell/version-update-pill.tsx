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
  isLocalCoreGatewayHost,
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
import { cn } from "@/lib/utils";

const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const UPDATE_POLL_INTERVAL_MS = 300;
const MAX_CONSECUTIVE_POLL_ERRORS = 3;

type ComponentRuntimePhase = "probing" | DesktopUpdateRuntimeMode;

function computeInitialRuntimePhase(): ComponentRuntimePhase {
  if (typeof window === "undefined") return "browser";
  return detectDesktopBridgeModeSync() ?? "browser";
}

function sanitizeDownloadState(
  nextState: UpdateDownloadState,
  expectedSha256?: string | null,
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
        ? "安装包 SHA-256 校验摘要不匹配，已阻止安装"
        : "安装包未通过 SHA-256 校验，已阻止安装",
    };
  }
  return nextState;
}

function isNativeMode(mode: ComponentRuntimePhase): mode is NativeUpdateExecutionMode {
  return mode === "tauri" || mode === "electron" || mode === "core";
}

/**
 * 桌面客户端专属版本提示按钮与一键直接升级弹层：
 * - 普通浏览器环境：直接返回 `null`，不渲染任何升级 UI，也不发起更新检查或定时器；
 * - 桌面客户端环境（Tauri / Electron / Rust Core Gateway）：
 *   自动按当前平台与 CPU 架构选取唯一匹配构件，点击即可走真实下载 → SHA-256 校验 → 安装重启流程，
 *   不再出现 Mac / Windows 平台选择项；并清晰处理「已是最新」「检查失败」「无适配构件」「下载/安装失败」状态。
 */
export function VersionUpdatePill({ className }: { className?: string }): React.ReactElement | null {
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
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);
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
        if (pollInFlightRef.current || pollGenerationRef.current !== generation) return;
        pollInFlightRef.current = true;
        void pollDesktopUpdateStatus(mode)
          .then((nextState) => {
            if (!mountedRef.current || pollGenerationRef.current !== generation) return;
            pollErrorCountRef.current = 0;
            if (!nextState) return;
            const sanitized = sanitizeDownloadState(nextState, targetShaRef.current);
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
              setDownloadState((prev) => ({
                status: "error",
                version: prev?.version ?? null,
                downloaded_bytes: prev?.downloaded_bytes ?? 0,
                total_bytes: prev?.total_bytes ?? 0,
                percent: prev?.percent ?? 0,
                filename: prev?.filename ?? null,
                error: err instanceof Error ? `更新状态查询失败：${err.message}` : "更新状态查询失败，请重试",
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
        const sanitized = sanitizeDownloadState(next.downloadState, next.sha256);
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
        const next = await checkWorkspaceXUpdate(targetMode);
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
        error: checkError || `当前平台/架构 (${platform}-${arch}) 暂无可用更新安装包`,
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
        const nextState = sanitizeDownloadState(rawNextState, targetSha256);
        setDownloadState(nextState);
        if (nextState.status === "downloading" || nextState.status === "verifying") {
          startPolling(result.mode);
        } else {
          stopPolling();
        }
      } else {
        setActionNotice(`已通过桌面端打开安装包下载：${targetFilename || targetVersion}`);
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
      downloadState?.status === "ready"
      && downloadState?.verified !== false
      && Boolean(normalizeExpectedSha256(downloadState?.sha256));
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
        error: "安装包未通过 SHA-256 校验，已拒绝安装",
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
          error: res.error || "安装启动失败，请重试",
        }));
      } else if (
        res.auto_install === false
        || res.dry_run === true
        || (execMode === "electron" && res.auto_install !== true)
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
        setActionNotice(`已打开安装包 ${targetFilename || targetVersion}，请按系统提示完成更新`);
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

  // 浏览器环境彻底不渲染客户端升级入口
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
      return isIndeterminate ? "正在下载…" : `下载中 ${percent}%`;
    }
    if (status === "verifying") {
      return "校验 SHA-256…";
    }
    if (status === "ready") {
      return execMode === "electron" ? "打开安装包" : "立即安装并重启";
    }
    if (status === "installing") {
      return execMode === "electron" ? "正在打开安装包…" : "正在自动替换并重启…";
    }
    if (status === "error") {
      return `重试升级到 v${targetVersion}`;
    }
    return `立即更新到 v${targetVersion}`;
  })();

  const progressText = (() => {
    if (status === "downloading") {
      const pair = formatBytesPair(downloadState?.downloaded_bytes ?? 0, downloadState?.total_bytes ?? 0);
      if (isIndeterminate) {
        return downloadState?.downloaded_bytes ? `下载中 · ${pair}` : "正在连接下载服务器…";
      }
      return downloadState?.total_bytes || downloadState?.downloaded_bytes
        ? `下载中 ${percent}% · ${pair}`
        : `下载中 ${percent}%…`;
    }
    if (status === "verifying") {
      return "校验 SHA-256…";
    }
    if (status === "ready") {
      const pair = formatBytesPair(downloadState?.downloaded_bytes ?? 0, downloadState?.total_bytes ?? 0);
      const hasVerifiedDigest =
        downloadState?.verified !== false && Boolean(normalizeExpectedSha256(downloadState?.sha256));
      return hasVerifiedDigest ? `校验通过 · ${pair}` : `等待校验 · ${pair}`;
    }
    if (status === "installing") {
      return execMode === "electron"
        ? "正在打开安装包，请稍候…"
        : "正在自动替换并重启，请稍候 3–10 秒…";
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
                ? `正在升级 v${targetVersion} (${percent}%)`
                : status === "ready"
                  ? `v${targetVersion} 已就绪 · 点击安装`
                  : `v${shortVersion} · 发现新版本 v${targetVersion}`}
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
          aria-label="WorkspaceX 客户端版本与自动更新"
          data-testid="version-update-popover"
          className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-lg"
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
                  ? `检测到新版本 v${state?.latestVersion}，可直接一键升级`
                  : checkError
                    ? "更新检查失败，请检查网络或稍后重试"
                    : "当前已是最新版本（自动检测已开启）"}
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭版本面板"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {state?.notes && (
            <p className="mt-2.5 rounded-lg border border-border-subtle bg-muted/40 p-2 text-11 leading-relaxed text-muted-foreground">
              {state.notes}
            </p>
          )}

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-11 text-muted-foreground">
              <CheckCircle2 aria-hidden className="h-3.5 w-3.5 text-primary" />
              {checkError ? "未获取到最新版本" : `最新 v${targetVersion}`}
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
              {checking ? "检测中…" : checkError ? "重新检查更新" : "检查更新"}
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
                    已匹配本机构件：{targetFilename}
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
                <span>当前客户端已是最新版本 v{shortVersion}，无需升级</span>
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
                      取消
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
                <span>{actionNotice}</span>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
