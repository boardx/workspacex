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
  detectClientPlatform,
  detectNativeUpdateMode,
  downloadOtherPlatformPackage,
  formatBytesPair,
  formatPlatformLabel,
  installDesktopUpdate,
  pollDesktopUpdateStatus,
  readCurrentVersionInfo,
  startDesktopUpdateDownload,
  WORKSPACEX_CURRENT_VERSION,
  WORKSPACEX_FALLBACK_DOWNLOADS,
  type DesktopUpdateCheckState,
  type NativeUpdateExecutionMode,
  type UpdateDownloadState,
} from "@/lib/desktop-update";
import { cn } from "@/lib/utils";

const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const UPDATE_POLL_INTERVAL_MS = 300;
const MAX_CONSECUTIVE_POLL_ERRORS = 3;

/**
 * 显眼的版本号徽章 + 一键无缝升级弹层（对齐 AIDT 的 files.workspacex.cn/latest.json 方案）。
 * 自动识别当前操作系统，提供单一主操作按钮；在 Tauri / Rust Core 环境内走应用内下载、校验与一键安装重启，
 * 在 Electron / 浏览器降级环境下触发真实下载并立即给出明确视觉反馈。
 */
export function VersionUpdatePill({ className }: { className?: string }): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [versionLabel, setVersionLabel] = React.useState<string>(WORKSPACEX_CURRENT_VERSION);
  const [state, setState] = React.useState<DesktopUpdateCheckState | null>(null);
  const [execMode, setExecMode] = React.useState<NativeUpdateExecutionMode | null>(null);
  const [downloadState, setDownloadState] = React.useState<UpdateDownloadState | null>(null);
  const [startingAction, setStartingAction] = React.useState(false);
  const [fallbackNotice, setFallbackNotice] = React.useState<string | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const pollTimerRef = React.useRef<number | null>(null);
  const pollInFlightRef = React.useRef(false);
  const pollGenerationRef = React.useRef(0);
  const pollErrorCountRef = React.useRef(0);
  const mountedRef = React.useRef(true);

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
            setDownloadState(nextState);
            if (nextState.status !== "downloading" && nextState.status !== "verifying") {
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

  const runCheck = React.useCallback(async () => {
    setChecking(true);
    try {
      const next = await checkWorkspaceXUpdate();
      if (!mountedRef.current) return;
      setVersionLabel(next.versionLabel || next.currentVersion);
      setState(next);
      if (next.downloadState && next.downloadState.status !== "idle") {
        setDownloadState(next.downloadState);
        const detectedMode = detectNativeUpdateMode();
        if (detectedMode) {
          setExecMode(detectedMode);
          if (next.downloadState.status === "downloading" || next.downloadState.status === "verifying") {
            startPolling(detectedMode);
          }
        }
      }
    } finally {
      if (mountedRef.current) {
        setChecking(false);
      }
    }
  }, [startPolling]);

  React.useEffect(() => {
    mountedRef.current = true;
    void readCurrentVersionInfo().then((info) => {
      if (mountedRef.current && info.label) setVersionLabel(info.label);
    });
    const initialTimer = window.setTimeout(() => {
      if (mountedRef.current) void runCheck();
    }, 1500);
    const interval = window.setInterval(() => {
      if (mountedRef.current) void runCheck();
    }, AUTO_CHECK_INTERVAL_MS);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      stopPolling();
    };
  }, [runCheck, stopPolling]);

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

  const hasUpdate = state?.hasUpdate ?? false;
  const platform = state?.platform ?? detectClientPlatform();
  const platforms = state?.platforms ?? WORKSPACEX_FALLBACK_DOWNLOADS;
  const currentPlatformInfo = platforms[platform];
  const otherPlatform = platform === "macos" ? "windows" : "macos";
  const otherPlatformInfo = platforms[otherPlatform];

  const shortVersion = versionLabel.replace(/^v/i, "").split(" ")[0] || WORKSPACEX_CURRENT_VERSION;
  const targetVersion = (hasUpdate ? state?.latestVersion : state?.latestVersion || shortVersion) || shortVersion;
  const targetUrl = state?.downloadUrl || currentPlatformInfo.url;
  const targetFilename = state?.filename || currentPlatformInfo.filename;
  const targetSha256 = state?.sha256 || currentPlatformInfo.sha256 || "";

  const status = downloadState?.status ?? "idle";
  const percent = Math.max(0, Math.min(100, Number(downloadState?.percent ?? 0)));

  const handleStartDownload = React.useCallback(async () => {
    if (startingAction) return;
    setStartingAction(true);
    setFallbackNotice(null);
    try {
      const result = await startDesktopUpdateDownload({
        url: targetUrl,
        version: targetVersion,
        filename: targetFilename,
        expectedSha256: targetSha256 || undefined,
      });
      if (!mountedRef.current) return;

      if (result.mode === "tauri" || result.mode === "electron" || result.mode === "core") {
        setExecMode(result.mode);
        const nextState: UpdateDownloadState = result.downloadState ?? {
          status: "downloading",
          version: targetVersion,
          downloaded_bytes: 0,
          total_bytes: state?.size ?? 0,
          percent: 0,
          filename: targetFilename,
        };
        setDownloadState(nextState);
        if (nextState.status === "downloading" || nextState.status === "verifying") {
          startPolling(result.mode);
        } else {
          stopPolling();
        }
      } else {
        setFallbackNotice(`已开始下载 ${targetFilename}…`);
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
        filename: targetFilename,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (mountedRef.current) {
        setStartingAction(false);
      }
    }
  }, [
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
    const cancelled = await cancelDesktopUpdateDownload(execMode).catch(() => null);
    if (!mountedRef.current) return;
    setDownloadState(
      cancelled ?? {
        status: "idle",
        version: targetVersion,
        downloaded_bytes: 0,
        total_bytes: 0,
        percent: 0,
        filename: targetFilename,
      },
    );
  }, [execMode, stopPolling, targetFilename, targetVersion]);

  const handleInstall = React.useCallback(async () => {
    if (!execMode || startingAction) return;
    setStartingAction(true);
    setFallbackNotice(null);
    setDownloadState((prev) => ({
      status: "installing",
      version: prev?.version ?? targetVersion,
      downloaded_bytes: prev?.downloaded_bytes ?? 0,
      total_bytes: prev?.total_bytes ?? 0,
      percent: 100,
      file_path: prev?.file_path ?? null,
      filename: prev?.filename ?? targetFilename,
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
          filename: prev?.filename ?? targetFilename,
          error: res.error || "安装启动失败，请重试",
        }));
      } else if (res.auto_install === false) {
        setDownloadState((prev) => ({
          status: "ready",
          version: prev?.version ?? targetVersion,
          downloaded_bytes: prev?.downloaded_bytes ?? 0,
          total_bytes: prev?.total_bytes ?? 0,
          percent: 100,
          file_path: res.file_path ?? prev?.file_path ?? null,
          filename: prev?.filename ?? targetFilename,
          sha256: prev?.sha256 ?? null,
        }));
        setFallbackNotice(`已打开安装包 ${targetFilename}，请按系统提示完成更新`);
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
        filename: prev?.filename ?? targetFilename,
        error: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      if (mountedRef.current) {
        setStartingAction(false);
      }
    }
  }, [downloadState?.file_path, execMode, startingAction, targetFilename, targetVersion]);

  const handleOtherPlatformDownload = React.useCallback(() => {
    setFallbackNotice(null);
    const filename = otherPlatformInfo.filename;
    downloadOtherPlatformPackage(otherPlatformInfo.url, filename);
    setFallbackNotice(`已开始下载 ${filename}…`);
  }, [otherPlatformInfo]);

  const isBusy =
    startingAction || status === "downloading" || status === "verifying" || status === "installing";

  const isIndeterminate = status === "downloading" && (downloadState?.total_bytes ?? 0) <= 0;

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
      return hasUpdate ? `重试更新到 v${targetVersion}` : `重试下载 v${shortVersion}`;
    }
    return hasUpdate ? `立即更新到 v${targetVersion}` : `重新下载当前版本 v${shortVersion}`;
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
      return downloadState?.sha256
        ? `校验通过 · ${pair}`
        : `下载完成 · ${pair}`;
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
          hasUpdate
            ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
            : "border-border bg-panel text-foreground hover:bg-accent",
        )}
      >
        {hasUpdate ? (
          <>
            <ArrowUpCircle aria-hidden className="h-3.5 w-3.5 shrink-0" />
            <span>v{shortVersion} · 发现新版本 v{state?.latestVersion}</span>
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
          aria-label="WorkspaceX 版本与自动更新"
          data-testid="version-update-popover"
          className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-13 font-semibold text-foreground">
                WorkspaceX v{shortVersion}
                <span className="ml-1.5 text-11 font-normal text-muted-foreground">
                  ({formatPlatformLabel(platform)})
                </span>
              </p>
              <p className="mt-0.5 text-11 text-muted-foreground">
                {hasUpdate
                  ? `检测到新版本 v${state?.latestVersion}，可一键自动更新`
                  : state?.error
                    ? "暂时无法连接更新服务，可手动重试或直接下载"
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
              最新 v{targetVersion}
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
              {checking ? "检测中…" : "检查更新"}
            </button>
          </div>

          <div className="mt-3 border-t border-border-subtle pt-3">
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
                hasUpdate || status === "ready"
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "border border-border bg-background text-foreground hover:bg-accent",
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
                  {status === "downloading" && execMode && (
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
                className="mt-2 flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-11 text-destructive"
              >
                <AlertCircle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{downloadState.error}</span>
              </p>
            )}

            {fallbackNotice && (
              <p
                data-testid="version-fallback-feedback"
                role="status"
                className="mt-2 flex items-center gap-1.5 rounded-md border border-border-subtle bg-muted/40 px-2 py-1.5 text-11 text-foreground"
              >
                <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{fallbackNotice}</span>
              </p>
            )}

            <details
              data-testid="version-other-platforms-details"
              className="mt-2.5 text-11 text-muted-foreground"
            >
              <summary className="cursor-pointer select-none text-11 text-muted-foreground transition-colors hover:text-foreground">
                其他系统安装包
              </summary>
              <div className="mt-1.5 pl-1">
                <button
                  type="button"
                  data-testid={`version-download-other-${otherPlatform}`}
                  onClick={handleOtherPlatformDownload}
                  className="inline-flex items-center gap-1 text-11 text-primary underline-offset-2 transition-colors hover:underline"
                >
                  <Download aria-hidden className="h-3 w-3" />
                  下载 {formatPlatformLabel(otherPlatform)} 安装包 (v{otherPlatformInfo.version})
                </button>
              </div>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
