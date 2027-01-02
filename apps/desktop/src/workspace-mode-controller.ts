/**
 * In-window dual-mode workspace controller (Phase 22 F05 / #8104).
 *
 * Keeps the local workspace alive inside the persistent BrowserWindow's main webContents
 * (preserving local project state, DOM state, local session, and local-only preload APIs),
 * while mounting an isolated WebContentsView (`partition: "persist:online"`, NO preload)
 * plus a compact top return bar inside the same window when switching to the online workspace.
 *
 * Security & isolation invariants:
 * 1. `onlineContentView` uses `partition: "persist:online"` and NEVER loads a preload script,
 *    so online views receive zero local-only preload APIs and zero local session cookies/storage.
 * 2. Switching back to local detaches the online overlay views without reloading `win.webContents`,
 *    preserving the user's last local project state.
 * 3. When the online workspace is unreachable (`did-fail-load` or `loadURL` rejection), both the
 *    top bar and the in-window offline screen keep a visible, one-click local return entry.
 */
import { shell, WebContentsView, type BrowserWindow } from "electron";
import { parseOnlineWorkspaceUrl } from "./workspace-model-navigation";

export const ONLINE_SESSION_PARTITION = "persist:online";
export const ONLINE_BAR_HEIGHT = 40;
export const ONLINE_MODE_ACTION_ORIGIN = "https://workspacex-mode.invalid"; // egress-allowed: RFC 2606 .invalid 合成动作源，由主进程 will-navigate 拦截，绝不出网

export type WorkspaceMode = "local" | "online";
export type OnlineWorkspaceStatus = "idle" | "loading" | "ready" | "offline";

export interface WorkspaceModeState {
  readonly mode: WorkspaceMode;
  readonly onlineUrl: string | null;
  readonly onlineStatus: OnlineWorkspaceStatus;
  readonly lastError: string | null;
}

export interface WorkspaceSwitchResult {
  readonly ok: boolean;
  readonly mode: WorkspaceMode;
  readonly onlineUrl: string | null;
  readonly error?: string;
}

export interface WorkspaceModeController {
  getState(): WorkspaceModeState;
  switchToOnline(requestedUrl?: unknown): Promise<WorkspaceSwitchResult>;
  switchToLocal(): WorkspaceSwitchResult;
  retryOnline(): Promise<WorkspaceSwitchResult>;
  dispose(): void;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[ch] ?? ch));
}

export function onlineBarDataUrl(
  onlineUrl: string,
  status: OnlineWorkspaceStatus,
  error: string | null,
): string {
  let hostLabel = onlineUrl;
  try {
    hostLabel = new URL(onlineUrl).host;
  } catch {
    hostLabel = onlineUrl;
  }
  const badgeText = status === "offline"
    ? "在线工作区暂时不可达"
    : status === "loading"
      ? "正在连接在线工作区…"
      : "在线工作区 · 独立会话";
  const badgeColor = status === "offline" ? "#b45309" : "#047857";
  const badgeBg = status === "offline" ? "#fef3c7" : "#d1fae5";
  const detail = status === "offline" && error ? `（${error}）` : "";
  const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    body{margin:0;height:${ONLINE_BAR_HEIGHT}px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 14px;background:#f8fafc;border-bottom:1px solid #e2e8f0;font:12px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:#0f172a;user-select:none}
    .left{display:flex;align-items:center;gap:8px;min-width:0}
    .badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-weight:600;background:${badgeBg};color:${badgeColor};white-space:nowrap}
    .host{color:#475569;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
    a.btn{display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:6px;text-decoration:none;font-weight:600;font-size:12px;border:1px solid #cbd5e1;background:#fff;color:#0f172a}
    a.btn:hover{background:#f1f5f9}
    a.btn.primary{background:#0f172a;border-color:#0f172a;color:#fff}
    a.btn.primary:hover{background:#1e293b}
  </style><body>
    <div class="left">
      <span class="badge">${escapeHtml(badgeText)}</span>
      <span class="host">${escapeHtml(hostLabel)}${escapeHtml(detail)}</span>
    </div>
    <div class="actions">
      ${status === "offline" ? `<a class="btn" data-action="retry-online" href="${ONLINE_MODE_ACTION_ORIGIN}/retry">重试在线连接</a>` : ""}
      <a class="btn primary" data-action="switch-local" href="${ONLINE_MODE_ACTION_ORIGIN}/local">返回本机工作区</a>
    </div>
  </body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

export function offlineFallbackDataUrl(onlineUrl: string, error: string): string {
  const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><title>在线工作区暂时不可达</title><style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#f8fafc;color:#0f172a;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
    .card{max-width:460px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:24px;box-shadow:0 4px 16px rgba(15,23,42,.06)}
    h1{margin:0 0 8px;font-size:18px;font-weight:600}
    p{margin:0 0 12px;color:#475569;font-size:13px}
    .meta{margin:0 0 18px;padding:10px 12px;border-radius:8px;background:#f1f5f9;color:#334155;font:12px ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}
    .actions{display:flex;flex-wrap:wrap;gap:10px}
    a.btn{display:inline-flex;align-items:center;justify-content:center;padding:8px 14px;border-radius:8px;text-decoration:none;font-weight:600;font-size:13px;border:1px solid #cbd5e1;background:#fff;color:#0f172a}
    a.btn.primary{background:#0f172a;border-color:#0f172a;color:#fff}
  </style><body><div class="card">
    <h1>在线工作区暂时无法连接</h1>
    <p>你的本机工作区、模型与当前项目状态均已完整保留，可以立即切回继续离线工作。</p>
    <div class="meta">${escapeHtml(onlineUrl)}<br>${escapeHtml(error)}</div>
    <div class="actions">
      <a class="btn primary" data-action="switch-local" href="${ONLINE_MODE_ACTION_ORIGIN}/local">返回本机工作区</a>
      <a class="btn" data-action="retry-online" href="${ONLINE_MODE_ACTION_ORIGIN}/retry">重试连接在线工作区</a>
    </div>
  </div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

export function createWorkspaceModeController(
  win: BrowserWindow,
  options: { defaultOnlineUrl?: string | null } = {},
): WorkspaceModeController {
  let mode: WorkspaceMode = "local";
  let onlineUrl: string | null = parseOnlineWorkspaceUrl(options.defaultOnlineUrl ?? null);
  let loadedOnlineUrl: string | null = null;
  let onlineStatus: OnlineWorkspaceStatus = "idle";
  let lastError: string | null = null;
  let showingOfflinePage = false;
  let attached = false;
  let disposed = false;

  let onlineBarView: WebContentsView | null = null;
  let onlineContentView: WebContentsView | null = null;

  const syncBounds = (): void => {
    if (disposed || !attached || win.isDestroyed() || !onlineBarView || !onlineContentView) return;
    const { width, height } = win.getContentBounds();
    const barHeight = Math.min(ONLINE_BAR_HEIGHT, Math.max(0, height));
    onlineBarView.setBounds({ x: 0, y: 0, width, height: barHeight });
    onlineContentView.setBounds({
      x: 0,
      y: barHeight,
      width,
      height: Math.max(0, height - barHeight),
    });
  };

  const renderBar = (): void => {
    if (disposed || !onlineBarView || !onlineUrl) return;
    void onlineBarView.webContents
      .loadURL(onlineBarDataUrl(onlineUrl, onlineStatus, lastError))
      .catch(() => undefined);
  };

  const handleModeActionUrl = (destination: string): boolean => {
    if (!destination.startsWith(`${ONLINE_MODE_ACTION_ORIGIN}/`)) return false;
    const action = destination.slice(`${ONLINE_MODE_ACTION_ORIGIN}/`.length);
    if (action === "local") {
      switchToLocal();
      return true;
    }
    if (action === "retry") {
      void retryOnline();
      return true;
    }
    return true;
  };

  const showOfflineState = (targetUrl: string, reason: string): void => {
    onlineStatus = "offline";
    lastError = reason;
    showingOfflinePage = true;
    renderBar();
    if (!disposed && onlineContentView) {
      void onlineContentView.webContents
        .loadURL(offlineFallbackDataUrl(targetUrl, reason))
        .catch(() => undefined);
    }
  };

  const ensureOnlineViews = (): void => {
    if (onlineBarView && onlineContentView) return;

    onlineBarView = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    onlineBarView.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    onlineBarView.webContents.on("will-navigate", (event, destination) => {
      event.preventDefault();
      handleModeActionUrl(destination);
    });

    // Security invariant: NO preload script and isolated `persist:online` session partition.
    onlineContentView = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        partition: ONLINE_SESSION_PARTITION,
      },
    });
    onlineContentView.webContents.setWindowOpenHandler(({ url }) => {
      if (onlineUrl && URL.canParse(url) && new URL(url).origin === new URL(onlineUrl).origin) {
        void onlineContentView?.webContents.loadURL(url).catch(() => undefined);
        return { action: "deny" };
      }
      if (parseOnlineWorkspaceUrl(url)) {
        void shell.openExternal(url);
      }
      return { action: "deny" };
    });
    onlineContentView.webContents.on("will-navigate", (event, destination) => {
      if (destination.startsWith(`${ONLINE_MODE_ACTION_ORIGIN}/`)) {
        event.preventDefault();
        handleModeActionUrl(destination);
      }
    });
    onlineContentView.webContents.on("did-finish-load", () => {
      if (disposed || showingOfflinePage || !onlineUrl) return;
      onlineStatus = "ready";
      lastError = null;
      renderBar();
    });
    onlineContentView.webContents.on(
      "did-fail-load",
      (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (disposed || !isMainFrame || errorCode === -3) return;
        if (validatedURL.startsWith("data:")) return;
        showOfflineState(onlineUrl ?? validatedURL, errorDescription || `ERR_${errorCode}`);
      },
    );
  };

  const attachOnlineViews = (): void => {
    if (disposed || attached || win.isDestroyed() || !onlineBarView || !onlineContentView) return;
    win.contentView.addChildView(onlineBarView);
    win.contentView.addChildView(onlineContentView);
    attached = true;
    syncBounds();
  };

  const detachOnlineViews = (): void => {
    if (!attached || win.isDestroyed()) {
      attached = false;
      return;
    }
    if (onlineBarView) win.contentView.removeChildView(onlineBarView);
    if (onlineContentView) win.contentView.removeChildView(onlineContentView);
    attached = false;
  };

  const onResize = (): void => {
    syncBounds();
  };
  win.on("resize", onResize);

  const loadOnlineTarget = async (targetUrl: string): Promise<WorkspaceSwitchResult> => {
    ensureOnlineViews();
    onlineUrl = targetUrl;
    mode = "online";
    attachOnlineViews();

    const shouldLoad = loadedOnlineUrl !== targetUrl || onlineStatus === "offline" || onlineStatus === "idle";
    if (!shouldLoad) {
      renderBar();
      return { ok: true, mode: "online", onlineUrl: targetUrl };
    }

    showingOfflinePage = false;
    onlineStatus = "loading";
    lastError = null;
    renderBar();

    try {
      await onlineContentView!.webContents.loadURL(targetUrl);
      loadedOnlineUrl = targetUrl;
      if (!showingOfflinePage) {
        onlineStatus = "ready";
        lastError = null;
        renderBar();
      }
      return showingOfflinePage
        ? { ok: false, mode: "online", onlineUrl: targetUrl, error: lastError ?? "无法连接在线工作区" }
        : { ok: true, mode: "online", onlineUrl: targetUrl };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      showOfflineState(targetUrl, reason);
      return { ok: false, mode: "online", onlineUrl: targetUrl, error: reason };
    }
  };

  const switchToOnline = async (requestedUrl?: unknown): Promise<WorkspaceSwitchResult> => {
    if (disposed) {
      return { ok: false, mode, onlineUrl, error: "窗口已关闭。" };
    }
    const resolved = requestedUrl !== undefined && requestedUrl !== null && requestedUrl !== ""
      ? parseOnlineWorkspaceUrl(requestedUrl)
      : onlineUrl;
    if (!resolved) {
      return {
        ok: false,
        mode,
        onlineUrl,
        error: "未配置有效的在线工作区地址。",
      };
    }
    return loadOnlineTarget(resolved);
  };

  const switchToLocal = (): WorkspaceSwitchResult => {
    detachOnlineViews();
    mode = "local";
    return { ok: true, mode: "local", onlineUrl };
  };

  const retryOnline = async (): Promise<WorkspaceSwitchResult> => {
    if (!onlineUrl) {
      return { ok: false, mode, onlineUrl: null, error: "未配置有效的在线工作区地址。" };
    }
    onlineStatus = "offline";
    return loadOnlineTarget(onlineUrl);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    win.removeListener("resize", onResize);
    detachOnlineViews();
    onlineBarView = null;
    onlineContentView = null;
  };

  return {
    getState: () => ({ mode, onlineUrl, onlineStatus, lastError }),
    switchToOnline,
    switchToLocal,
    retryOnline,
    dispose,
  };
}
