/**
 * WorkspaceX Desktop version metadata and automatic update detection module.
 *
 * Strictly separates desktop clients from standard web browsers:
 * - Standard browsers (including local dev pages without workspacex-core): skip update checks,
 *   render no upgrade badge, and never fetch latest.json.
 * - Tauri 2 desktop (`window.__TAURI__.core.invoke`): uses check_for_update / download_update /
 *   get_update_status / install_update.
 * - Electron desktop (`window.workspaceXDesktop`): uses native streaming download + SHA-256
 *   verification + installer launch.
 * - Local Rust Core Gateway (127.0.0.1 / localhost with real current_version): uses /_core/update-*.
 * - Selects the single matching artifact for the host OS and CPU arch (macos-arm64 / macos-x64 /
 *   windows-x64 / windows-arm64) and reports errors explicitly without silent cross-arch fallback.
 */
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";

export const WORKSPACEX_FILES_BASE_URL = "https://files.workspacex.cn/workspacex";
export const WORKSPACEX_UPDATE_MANIFEST_URL = `${WORKSPACEX_FILES_BASE_URL}/latest.json`;
export const WORKSPACEX_CURRENT_VERSION =
  process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "0.3.28";

export type DesktopPlatform = "macos" | "windows" | "linux";
export type DesktopArch = "arm64" | "x64";

export interface PlatformDownloadInfo {
  version: string;
  filename: string;
  url: string;
  sha256: string;
  size?: number;
  arch?: string;
}

export interface WorkspaceXUpdateManifest {
  version: string;
  releaseDate: string;
  notes: string;
  platforms: {
    macos: PlatformDownloadInfo;
    windows: PlatformDownloadInfo;
    [platformKey: string]: PlatformDownloadInfo | undefined;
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
  verified?: boolean;
  error?: string | null;
  updated_at?: number;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export function normalizeExpectedSha256(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  return SHA256_HEX_RE.test(normalized) ? normalized : null;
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
    arch: "arm64",
  },
  windows: {
    version: WORKSPACEX_CURRENT_VERSION,
    filename: `WorkspaceX-Setup-${WORKSPACEX_CURRENT_VERSION}-x64.exe`,
    url: `${WORKSPACEX_FILES_BASE_URL}/WorkspaceX-Setup-${WORKSPACEX_CURRENT_VERSION}-x64.exe`,
    sha256: "",
    arch: "x64",
  },
};

export type DesktopUpdateRuntimeMode = "tauri" | "electron" | "electron-bridge" | "core" | "browser";
export type UpdateExecutionMode = "tauri" | "electron" | "core" | "electron-bridge";
export type NativeUpdateExecutionMode = "tauri" | "electron" | "core";

export interface DesktopUpdateCheckState {
  currentVersion: string;
  versionLabel: string;
  platform: DesktopPlatform;
  arch: DesktopArch;
  latestVersion: string;
  hasUpdate: boolean;
  notes: string;
  releaseDate: string;
  downloadUrl: string;
  sha256: string;
  filename: string;
  size?: number;
  checkedAt: number;
  error?: string;
  downloadState?: UpdateDownloadState | null;
}

interface WorkspaceXDesktopBridge {
  getDesktopVersion?: () => Promise<{
    version: string;
    label: string;
    platform: DesktopPlatform;
    arch?: DesktopArch;
  } | null>;
  checkDesktopUpdate?: () => Promise<{
    currentVersion: string;
    label: string;
    platform: DesktopPlatform;
    arch?: DesktopArch;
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
    expected_sha256?: string;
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

interface CoreUpdateCheckResponse {
  ok?: boolean;
  current_version?: string;
  latest_version?: string | null;
  update_available?: boolean;
  platform?: string | null;
  arch?: string | null;
  download_url?: string | null;
  filename?: string | null;
  sha256?: string | null;
  size?: number | null;
  release_date?: string | null;
  notes?: string | null;
  error?: string | null;
  download_state?: UpdateDownloadState | null;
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

function extractPathnameFromUrl(url: string): string {
  if (!url) return "";
  try {
    const parsed = new URL(url, "https://files.workspacex.cn");
    return decodeURIComponent(parsed.pathname);
  } catch {
    return url.split("?")[0]?.split("#")[0] ?? "";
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

export function hasDesktopBridge(): boolean {
  const w = getWindowWithBridges();
  return hasTauriInvoke() || (typeof w?.workspaceXDesktop === "object" && w.workspaceXDesktop !== null);
}

export function isLocalCoreGatewayHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location?.hostname?.toLowerCase() ?? "";
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

export function detectDesktopBridgeModeSync(): "tauri" | "electron" | "electron-bridge" | null {
  if (hasTauriInvoke()) return "tauri";
  if (hasElectronNativeUpdater()) return "electron";
  const w = getWindowWithBridges();
  if (typeof w?.workspaceXDesktop === "object" && w.workspaceXDesktop !== null) {
    return "electron-bridge";
  }
  return null;
}

export function detectNativeUpdateMode(): NativeUpdateExecutionMode | null {
  if (hasTauriInvoke()) return "tauri";
  if (hasElectronNativeUpdater()) return "electron";
  return null;
}

function normalizePlatform(raw?: string | null): DesktopPlatform {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower.startsWith("win")) return "windows";
  if (lower.startsWith("linux")) return "linux";
  if (lower.startsWith("mac") || lower.startsWith("darwin")) return "macos";
  return detectClientPlatform();
}

function normalizeArch(raw?: string | null): DesktopArch | null {
  const lower = (raw ?? "").trim().toLowerCase();
  if (!lower) return null;
  if (lower === "arm64" || lower === "aarch64") return "arm64";
  if (lower === "x64" || lower === "x86_64" || lower === "amd64" || lower === "win64") return "x64";
  return null;
}

export function detectClientPlatform(): DesktopPlatform {
  if (typeof navigator === "undefined") return "macos";
  const ua = `${navigator.userAgent} ${navigator.platform ?? ""}`.toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("linux") && !ua.includes("android")) return "linux";
  return "macos";
}

export function detectClientArch(platform: DesktopPlatform = detectClientPlatform()): DesktopArch {
  if (typeof navigator === "undefined") {
    return platform === "macos" ? "arm64" : "x64";
  }
  const nav = navigator as Navigator & {
    userAgentData?: { architecture?: string; platform?: string };
  };
  const uaArch = normalizeArch(nav.userAgentData?.architecture);
  if (uaArch) return uaArch;
  const ua = `${navigator.userAgent} ${navigator.platform ?? ""}`.toLowerCase();
  if (ua.includes("arm64") || ua.includes("aarch64")) return "arm64";
  if (platform === "windows") return "x64";
  if (platform === "linux") return "x64";
  return "arm64";
}

export function formatPlatformLabel(platform: DesktopPlatform): string {
  if (platform === "windows") return "Windows";
  if (platform === "linux") return "Linux";
  return "macOS";
}

export function formatPlatformArchLabel(platform: DesktopPlatform, arch: DesktopArch): string {
  if (platform === "macos") {
    return arch === "arm64" ? "macOS · Apple Silicon (arm64)" : "macOS · Intel (x64)";
  }
  return `${formatPlatformLabel(platform)} · ${arch}`;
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

const UNSUPPORTED_ARCH_TOKEN_RE = /(^|[^a-z0-9])(ia32|i386|i686|x86(?![-_]64)|armv7|arm32|mips(?:64)?|riscv(?:64)?|ppc(?:64)?|s390x?)([^a-z0-9]|$)/i;
const ARM64_TOKEN_RE = /(^|[^a-z0-9])(arm64|aarch64)([^a-z0-9]|$)/i;
const X64_TOKEN_RE = /(^|[^a-z0-9])(x64|x86[-_]64|amd64|win64)([^a-z0-9]|$)/i;
const UNIVERSAL_TOKEN_RE = /(^|[^a-z0-9])(universal2?)([^a-z0-9]|$)/i;

function isValidInstallerExtensionForPlatform(
  platform: DesktopPlatform,
  nameOrPath: string,
): boolean {
  const clean = nameOrPath.split("?")[0]?.split("#")[0]?.trim().toLowerCase() ?? "";
  if (!clean) return false;
  if (platform === "macos") return clean.endsWith(".dmg") || clean.endsWith(".pkg");
  if (platform === "windows") return clean.endsWith(".exe") || clean.endsWith(".msi");
  return false;
}

function validateManifestAssetForHost(
  asset: PlatformDownloadInfo,
  platform: DesktopPlatform,
  arch: DesktopArch,
  matchedViaExactKey: boolean,
  locale: Locale,
): { ok: true } | { ok: false; error: string } {
  if (platform !== "macos" && platform !== "windows") {
    return {
      ok: false,
      error: translate(locale, "shell.updater.err.unsupportedPlatform", { platform, arch }),
    };
  }
  if (arch !== "arm64" && arch !== "x64") {
    return {
      ok: false,
      error: translate(locale, "shell.updater.err.unknownHostArchReject", { arch: String(arch) }),
    };
  }

  const rawUrl = (asset.url ?? "").trim();
  if (!rawUrl) {
    return {
      ok: false,
      error: translate(locale, "shell.updater.err.missingUrl", { platform, arch }),
    };
  }
  const urlFilename = extractFilenameFromUrl(rawUrl, "");
  const explicitFilename = (asset.filename ?? "").trim();
  const effectiveFilename = explicitFilename || urlFilename;
  if (!effectiveFilename || !isValidInstallerExtensionForPlatform(platform, effectiveFilename)) {
    return {
      ok: false,
      error: translate(locale, "shell.updater.err.installerExtMismatch", {
        platform,
        target: effectiveFilename || rawUrl,
      }),
    };
  }
  if (explicitFilename && urlFilename && !isValidInstallerExtensionForPlatform(platform, urlFilename)) {
    return {
      ok: false,
      error: translate(locale, "shell.updater.err.urlExtMismatch", {
        platform,
        filename: urlFilename,
      }),
    };
  }

  const rawDeclaredArch = (asset.arch ?? "").trim().toLowerCase();
  let declaredArch: DesktopArch | "universal" | null = null;
  if (rawDeclaredArch) {
    if (rawDeclaredArch === "universal" || rawDeclaredArch === "universal2") {
      if (platform !== "macos") {
        return {
          ok: false,
          error: translate(locale, "shell.updater.err.universalUnsupported", { platform }),
        };
      }
      declaredArch = "universal";
    } else {
      const normalized = normalizeArch(rawDeclaredArch);
      if (!normalized) {
        return {
          ok: false,
          error: translate(locale, "shell.updater.err.unknownDeclaredArch", {
            arch: String(asset.arch),
          }),
        };
      }
      declaredArch = normalized;
      if (declaredArch !== arch) {
        return {
          ok: false,
          error: translate(locale, "shell.updater.err.declaredArchConflict", {
            platform,
            arch,
            declared: declaredArch,
          }),
        };
      }
    }
  }

  const inspectArchClue = (
    label: string,
    rawText: string,
  ): { ok: true; arch: DesktopArch | "universal" | null } | { ok: false; error: string } => {
    const text = rawText.trim().toLowerCase();
    if (!text) return { ok: true, arch: null };
    if (UNSUPPORTED_ARCH_TOKEN_RE.test(text)) {
      return {
        ok: false,
        error: translate(locale, "shell.updater.err.clueUnsupportedArch", {
          label,
          raw: rawText,
        }),
      };
    }
    const hasUniversal = UNIVERSAL_TOKEN_RE.test(text);
    const hasArm = ARM64_TOKEN_RE.test(text);
    const hasX64 = X64_TOKEN_RE.test(text);
    if (hasUniversal && platform !== "macos") {
      return {
        ok: false,
        error: translate(locale, "shell.updater.err.universalUnsupported", { platform }),
      };
    }
    if (hasUniversal && (hasArm || hasX64)) {
      return {
        ok: false,
        error: translate(locale, "shell.updater.err.clueConflictUniversal", {
          label,
          raw: rawText,
        }),
      };
    }
    if (hasArm && hasX64) {
      return {
        ok: false,
        error: translate(locale, "shell.updater.err.clueConflictArmX64", {
          label,
          raw: rawText,
        }),
      };
    }
    if (hasUniversal) return { ok: true, arch: "universal" };
    if (hasArm) return { ok: true, arch: "arm64" };
    if (hasX64) return { ok: true, arch: "x64" };
    return { ok: true, arch: null };
  };

  const labelFilename = translate(locale, "shell.updater.err.clueLabelFilename");
  const labelUrl = translate(locale, "shell.updater.err.clueLabelUrl");
  const labelDeclared = translate(locale, "shell.updater.err.clueLabelDeclared");

  const explicitArchRes = inspectArchClue(labelFilename, explicitFilename);
  if (!explicitArchRes.ok) return explicitArchRes;
  const urlPathname = extractPathnameFromUrl(rawUrl);
  const urlArchRes = inspectArchClue(labelUrl, urlPathname || urlFilename);
  if (!urlArchRes.ok) return urlArchRes;

  const archClues: Array<{ source: string; value: DesktopArch | "universal" }> = [];
  if (declaredArch) archClues.push({ source: labelDeclared, value: declaredArch });
  if (explicitArchRes.arch) archClues.push({ source: labelFilename, value: explicitArchRes.arch });
  if (urlArchRes.arch) archClues.push({ source: labelUrl, value: urlArchRes.arch });

  for (const clue of archClues) {
    if (clue.value !== "universal" && clue.value !== arch) {
      return {
        ok: false,
        error: translate(locale, "shell.updater.err.clueHostConflict", {
          platform,
          arch,
          source: clue.source,
          clue: clue.value,
        }),
      };
    }
  }
  for (let i = 0; i < archClues.length; i += 1) {
    for (let j = i + 1; j < archClues.length; j += 1) {
      if (archClues[i]!.value !== archClues[j]!.value) {
        return {
          ok: false,
          error: translate(locale, "shell.updater.err.clueCrossConflict", {
            sourceA: archClues[i]!.source,
            valA: archClues[i]!.value,
            sourceB: archClues[j]!.source,
            valB: archClues[j]!.value,
          }),
        };
      }
    }
  }
  if (!matchedViaExactKey && archClues.length === 0) {
    return {
      ok: false,
      error: translate(locale, "shell.updater.err.genericArchUnconfirmed", {
        platform,
        arch,
      }),
    };
  }

  if (!normalizeExpectedSha256(asset.sha256)) {
    return {
      ok: false,
      error: translate(locale, "shell.updater.err.invalidManifestSha", { platform, arch }),
    };
  }

  return { ok: true };
}

export function selectManifestAssetForHost(
  manifest: {
    version?: string;
    releaseDate?: string;
    notes?: string;
    platforms?: Record<string, PlatformDownloadInfo | undefined>;
  },
  platform: DesktopPlatform,
  arch: DesktopArch,
  locale: Locale = "zh-CN",
): { asset: PlatformDownloadInfo | null; error?: string } {
  if (platform !== "macos" && platform !== "windows") {
    return {
      asset: null,
      error: translate(locale, "shell.updater.err.unsupportedPlatform", { platform, arch }),
    };
  }
  if (arch !== "arm64" && arch !== "x64") {
    return {
      asset: null,
      error: translate(locale, "shell.updater.err.unknownHostArchNone", { arch: String(arch) }),
    };
  }

  const platformsMap = manifest.platforms as Record<string, PlatformDownloadInfo | undefined> | undefined;
  if (!platformsMap || typeof platformsMap !== "object") {
    return {
      asset: null,
      error: translate(locale, "shell.updater.err.missingPlatformsConfig", { platform, arch }),
    };
  }

  const aliases =
    platform === "macos"
      ? arch === "arm64"
        ? ["macos-arm64", "macos_arm64", "darwin-arm64", "darwin-aarch64"]
        : ["macos-x64", "macos_x64", "macos-x86_64", "darwin-x64", "darwin-x86_64"]
      : arch === "arm64"
        ? ["windows-arm64", "windows_arm64", "win32-arm64"]
        : ["windows-x64", "windows_x64", "windows-x86_64", "win32-x64"];

  const entries = Object.entries(platformsMap);
  for (const alias of aliases) {
    const matched = entries.find(([k]) => k.trim().toLowerCase() === alias)?.[1];
    if (matched) {
      const check = validateManifestAssetForHost(matched, platform, arch, true, locale);
      if (!check.ok) {
        return { asset: null, error: check.error };
      }
      return { asset: matched };
    }
  }

  const generic = platformsMap[platform];
  if (!generic) {
    return {
      asset: null,
      error: translate(locale, "shell.updater.err.noAssetForHost", { platform, arch }),
    };
  }

  const genericCheck = validateManifestAssetForHost(generic, platform, arch, false, locale);
  if (!genericCheck.ok) {
    return { asset: null, error: genericCheck.error };
  }

  return { asset: generic };
}

function getDesktopBridge(locale: Locale = "zh-CN"): WorkspaceXDesktopBridge | null {
  const w = getWindowWithBridges();
  if (!w) return null;
  if (w.workspaceXDesktop) return w.workspaceXDesktop;
  const invoke = w.__TAURI__?.core?.invoke;
  if (!invoke) return null;
  const fallbackPlatform = detectClientPlatform();
  const fallbackArch = detectClientArch(fallbackPlatform);
  return {
    getDesktopVersion: async () => {
      const info = await invoke<{
        version: string;
        engine: string;
        platform?: string;
        arch?: string;
      }>("get_desktop_info").catch(() => null);
      if (!info?.version) return null;
      const platform = normalizePlatform(info.platform);
      const arch = normalizeArch(info.arch) ?? detectClientArch(platform);
      return { version: info.version, label: `v${info.version}`, platform, arch };
    },
    checkDesktopUpdate: async () => {
      const r = await invoke<CoreUpdateCheckResponse>("check_for_update");
      if (!r || typeof r.current_version !== "string") return null;
      const platform = normalizePlatform(r.platform ?? fallbackPlatform);
      const arch = normalizeArch(r.arch) ?? fallbackArch;
      const downloadUrl = (r.download_url ?? "").trim();
      const filename = r.filename || (downloadUrl ? extractFilenameFromUrl(downloadUrl, "") : "");
      return {
        currentVersion: r.current_version,
        label: `v${r.current_version}`,
        platform,
        arch,
        latestVersion: r.latest_version ?? r.current_version,
        hasUpdate: Boolean(r.ok && r.update_available),
        notes: r.notes ?? "",
        releaseDate: r.release_date ?? "",
        downloadUrl,
        sha256: r.sha256 ?? "",
        filename,
        size: r.size ?? undefined,
        error: r.error ?? (r.ok === false ? translate(locale, "shell.updater.err.checkFailed") : undefined),
        downloadState: r.download_state ?? null,
      };
    },
  };
}

function mapCoreResponseToCheckState(
  r: CoreUpdateCheckResponse,
  locale: Locale = "zh-CN",
): DesktopUpdateCheckState {
  const currentVersion = r.current_version || WORKSPACEX_CURRENT_VERSION;
  const platform = normalizePlatform(r.platform);
  const arch = normalizeArch(r.arch) ?? detectClientArch(platform);
  const latestVersion = r.latest_version ?? currentVersion;
  const downloadUrl = (r.download_url ?? "").trim();
  const filename = r.filename || (downloadUrl ? extractFilenameFromUrl(downloadUrl, "") : "");
  const hasUpdate = Boolean(r.ok && r.update_available);
  const error =
    r.error ||
    (r.ok === false
      ? translate(locale, "shell.updater.err.serviceUnreachable")
      : hasUpdate && !downloadUrl
        ? translate(locale, "shell.updater.noPackageForHost", { platform, arch })
        : undefined);

  return {
    currentVersion,
    versionLabel: `v${currentVersion}`,
    platform,
    arch,
    latestVersion,
    hasUpdate: hasUpdate && Boolean(downloadUrl) && !error,
    notes: r.notes ?? "",
    releaseDate: r.release_date ?? "",
    downloadUrl: error ? "" : downloadUrl,
    sha256: r.sha256 ?? "",
    filename: error ? "" : filename,
    size: r.size ?? undefined,
    checkedAt: Date.now(),
    error,
    downloadState: r.download_state ?? null,
  };
}

export async function probeLocalCoreUpdateGateway(
  locale: Locale = "zh-CN",
): Promise<DesktopUpdateCheckState | null> {
  if (!isLocalCoreGatewayHost()) return null;
  try {
    const res = await fetch(`/_core/update-check?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as CoreUpdateCheckResponse | null;
    if (!data || typeof data.current_version !== "string" || data.current_version.trim().length === 0) {
      return null;
    }
    return mapCoreResponseToCheckState(data, locale);
  } catch {
    return null;
  }
}

export async function resolveDesktopUpdateRuntime(): Promise<{
  mode: DesktopUpdateRuntimeMode;
  initialCheck?: DesktopUpdateCheckState;
}> {
  const bridgeMode = detectDesktopBridgeModeSync();
  if (bridgeMode) {
    return { mode: bridgeMode };
  }
  return { mode: "browser" };
}

export async function readCurrentVersionInfo(): Promise<{
  version: string;
  label: string;
  platform: DesktopPlatform;
  arch: DesktopArch;
}> {
  const bridge = getDesktopBridge();
  if (bridge?.getDesktopVersion) {
    try {
      const info = await bridge.getDesktopVersion();
      if (info?.version) {
        const platform = normalizePlatform(info.platform);
        const arch = normalizeArch(info.arch) ?? detectClientArch(platform);
        return { version: info.version, label: info.label || `v${info.version}`, platform, arch };
      }
    } catch {
      // fall through to platform defaults
    }
  }
  const platform = detectClientPlatform();
  return {
    version: WORKSPACEX_CURRENT_VERSION,
    label: WORKSPACEX_CURRENT_VERSION,
    platform,
    arch: detectClientArch(platform),
  };
}

export async function checkWorkspaceXUpdate(
  knownMode?: DesktopUpdateRuntimeMode,
  locale: Locale = "zh-CN",
): Promise<DesktopUpdateCheckState> {
  const current = await readCurrentVersionInfo();
  const mode = knownMode ?? detectDesktopBridgeModeSync() ?? "browser";

  if (mode === "browser") {
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      arch: current.arch,
      latestVersion: current.version,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: "",
      sha256: "",
      filename: "",
      checkedAt: Date.now(),
    };
  }

  // 1. Tauri 2 or Electron IPC bridge
  const bridge = getDesktopBridge(locale);
  if (bridge?.checkDesktopUpdate) {
    try {
      const res = await bridge.checkDesktopUpdate();
      if (res) {
        const platform = normalizePlatform(res.platform);
        const arch = normalizeArch(res.arch) ?? current.arch;
        const downloadUrl = (res.downloadUrl ?? "").trim();
        const filename = res.filename || (downloadUrl ? extractFilenameFromUrl(downloadUrl, "") : "");
        const error =
          res.error ||
          (res.hasUpdate && !downloadUrl
            ? translate(locale, "shell.updater.noPackageForHost", { platform, arch })
            : undefined);
        return {
          currentVersion: res.currentVersion,
          versionLabel: res.label || `v${res.currentVersion}`,
          platform,
          arch,
          latestVersion: res.latestVersion,
          hasUpdate: Boolean(res.hasUpdate && downloadUrl && !error),
          notes: res.notes,
          releaseDate: res.releaseDate,
          downloadUrl: error ? "" : downloadUrl,
          sha256: res.sha256 ?? "",
          filename: error ? "" : filename,
          size: res.size,
          checkedAt: Date.now(),
          error,
          downloadState: res.downloadState ?? null,
        };
      }
      return {
        currentVersion: current.version,
        versionLabel: current.label,
        platform: current.platform,
        arch: current.arch,
        latestVersion: current.version,
        hasUpdate: false,
        notes: "",
        releaseDate: "",
        downloadUrl: "",
        sha256: "",
        filename: "",
        checkedAt: Date.now(),
        error: translate(locale, "shell.updater.err.bridgeEmptyResponse"),
      };
    } catch (err) {
      // Fall back to the local core gateway HTTP endpoint when desktop IPC fails (e.g. Tauri ACL rejection).
      const coreFallback = await probeLocalCoreUpdateGateway(locale);
      if (coreFallback) return coreFallback;
      return {
        currentVersion: current.version,
        versionLabel: current.label,
        platform: current.platform,
        arch: current.arch,
        latestVersion: current.version,
        hasUpdate: false,
        notes: "",
        releaseDate: "",
        downloadUrl: "",
        sha256: "",
        filename: "",
        checkedAt: Date.now(),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // 2. Verified Rust Core Gateway (`/_core/update-check`)
  if (mode === "core") {
    const coreRes = await probeLocalCoreUpdateGateway(locale);
    if (coreRes) return coreRes;
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      arch: current.arch,
      latestVersion: current.version,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: "",
      sha256: "",
      filename: "",
      checkedAt: Date.now(),
      error: translate(locale, "shell.updater.err.coreGatewayUnreachable"),
    };
  }

  // 3. Legacy Electron bridge without checkDesktopUpdate IPC: query manifest and match host platform/arch
  try {
    const response = await fetch(`${WORKSPACEX_UPDATE_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = (await response.json()) as Partial<WorkspaceXUpdateManifest>;
    const selected = selectManifestAssetForHost(manifest, current.platform, current.arch, locale);
    if (selected.error) {
      return {
        currentVersion: current.version,
        versionLabel: current.label,
        platform: current.platform,
        arch: current.arch,
        latestVersion: manifest.version || current.version,
        hasUpdate: false,
        notes: manifest.notes ?? "",
        releaseDate: manifest.releaseDate ?? "",
        downloadUrl: "",
        sha256: "",
        filename: "",
        checkedAt: Date.now(),
        error: selected.error,
      };
    }
    const platInfo = selected.asset;
    const latestVersion = platInfo?.version || manifest.version || current.version;
    const newer = compareSemver(latestVersion, current.version) > 0;
    const downloadUrl = (platInfo?.url ?? "").trim();
    if (newer && !downloadUrl) {
      return {
        currentVersion: current.version,
        versionLabel: current.label,
        platform: current.platform,
        arch: current.arch,
        latestVersion,
        hasUpdate: false,
        notes: manifest.notes ?? "",
        releaseDate: manifest.releaseDate ?? "",
        downloadUrl: "",
        sha256: "",
        filename: "",
        checkedAt: Date.now(),
        error: translate(locale, "shell.updater.noPackageForHost", {
          platform: current.platform,
          arch: current.arch,
        }),
      };
    }
    const filename = platInfo?.filename || (downloadUrl ? extractFilenameFromUrl(downloadUrl, "") : "");
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      arch: current.arch,
      latestVersion,
      hasUpdate: newer,
      notes: manifest.notes ?? "",
      releaseDate: manifest.releaseDate ?? "",
      downloadUrl,
      sha256: platInfo?.sha256 ?? "",
      filename,
      size: platInfo?.size,
      checkedAt: Date.now(),
    };
  } catch (err) {
    return {
      currentVersion: current.version,
      versionLabel: current.label,
      platform: current.platform,
      arch: current.arch,
      latestVersion: current.version,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: "",
      sha256: "",
      filename: "",
      checkedAt: Date.now(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface StartUpdateDownloadParams {
  url: string;
  version?: string;
  filename?: string;
  expectedSha256?: string;
  runtimeMode?: DesktopUpdateRuntimeMode;
  locale?: Locale;
}

export interface StartUpdateDownloadResult {
  mode: UpdateExecutionMode;
  downloadState?: UpdateDownloadState;
}

export async function startDesktopUpdateDownload(
  params: StartUpdateDownloadParams,
): Promise<StartUpdateDownloadResult> {
  const locale: Locale = params.locale ?? "zh-CN";
  const url = params.url.trim();
  if (!url) {
    throw new Error(translate(locale, "shell.updater.err.downloadUrlNotFound"));
  }

  const w = getWindowWithBridges();
  const invoke = w?.__TAURI__?.core?.invoke;
  const filename = params.filename || extractFilenameFromUrl(url, "WorkspaceX-Installer");
  const mode = params.runtimeMode ?? detectDesktopBridgeModeSync() ?? "browser";

  if (mode === "browser") {
    throw new Error(translate(locale, "shell.updater.err.browserNoUpgrade"));
  }

  const normalizedSha = normalizeExpectedSha256(params.expectedSha256);
  if ((mode === "tauri" || mode === "electron" || mode === "core") && !normalizedSha) {
    throw new Error(translate(locale, "shell.updater.err.missingDownloadSha"));
  }

  if (mode === "tauri" && typeof invoke === "function") {
    const downloadState = await invoke<UpdateDownloadState>("download_update", {
      url,
      version: params.version,
      filename,
      expectedSha256: normalizedSha ?? undefined,
    });
    return { mode: "tauri", downloadState };
  }

  if (mode === "electron" && hasElectronNativeUpdater() && w?.workspaceXDesktop?.downloadDesktopUpdate) {
    const downloadState = await w.workspaceXDesktop.downloadDesktopUpdate({
      url,
      version: params.version,
      filename,
      expectedSha256: normalizedSha ?? undefined,
      expected_sha256: normalizedSha ?? undefined,
    });
    if (!downloadState || typeof downloadState.status !== "string") {
      throw new Error(translate(locale, "shell.updater.err.downloaderInvalidState"));
    }
    return { mode: "electron", downloadState };
  }

  if (mode === "core") {
    const res = await fetch("/_core/update-download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        version: params.version,
        filename,
        expected_sha256: normalizedSha ?? undefined,
      }),
    });
    const data = (await res.json().catch(() => null)) as (Partial<UpdateDownloadState> & { ok?: boolean }) | null;
    if (!res.ok) {
      throw new Error(
        data?.error ||
          translate(locale, "shell.updater.err.startDownloadHttp", { status: res.status }),
      );
    }
    if (!data || typeof data.status !== "string") {
      throw new Error(translate(locale, "shell.updater.err.coreInvalidDownloadState"));
    }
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

  if (mode === "electron-bridge" && typeof w?.workspaceXDesktop?.openExternalUrl === "function") {
    const opened = await Promise.resolve(w.workspaceXDesktop.openExternalUrl(url));
    if (opened === false) {
      throw new Error(translate(locale, "shell.updater.err.untrustedExternalUrl"));
    }
    return { mode: "electron-bridge" };
  }

  throw new Error(translate(locale, "shell.updater.err.noNativeChannel"));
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
      filePath: filePath ?? undefined,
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
