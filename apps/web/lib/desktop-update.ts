/**
 * WorkspaceX Desktop & Web 版本信息与自动检测更新模块
 *
 * 与 AIDT 项目保持一致的发布与更新清单协议：
 * - 文件托管域名：`https://files.workspacex.cn/workspacex/`（阿里云 OSS `oss://cn-boardx/workspacex/`）
 * - 更新清单：`https://files.workspacex.cn/workspacex/latest.json`
 * - 在 Electron 桌面端优先通过 `window.workspaceXDesktop` IPC 获取主进程真实版本号并检测更新；
 * - 在 Web 端直接读取 `latest.json` 并提供 macOS / Windows 桌面端一键下载入口。
 */

export const WORKSPACEX_FILES_BASE_URL = "https://files.workspacex.cn/workspacex";
export const WORKSPACEX_UPDATE_MANIFEST_URL = `${WORKSPACEX_FILES_BASE_URL}/latest.json`;
export const WORKSPACEX_CURRENT_VERSION =
  process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "0.3.14";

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
  platform: "macos" | "windows";
  latestVersion: string;
  hasUpdate: boolean;
  notes: string;
  releaseDate: string;
  downloadUrl: string;
  platforms: WorkspaceXUpdateManifest["platforms"];
  checkedAt: number;
  error?: string;
}

interface WorkspaceXDesktopBridge {
  getDesktopVersion?: () => Promise<{ version: string; label: string; platform: "macos" | "windows" } | null>;
  checkDesktopUpdate?: () => Promise<{
    currentVersion: string;
    label: string;
    platform: "macos" | "windows";
    latestVersion: string;
    hasUpdate: boolean;
    notes: string;
    releaseDate: string;
    downloadUrl: string;
    sha256: string;
    error?: string;
  } | null>;
}

interface TauriGlobalBridge {
  core?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getDesktopBridge(): WorkspaceXDesktopBridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    workspaceXDesktop?: WorkspaceXDesktopBridge;
    __TAURI__?: TauriGlobalBridge;
  };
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
        release_date?: string | null;
        notes?: string | null;
        error?: string | null;
      }>("check_for_update").catch(() => null);
      if (!r) return null;
      return {
        currentVersion: r.current_version,
        label: `v${r.current_version}`,
        platform,
        latestVersion: r.latest_version ?? r.current_version,
        hasUpdate: r.update_available,
        notes: r.notes ?? "",
        releaseDate: r.release_date ?? "",
        downloadUrl: r.download_url ?? "",
        sha256: r.sha256 ?? "",
        error: r.error ?? undefined,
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

export function detectClientPlatform(): "macos" | "windows" {
  if (typeof navigator === "undefined") return "macos";
  const ua = `${navigator.userAgent} ${navigator.platform ?? ""}`.toLowerCase();
  if (ua.includes("win")) return "windows";
  return "macos";
}

export async function readCurrentVersionInfo(): Promise<{
  version: string;
  label: string;
  platform: "macos" | "windows";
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

  // Prefer Electron IPC when inside desktop shell
  if (bridge?.checkDesktopUpdate) {
    try {
      const res = await bridge.checkDesktopUpdate();
      if (res) {
        const platforms: WorkspaceXUpdateManifest["platforms"] = {
          macos: {
            ...WORKSPACEX_FALLBACK_DOWNLOADS.macos,
            ...(res.platform === "macos" && res.downloadUrl ? { url: res.downloadUrl, version: res.latestVersion, sha256: res.sha256 } : {}),
          },
          windows: {
            ...WORKSPACEX_FALLBACK_DOWNLOADS.windows,
            ...(res.platform === "windows" && res.downloadUrl ? { url: res.downloadUrl, version: res.latestVersion, sha256: res.sha256 } : {}),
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
          downloadUrl: res.downloadUrl,
          platforms,
          checkedAt: Date.now(),
          error: res.error,
        };
      }
    } catch {
      // fall through to browser fetch
    }
  }

  // Browser / fallback direct fetch of files.workspacex.cn/workspacex/latest.json
  try {
    const response = await fetch(WORKSPACEX_UPDATE_MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = (await response.json()) as Partial<WorkspaceXUpdateManifest>;
    const platforms: WorkspaceXUpdateManifest["platforms"] = {
      macos: manifest.platforms?.macos?.url ? manifest.platforms.macos : WORKSPACEX_FALLBACK_DOWNLOADS.macos,
      windows: manifest.platforms?.windows?.url ? manifest.platforms.windows : WORKSPACEX_FALLBACK_DOWNLOADS.windows,
    };
    const platInfo = platforms[current.platform];
    const latestVersion = platInfo.version || manifest.version || current.version;
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      latestVersion,
      hasUpdate: compareSemver(latestVersion, current.version) > 0,
      notes: manifest.notes ?? "",
      releaseDate: manifest.releaseDate ?? "",
      downloadUrl: platInfo.url,
      platforms,
      checkedAt: Date.now(),
    };
  } catch (err) {
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      latestVersion: current.version,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: WORKSPACEX_FALLBACK_DOWNLOADS[current.platform].url,
      platforms: WORKSPACEX_FALLBACK_DOWNLOADS,
      checkedAt: Date.now(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
