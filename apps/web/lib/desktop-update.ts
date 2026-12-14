/**
 * WorkspaceX Desktop & Web 版本信息与自动检测更新模块
 *
 * 与 AIDT 项目保持一致的发布与更新清单协议：
 * - 文件托管域名：`https://files.workspacex.cn/workspacex/`（阿里云 OSS `oss://cn-boardx/workspacex/`）
 * - 更新清单：`https://files.workspacex.cn/workspacex/latest.json`
 * - 在 Tauri 2 桌面端通过 `window.__TAURI__.core.invoke` 完成检查、下载、校验、一键安装重启；
 * - 在本地 Rust Core Gateway (`127.0.0.1` / `localhost`) 通过 `/_core/update-*` 完成同款应用内无缝升级；
 * - 在 Electron / 浏览器降级环境下通过 `openExternalUrl` 或真实 `<a download>` 触发下载，绝不静默失效。
 */

export const WORKSPACEX_FILES_BASE_URL = "https://files.workspacex.cn/workspacex";
export const WORKSPACEX_UPDATE_MANIFEST_URL = `${WORKSPACEX_FILES_BASE_URL}/latest.json`;
export const WORKSPACEX_CURRENT_VERSION =
  process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "0.3.18";

export type DesktopPlatform = "macos" | "windows";

export interface PlatformDownloadInfo {
  version: string;
  filename: string;
  url: string;
  sha256: string;
  size?: number;
}

export interface WorkspaceXUpdateManifest {
  version: string;
  releaseDate: string;
  notes: string;
  platforms: {
    macos: PlatformDownloadInfo;
    windows: PlatformDownloadInfo;
  };
}

export type UpdateDownloadStatus =
  | "idle"
  | "downloading"
  | "verifying"
  | "ready"
  | "installing"
  | "error";

export interface UpdateDownloadState {
  status: UpdateDownloadStatus;
  version?: string | null;
  downloaded_bytes: number;
  total_bytes: number;
  percent: number;
  file_path?: string | null;
  filename?: string | null;
  sha256?: string | null;
  error?: string | null;
  updated_at?: number;
}

export interface InstallUpdateResult {
  ok: boolean;
  auto_install?: boolean;
  dry_run?: boolean;
  platform?: string;
  file_path?: string;
  error?: string | null;
}

export const WORKSPACEX_FALLBACK_DOWNLOADS: WorkspaceXUpdateManifest["platforms"] = {
  macos: {
    version: WORKSPACEX_CURRENT_VERSION,
    filename: `WorkspaceX-${WORKSPACEX_CURRENT_VERSION}-arm64.dmg`,
    url: `${WORKSPACEX_FILES_BASE_URL}/WorkspaceX-${WORKSPACEX_CURRENT_VERSION}-arm64.dmg`,
    sha256: "",
  },
  windows: {
    version: WORKSPACEX_CURRENT_VERSION,
    filename: `WorkspaceX-Setup-${WORKSPACEX_CURRENT_VERSION}-x64.exe`,
    url: `${WORKSPACEX_FILES_BASE_URL}/WorkspaceX-Setup-${WORKSPACEX_CURRENT_VERSION}-x64.exe`,
    sha256: "",
  },
};

export interface DesktopUpdateCheckState {
  currentVersion: string;
  versionLabel: string;
  platform: DesktopPlatform;
  latestVersion: string;
  hasUpdate: boolean;
  notes: string;
  releaseDate: string;
  downloadUrl: string;
  sha256: string;
  filename: string;
  size?: number;
  platforms: WorkspaceXUpdateManifest["platforms"];
  checkedAt: number;
  error?: string;
  downloadState?: UpdateDownloadState | null;
}

interface WorkspaceXDesktopBridge {
  getDesktopVersion?: () => Promise<{ version: string; label: string; platform: DesktopPlatform } | null>;
  checkDesktopUpdate?: () => Promise<{
    currentVersion: string;
    label: string;
    platform: DesktopPlatform;
    latestVersion: string;
    hasUpdate: boolean;
    notes: string;
    releaseDate: string;
    downloadUrl: string;
    sha256: string;
    filename?: string;
    size?: number;
    error?: string;
    downloadState?: UpdateDownloadState | null;
  } | null>;
  openExternalUrl?: (url: string) => Promise<unknown> | void;
  downloadDesktopUpdate?: (params: {
    url: string;
    version?: string;
    filename?: string;
    expectedSha256?: string;
  }) => Promise<UpdateDownloadState | null>;
  getDesktopUpdateStatus?: () => Promise<UpdateDownloadState | null>;
  installDesktopUpdate?: (filePath?: string) => Promise<InstallUpdateResult | null>;
  cancelDesktopUpdate?: () => Promise<UpdateDownloadState | null>;
}

interface TauriGlobalBridge {
  core?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getWindowWithBridges(): {
  workspaceXDesktop?: WorkspaceXDesktopBridge;
  __TAURI__?: TauriGlobalBridge;
} | null {
  if (typeof window === "undefined") return null;
  return window as unknown as {
    workspaceXDesktop?: WorkspaceXDesktopBridge;
    __TAURI__?: TauriGlobalBridge;
  };
}

export function extractFilenameFromUrl(url: string, fallback: string): string {
  if (!url) return fallback;
  try {
    const parsed = new URL(url, "https://files.workspacex.cn");
    const segments = parsed.pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1];
    return last ? decodeURIComponent(last) : fallback;
  } catch {
    const clean = url.split("?")[0]?.split("#")[0] ?? "";
    const last = clean.split("/").filter(Boolean).pop();
    return last || fallback;
  }
}

export function hasTauriInvoke(): boolean {
  const w = getWindowWithBridges();
  return typeof w?.__TAURI__?.core?.invoke === "function";
}

export function hasElectronNativeUpdater(): boolean {
  const w = getWindowWithBridges();
  return (
    typeof w?.workspaceXDesktop?.downloadDesktopUpdate === "function" &&
    typeof w?.workspaceXDesktop?.getDesktopUpdateStatus === "function" &&
    typeof w?.workspaceXDesktop?.installDesktopUpdate === "function"
  );
}

export function detectNativeUpdateMode(): "tauri" | "electron" | "core" | null {
  if (hasTauriInvoke()) return "tauri";
  if (hasElectronNativeUpdater()) return "electron";
  if (isLocalCoreGatewayHost()) return "core";
  return null;
}

export function isLocalCoreGatewayHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location?.hostname?.toLowerCase() ?? "";
  return host === "127.0.0.1" || host === "localhost";
}

function getDesktopBridge(): WorkspaceXDesktopBridge | null {
  const w = getWindowWithBridges();
  if (!w) return null;
  if (w.workspaceXDesktop) return w.workspaceXDesktop;
  const invoke = w.__TAURI__?.core?.invoke;
  if (!invoke) return null;
  const platform = detectClientPlatform();
  return {
    getDesktopVersion: async () => {
      const info = await invoke<{ version: string; engine: string }>("get_desktop_info").catch(() => null);
      if (!info?.version) return null;
      return { version: info.version, label: `v${info.version}`, platform };
    },
    checkDesktopUpdate: async () => {
      const r = await invoke<{
        ok: boolean;
        current_version: string;
        latest_version?: string | null;
        update_available: boolean;
        download_url?: string | null;
        sha256?: string | null;
        size?: number | null;
        release_date?: string | null;
        notes?: string | null;
        error?: string | null;
        download_state?: UpdateDownloadState | null;
      }>("check_for_update").catch(() => null);
      if (!r) return null;
      const downloadUrl = r.download_url ?? "";
      const fallbackFilename = WORKSPACEX_FALLBACK_DOWNLOADS[platform].filename;
      return {
        currentVersion: r.current_version,
        label: `v${r.current_version}`,
        platform,
        latestVersion: r.latest_version ?? r.current_version,
        hasUpdate: r.update_available,
        notes: r.notes ?? "",
        releaseDate: r.release_date ?? "",
        downloadUrl,
        sha256: r.sha256 ?? "",
        filename: extractFilenameFromUrl(downloadUrl, fallbackFilename),
        size: r.size ?? undefined,
        error: r.error ?? undefined,
        downloadState: r.download_state ?? null,
      };
    },
  };
}

export function parseSemver(raw: string): [number, number, number] {
  const parts = raw.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function compareSemver(a: string, b: string): number {
  const ta = parseSemver(a);
  const tb = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (ta[i]! !== tb[i]!) return ta[i]! > tb[i]! ? 1 : -1;
  }
  return 0;
}

export function detectClientPlatform(): DesktopPlatform {
  if (typeof navigator === "undefined") return "macos";
  const ua = `${navigator.userAgent} ${navigator.platform ?? ""}`.toLowerCase();
  if (ua.includes("win")) return "windows";
  return "macos";
}

export function formatPlatformLabel(platform: DesktopPlatform): string {
  return platform === "windows" ? "Windows" : "macOS";
}

export function formatBytesPair(downloadedBytes: number, totalBytes: number): string {
  const downloaded = Math.max(0, Number(downloadedBytes || 0));
  const total = Math.max(0, Number(totalBytes || 0));
  const units = ["B", "KB", "MB", "GB"] as const;
  if (total > 0) {
    const unitIdx = Math.min(units.length - 1, Math.floor(Math.log(total) / Math.log(1024)));
    const divisor = Math.pow(1024, unitIdx);
    const digits = unitIdx === 0 ? 0 : 1;
    return `${(downloaded / divisor).toFixed(digits)} / ${(total / divisor).toFixed(digits)} ${units[unitIdx]}`;
  }
  if (downloaded <= 0) return "0 B";
  const unitIdx = Math.min(units.length - 1, Math.floor(Math.log(downloaded) / Math.log(1024)));
  const divisor = Math.pow(1024, unitIdx);
  const digits = unitIdx === 0 ? 0 : 1;
  return `${(downloaded / divisor).toFixed(digits)} ${units[unitIdx]}`;
}

export async function readCurrentVersionInfo(): Promise<{
  version: string;
  label: string;
  platform: DesktopPlatform;
}> {
  const bridge = getDesktopBridge();
  if (bridge?.getDesktopVersion) {
    try {
      const info = await bridge.getDesktopVersion();
      if (info?.version) return info;
    } catch {
      // fallback to web constant
    }
  }
  return {
    version: WORKSPACEX_CURRENT_VERSION,
    label: WORKSPACEX_CURRENT_VERSION,
    platform: detectClientPlatform(),
  };
}

export async function checkWorkspaceXUpdate(): Promise<DesktopUpdateCheckState> {
  const current = await readCurrentVersionInfo();
  const bridge = getDesktopBridge();

  // Prefer Tauri / Electron IPC when inside desktop shell
  if (bridge?.checkDesktopUpdate) {
    try {
      const res = await bridge.checkDesktopUpdate();
      if (res) {
        const fallbackForPlatform = WORKSPACEX_FALLBACK_DOWNLOADS[res.platform];
        const resolvedUrl = res.downloadUrl || fallbackForPlatform.url;
        const resolvedFilename = res.filename || extractFilenameFromUrl(resolvedUrl, fallbackForPlatform.filename);
        const platforms: WorkspaceXUpdateManifest["platforms"] = {
          macos: {
            ...WORKSPACEX_FALLBACK_DOWNLOADS.macos,
            ...(res.platform === "macos" && res.downloadUrl
              ? {
                  url: res.downloadUrl,
                  version: res.latestVersion,
                  sha256: res.sha256,
                  filename: resolvedFilename,
                  size: res.size,
                }
              : {}),
          },
          windows: {
            ...WORKSPACEX_FALLBACK_DOWNLOADS.windows,
            ...(res.platform === "windows" && res.downloadUrl
              ? {
                  url: res.downloadUrl,
                  version: res.latestVersion,
                  sha256: res.sha256,
                  filename: resolvedFilename,
                  size: res.size,
                }
              : {}),
          },
        };
        return {
          currentVersion: res.currentVersion,
          versionLabel: res.label || res.currentVersion,
          platform: res.platform,
          latestVersion: res.latestVersion,
          hasUpdate: res.hasUpdate,
          notes: res.notes,
          releaseDate: res.releaseDate,
          downloadUrl: resolvedUrl,
          sha256: res.sha256 ?? "",
          filename: resolvedFilename,
          size: res.size,
          platforms,
          checkedAt: Date.now(),
          error: res.error,
          downloadState: res.downloadState ?? null,
        };
      }
    } catch {
      // fall through to browser fetch
    }
  }

  // Local Rust Core Gateway (127.0.0.1 / localhost) without __TAURI__ or Electron bridge
  if (isLocalCoreGatewayHost()) {
    try {
      const coreRes = await fetch(`/_core/update-check?t=${Date.now()}`, { cache: "no-store" });
      if (coreRes.ok) {
        const r = (await coreRes.json()) as {
          ok?: boolean;
          current_version?: string;
          latest_version?: string | null;
          update_available?: boolean;
          download_url?: string | null;
          sha256?: string | null;
          size?: number | null;
          release_date?: string | null;
          notes?: string | null;
          error?: string | null;
          download_state?: UpdateDownloadState | null;
        };
        if (r && typeof r.current_version === "string" && r.current_version.length > 0) {
          const platform = current.platform;
          const fallbackForPlatform = WORKSPACEX_FALLBACK_DOWNLOADS[platform];
          const resolvedUrl = r.download_url || fallbackForPlatform.url;
          const resolvedFilename = extractFilenameFromUrl(resolvedUrl, fallbackForPlatform.filename);
          const latestVersion = r.latest_version ?? r.current_version;
          const platforms: WorkspaceXUpdateManifest["platforms"] = {
            macos: {
              ...WORKSPACEX_FALLBACK_DOWNLOADS.macos,
              ...(platform === "macos" && r.download_url
                ? {
                    url: r.download_url,
                    version: latestVersion,
                    sha256: r.sha256 ?? "",
                    filename: resolvedFilename,
                    size: r.size ?? undefined,
                  }
                : {}),
            },
            windows: {
              ...WORKSPACEX_FALLBACK_DOWNLOADS.windows,
              ...(platform === "windows" && r.download_url
                ? {
                    url: r.download_url,
                    version: latestVersion,
                    sha256: r.sha256 ?? "",
                    filename: resolvedFilename,
                    size: r.size ?? undefined,
                  }
                : {}),
            },
          };
          return {
            currentVersion: r.current_version,
            versionLabel: `v${r.current_version}`,
            platform,
            latestVersion,
            hasUpdate: Boolean(r.update_available),
            notes: r.notes ?? "",
            releaseDate: r.release_date ?? "",
            downloadUrl: resolvedUrl,
            sha256: r.sha256 ?? "",
            filename: resolvedFilename,
            size: r.size ?? undefined,
            platforms,
            checkedAt: Date.now(),
            error: r.error ?? undefined,
            downloadState: r.download_state ?? null,
          };
        }
      }
    } catch {
      // Plain local dev server without Rust Core Gateway -> fall through to OSS manifest fetch
    }
  }

  // Browser / fallback direct fetch of files.workspacex.cn/workspacex/latest.json (cache-busted)
  try {
    const response = await fetch(`${WORKSPACEX_UPDATE_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = (await response.json()) as Partial<WorkspaceXUpdateManifest>;
    const platforms: WorkspaceXUpdateManifest["platforms"] = {
      macos: manifest.platforms?.macos?.url ? manifest.platforms.macos : WORKSPACEX_FALLBACK_DOWNLOADS.macos,
      windows: manifest.platforms?.windows?.url ? manifest.platforms.windows : WORKSPACEX_FALLBACK_DOWNLOADS.windows,
    };
    const platInfo = platforms[current.platform];
    const latestVersion = platInfo.version || manifest.version || current.version;
    const filename =
      platInfo.filename || extractFilenameFromUrl(platInfo.url, WORKSPACEX_FALLBACK_DOWNLOADS[current.platform].filename);
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      latestVersion,
      hasUpdate: compareSemver(latestVersion, current.version) > 0,
      notes: manifest.notes ?? "",
      releaseDate: manifest.releaseDate ?? "",
      downloadUrl: platInfo.url,
      sha256: platInfo.sha256 ?? "",
      filename,
      size: platInfo.size,
      platforms,
      checkedAt: Date.now(),
    };
  } catch (err) {
    const fallback = WORKSPACEX_FALLBACK_DOWNLOADS[current.platform];
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      latestVersion: current.version,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: fallback.url,
      sha256: fallback.sha256,
      filename: fallback.filename,
      size: fallback.size,
      platforms: WORKSPACEX_FALLBACK_DOWNLOADS,
      checkedAt: Date.now(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type UpdateExecutionMode = "tauri" | "electron" | "core" | "fallback";
export type NativeUpdateExecutionMode = "tauri" | "electron" | "core";

export interface StartUpdateDownloadParams {
  url: string;
  version?: string;
  filename?: string;
  expectedSha256?: string;
}

export interface StartUpdateDownloadResult {
  mode: UpdateExecutionMode;
  downloadState?: UpdateDownloadState;
  fallbackMethod?: "external" | "anchor" | "location";
}

function triggerFallbackDownload(url: string, filename: string): "external" | "anchor" | "location" {
  const w = getWindowWithBridges();
  if (typeof w?.workspaceXDesktop?.openExternalUrl === "function") {
    void Promise.resolve(w.workspaceXDesktop.openExternalUrl(url)).catch(() => {
      // ignore bridge error; UI already provides feedback
    });
    return "external";
  }
  if (typeof document !== "undefined" && document.body) {
    const a = document.createElement("a");
    a.href = url;
    if (filename) a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return "anchor";
  }
  if (typeof window !== "undefined") {
    window.location.assign(url);
  }
  return "location";
}

export function downloadOtherPlatformPackage(
  url: string,
  filename: string,
): "external" | "anchor" | "location" {
  return triggerFallbackDownload(url, filename);
}

/**
 * 在四类环境中统一执行一键更新下载：
 * 1. Tauri 2 (`window.__TAURI__.core.invoke`) → `download_update`
 * 2. Electron 原生升级桥 (`window.workspaceXDesktop.downloadDesktopUpdate`) → 流式下载 + SHA-256 校验
 * 3. Local Rust Core Gateway (`127.0.0.1` / `localhost`) → `POST /_core/update-download`（若不可用则自动降级）
 * 4. 浏览器 / 旧版 Electron 降级 → `workspaceXDesktop.openExternalUrl` 或真实 `<a download>` 点击（绝不用死链 `target="_blank"`）
 */
export async function startDesktopUpdateDownload(
  params: StartUpdateDownloadParams,
): Promise<StartUpdateDownloadResult> {
  const w = getWindowWithBridges();
  const invoke = w?.__TAURI__?.core?.invoke;
  const filename = params.filename || extractFilenameFromUrl(params.url, "WorkspaceX-Installer");

  if (typeof invoke === "function") {
    const downloadState = await invoke<UpdateDownloadState>("download_update", {
      url: params.url,
      version: params.version,
      filename,
      expected_sha256: params.expectedSha256 || undefined,
    });
    return { mode: "tauri", downloadState };
  }

  if (hasElectronNativeUpdater() && w?.workspaceXDesktop?.downloadDesktopUpdate) {
    const downloadState = await w.workspaceXDesktop.downloadDesktopUpdate({
      url: params.url,
      version: params.version,
      filename,
      expectedSha256: params.expectedSha256 || undefined,
    });
    if (downloadState && typeof downloadState.status === "string") {
      return { mode: "electron", downloadState };
    }
  }

  if (isLocalCoreGatewayHost()) {
    try {
      const res = await fetch("/_core/update-download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: params.url,
          version: params.version,
          filename,
          expected_sha256: params.expectedSha256 || undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as Partial<UpdateDownloadState>;
        if (data && typeof data.status === "string") {
          return {
            mode: "core",
            downloadState: {
              status: data.status,
              version: data.version ?? params.version ?? null,
              downloaded_bytes: Number(data.downloaded_bytes ?? 0),
              total_bytes: Number(data.total_bytes ?? 0),
              percent: Number(data.percent ?? 0),
              file_path: data.file_path ?? null,
              filename: data.filename ?? filename,
              sha256: data.sha256 ?? null,
              error: data.error ?? null,
              updated_at: data.updated_at,
            },
          };
        }
      }
    } catch {
      // Not backed by Rust Core Gateway (e.g. plain localhost dev server) -> fall through to browser download
    }
  }

  const fallbackMethod = triggerFallbackDownload(params.url, filename);
  return { mode: "fallback", fallbackMethod };
}

export async function pollDesktopUpdateStatus(
  mode: NativeUpdateExecutionMode,
): Promise<UpdateDownloadState | null> {
  if (mode === "tauri") {
    const invoke = getWindowWithBridges()?.__TAURI__?.core?.invoke;
    if (typeof invoke !== "function") return null;
    return invoke<UpdateDownloadState>("get_update_status");
  }
  if (mode === "electron") {
    const getStatus = getWindowWithBridges()?.workspaceXDesktop?.getDesktopUpdateStatus;
    if (typeof getStatus !== "function") return null;
    return getStatus();
  }
  const res = await fetch("/_core/update-status", { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as UpdateDownloadState;
}

export async function cancelDesktopUpdateDownload(
  mode: NativeUpdateExecutionMode,
): Promise<UpdateDownloadState | null> {
  if (mode === "tauri") {
    const invoke = getWindowWithBridges()?.__TAURI__?.core?.invoke;
    if (typeof invoke !== "function") return null;
    return invoke<UpdateDownloadState>("cancel_update").catch(() => null);
  }
  if (mode === "electron") {
    const cancelFn = getWindowWithBridges()?.workspaceXDesktop?.cancelDesktopUpdate;
    if (typeof cancelFn !== "function") return null;
    return cancelFn();
  }
  const res = await fetch("/_core/update-cancel", { method: "POST" }).catch(() => null);
  if (!res || !res.ok) return null;
  return (await res.json().catch(() => null)) as UpdateDownloadState | null;
}

export async function installDesktopUpdate(
  mode: NativeUpdateExecutionMode,
  filePath?: string | null,
): Promise<InstallUpdateResult> {
  if (mode === "tauri") {
    const invoke = getWindowWithBridges()?.__TAURI__?.core?.invoke;
    if (typeof invoke !== "function") {
      return { ok: false, error: "Tauri IPC unavailable" };
    }
    return invoke<InstallUpdateResult>("install_update", {
      file_path: filePath ?? undefined,
    });
  }
  if (mode === "electron") {
    const installFn = getWindowWithBridges()?.workspaceXDesktop?.installDesktopUpdate;
    if (typeof installFn !== "function") {
      return { ok: false, error: "Electron updater IPC unavailable" };
    }
    const res = await installFn(filePath ?? undefined);
    return res ?? { ok: false, error: "Electron installer returned empty response" };
  }
  const res = await fetch("/_core/update-install", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_path: filePath || undefined }),
  });
  const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as InstallUpdateResult;
  if (!res.ok && data.ok !== false) {
    return { ...data, ok: false, error: data.error || `HTTP ${res.status}` };
  }
  return data;
}
