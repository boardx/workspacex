"use client";

import * as React from "react";
import { ArrowUpCircle, CheckCircle2, Download, RefreshCw, Sparkles, X } from "lucide-react";
import {
  checkWorkspaceXUpdate,
  readCurrentVersionInfo,
  WORKSPACEX_CURRENT_VERSION,
  WORKSPACEX_FALLBACK_DOWNLOADS,
  type DesktopUpdateCheckState,
} from "@/lib/desktop-update";
import { cn } from "@/lib/utils";

const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;

/**
 * 显眼的版本号徽章 + 自动检测更新弹层（对齐 AIDT 的 files.workspacex.cn/latest.json 方案）。
 * 挂在顶栏右侧与本地版横幅中，全断点可见；启动后自动静默检测更新，有新版本时立即高亮提示。
 */
export function VersionUpdatePill({ className }: { className?: string }): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [versionLabel, setVersionLabel] = React.useState<string>(WORKSPACEX_CURRENT_VERSION);
  const [state, setState] = React.useState<DesktopUpdateCheckState | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  const runCheck = React.useCallback(async () => {
    setChecking(true);
    try {
      const next = await checkWorkspaceXUpdate();
      setVersionLabel(next.versionLabel || next.currentVersion);
      setState(next);
    } finally {
      setChecking(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    void readCurrentVersionInfo().then((info) => {
      if (active && info.label) setVersionLabel(info.label);
    });
    const initialTimer = window.setTimeout(() => {
      if (active) void runCheck();
    }, 1500);
    const interval = window.setInterval(() => {
      if (active) void runCheck();
    }, AUTO_CHECK_INTERVAL_MS);
    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [runCheck]);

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
  const platforms = state?.platforms ?? WORKSPACEX_FALLBACK_DOWNLOADS;
  const shortVersion = versionLabel.split(" ")[0] || WORKSPACEX_CURRENT_VERSION;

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
          aria-label="WorkspaceX 版本与桌面端下载"
          data-testid="version-update-popover"
          className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-13 font-semibold text-foreground">WorkspaceX v{versionLabel}</p>
              <p className="mt-0.5 text-11 text-muted-foreground">
                {hasUpdate
                  ? `检测到新版本 v${state?.latestVersion}，建议立即更新`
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
              {hasUpdate ? `最新 v${state?.latestVersion}` : `最新 v${state?.latestVersion ?? shortVersion}`}
            </span>
            <button
              type="button"
              data-testid="version-check-now-btn"
              disabled={checking}
              onClick={() => { void runCheck(); }}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-11 font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
            >
              <RefreshCw aria-hidden className={cn("h-3 w-3", checking && "animate-spin")} />
              {checking ? "检测中…" : "检查更新"}
            </button>
          </div>

          <div className="mt-3 border-t border-border-subtle pt-3">
            <p className="mb-2 text-11 font-medium text-muted-foreground">
              桌面端安装包下载（files.workspacex.cn）
            </p>
            <div className="flex flex-col gap-1.5">
              <a
                href={platforms.macos.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="version-download-macos"
                className="inline-flex items-center justify-between rounded-lg border border-border bg-background px-2.5 py-1.5 text-12 font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Download aria-hidden className="h-3.5 w-3.5 text-primary" />
                  macOS (Apple 芯片)
                </span>
                <span className="text-10 text-muted-foreground">v{platforms.macos.version}</span>
              </a>
              <a
                href={platforms.windows.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="version-download-windows"
                className="inline-flex items-center justify-between rounded-lg border border-border bg-background px-2.5 py-1.5 text-12 font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Download aria-hidden className="h-3.5 w-3.5 text-primary" />
                  Windows (64 位)
                </span>
                <span className="text-10 text-muted-foreground">v{platforms.windows.version}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
