import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";

export const WORKSPACEX_DESKTOP_FALLBACK_VERSION = "0.3.28";
export const WORKSPACEX_UPDATE_MANIFEST_URL = "https://files.workspacex.cn/workspacex/latest.json"; // egress-allowed: 仅在非严格离线模式（WORKSPACEX_STRICT_OFFLINE=0）且用户显式检查客户端更新时请求官方清单

/**
 * Local desktop edition defaults to strict offline mode (zero background update or telemetry
 * egress) unless WORKSPACEX_STRICT_OFFLINE is explicitly set to "0" or "false".
 */
export function isStrictOfflineDesktopEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.WORKSPACEX_STRICT_OFFLINE ?? "").trim().toLowerCase();
  return raw !== "0" && raw !== "false";
}

export type DesktopUpdatePhase = "idle" | "downloading" | "verifying" | "ready" | "installing" | "error";
export type DesktopHostPlatform = "macos" | "windows";
export type DesktopHostArch = "arm64" | "x64";
export type DesktopPlatformInput = "macos" | "darwin" | "windows" | "win32" | (string & {});
export type DesktopArchInput =
  | "arm64"
  | "aarch64"
  | "x64"
  | "x86_64"
  | "x86-64"
  | "amd64"
  | "win64"
  | (string & {});

export interface DesktopUpdateDownloadState {
  status: DesktopUpdatePhase;
  version: string | null;
  url: string | null;
  filename: string | null;
  file_path: string | null;
  downloaded_bytes: number;
  total_bytes: number;
  percent: number;
  sha256: string | null;
  verified: boolean;
  error: string | null;
  updated_at: number;
}

export interface StartDesktopDownloadInput {
  url: string;
  version?: string | null;
  filename?: string | null;
  arch?: string | null;
  declaredArch?: string | null;
  expected_sha256?: string | null;
  expectedSha256?: string | null;
}

export interface InstallDesktopUpdateResult {
  ok: boolean;
  auto_install?: boolean;
  status: string;
  message: string;
  file_path?: string | null;
  error?: string | null;
}

export interface ElectronManifestPlatformAsset {
  version?: string;
  filename?: string;
  url?: string;
  sha256?: string;
  size?: number;
  arch?: string;
}

export interface DesktopUpdateCheckResult {
  currentVersion: string;
  label: string;
  platform: DesktopHostPlatform;
  arch: DesktopHostArch;
  latestVersion: string;
  hasUpdate: boolean;
  notes: string;
  releaseDate: string;
  downloadUrl: string;
  filename: string;
  sha256: string;
  size?: number;
  cancelled?: boolean;
  offlineMode?: boolean;
  error?: string;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const TRUSTED_UPDATE_HOSTS = new Set(["files.workspacex.cn", "workspacex.cn", "workspacex.us"]);

const UNSUPPORTED_ARCH_TOKEN_RE =
  /(^|[^a-z0-9])(ia32|i386|i686|x86(?![-_]?64)|armv7l?|armhf|arm32|mips(?:64)?|riscv(?:64)?|ppc(?:64(?:le)?)?|s390x?)(?=[^a-z0-9]|$)/i;
const ARM64_TOKEN_RE = /(^|[^a-z0-9])(arm64|aarch64)(?=[^a-z0-9]|$)/i;
const X64_TOKEN_RE = /(^|[^a-z0-9])(x64|x86[-_]64|amd64|win64)(?=[^a-z0-9]|$)/i;
const UNIVERSAL_TOKEN_RE = /(^|[^a-z0-9])(universal2?)(?=[^a-z0-9]|$)/i;
const MACOS_OS_TOKEN_RE = /(^|[^a-z0-9])(macos|darwin|osx)(?=[^a-z0-9]|$)/i;
const WINDOWS_OS_TOKEN_RE = /(^|[^a-z0-9])(windows|win32|win64)(?=[^a-z0-9]|$)/i;

export function normalizeExpectedSha256(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  return SHA256_HEX_RE.test(normalized) ? normalized : null;
}

export function normalizeDesktopHostPlatform(raw?: string | null): DesktopHostPlatform | null {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "macos" || lower === "darwin") return "macos";
  if (lower === "windows" || lower === "win32") return "windows";
  return null;
}

export function normalizeDesktopHostArch(raw?: string | null): DesktopHostArch | null {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "arm64" || lower === "aarch64") return "arm64";
  if (
    lower === "x64"
    || lower === "x86_64"
    || lower === "x86-64"
    || lower === "amd64"
    || lower === "win64"
  ) {
    return "x64";
  }
  return null;
}

export function parseSemverTuple(raw: string): [number, number, number] {
  const parts = raw.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function isNewerDesktopVersion(latest: string, current: string): boolean {
  const a = parseSemverTuple(latest);
  const b = parseSemverTuple(current);
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]!;
  }
  return false;
}

export function parseTrustedUpdateUrl(raw: unknown, allowLoopbackForTest = false): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !URL.canParse(trimmed)) return null;
  const parsed = new URL(trimmed);
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (parsed.protocol === "https:" && TRUSTED_UPDATE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return parsed.toString();
  }
  if (
    allowLoopbackForTest
    && parsed.protocol === "http:"
    && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
  ) {
    return parsed.toString();
  }
  return null;
}

function decodeUriSafe(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extractUrlPathname(rawUrl: string): string {
  try {
    return decodeUriSafe(new URL(rawUrl).pathname);
  } catch {
    return decodeUriSafe(rawUrl.split("?")[0]?.split("#")[0] ?? "");
  }
}

function extractUrlBasename(rawUrl: string): string {
  const pathname = extractUrlPathname(rawUrl);
  return pathname.split("/").filter(Boolean).pop() ?? "";
}

function inferInstallerPlatformFromExtension(name: string): DesktopHostPlatform | null {
  const lower = name.trim().toLowerCase();
  if (!lower) return null;
  if (lower.endsWith(".dmg") || lower.endsWith(".pkg")) return "macos";
  if (lower.endsWith(".exe") || lower.endsWith(".msi")) return "windows";
  return null;
}

function isValidInstallerExtensionForPlatform(
  platform: DesktopHostPlatform,
  name: string,
): boolean {
  return inferInstallerPlatformFromExtension(name) === platform;
}

function parseDeclaredArchToken(
  rawArchInput: string,
  platform: DesktopHostPlatform | null,
): { arch: DesktopHostArch | "universal" | null; error?: string } {
  const rawArch = rawArchInput.trim().toLowerCase();
  if (!rawArch) return { arch: null };
  if (UNSUPPORTED_ARCH_TOKEN_RE.test(rawArch)) {
    return { arch: null, error: `更新清单包含不支持的 CPU 架构声明：${rawArchInput}` };
  }
  if (rawArch === "universal" || rawArch === "universal2") {
    if (platform !== null && platform !== "macos") {
      return { arch: null, error: `平台 ${platform} 不支持 universal 安装包` };
    }
    return { arch: "universal" };
  }
  if (rawArch === "win64" && platform === "macos") {
    return { arch: null, error: "平台 macos 不支持 Windows 架构声明 (win64)" };
  }
  const normalized = normalizeDesktopHostArch(rawArch);
  if (!normalized) {
    return { arch: null, error: `更新清单包含不支持的未知架构声明：${rawArchInput}` };
  }
  return { arch: normalized };
}

function inspectArchAndOsTokens(
  label: string,
  rawText: string,
  platform: DesktopHostPlatform | null,
): {
  arch: DesktopHostArch | "universal" | null;
  osHint: DesktopHostPlatform | null;
  error?: string;
} {
  const text = rawText.trim().toLowerCase();
  if (!text) return { arch: null, osHint: null };
  if (UNSUPPORTED_ARCH_TOKEN_RE.test(text)) {
    return { arch: null, osHint: null, error: `安装包${label}包含不支持的 CPU 架构：${rawText}` };
  }

  const hasMacToken = MACOS_OS_TOKEN_RE.test(text);
  const hasWinToken = WINDOWS_OS_TOKEN_RE.test(text);
  if (hasMacToken && hasWinToken) {
    return { arch: null, osHint: null, error: `安装包${label}同时包含冲突的操作系统标识：${rawText}` };
  }
  if (platform === "macos" && hasWinToken) {
    return { arch: null, osHint: "windows", error: `安装包${label}包含与平台 macos 冲突的 Windows 标识：${rawText}` };
  }
  if (platform === "windows" && hasMacToken) {
    return { arch: null, osHint: "macos", error: `安装包${label}包含与平台 windows 冲突的 macOS 标识：${rawText}` };
  }

  const hasUniversal = UNIVERSAL_TOKEN_RE.test(text);
  const hasArm = ARM64_TOKEN_RE.test(text);
  const hasX64 = X64_TOKEN_RE.test(text);
  if (hasUniversal && platform !== null && platform !== "macos") {
    return { arch: null, osHint: hasMacToken ? "macos" : null, error: `平台 ${platform} 不支持 universal 安装包` };
  }
  if (hasUniversal && hasWinToken) {
    return { arch: null, osHint: "windows", error: `Windows 安装包不支持 universal 架构标识：${rawText}` };
  }
  if (hasUniversal && (hasArm || hasX64)) {
    return { arch: null, osHint: null, error: `安装包${label}同时包含冲突的架构标识：${rawText}` };
  }
  if (hasArm && hasX64) {
    return { arch: null, osHint: null, error: `安装包${label}同时包含冲突的架构标识 (arm64/x64)：${rawText}` };
  }

  const osHint: DesktopHostPlatform | null = hasMacToken ? "macos" : hasWinToken ? "windows" : null;
  if (hasUniversal) return { arch: "universal", osHint };
  if (hasArm) return { arch: "arm64", osHint };
  if (hasX64) return { arch: "x64", osHint };
  return { arch: null, osHint };
}

function validateAssetClueConsistency(
  asset: { filename?: string | null; url: string; arch?: string | null },
  platform: DesktopHostPlatform | null,
  arch: DesktopHostArch | null,
): string | null {
  const explicitName = (asset.filename ?? "").trim();
  const urlPathname = extractUrlPathname(asset.url);
  const urlBasename = extractUrlBasename(asset.url);

  const explicitExtOs = explicitName ? inferInstallerPlatformFromExtension(explicitName) : null;
  const urlExtOs = urlBasename ? inferInstallerPlatformFromExtension(urlBasename) : null;
  if (explicitExtOs && urlExtOs && explicitExtOs !== urlExtOs) {
    return `安装包文件名 (${explicitName}) 与下载链接 (${urlBasename}) 平台格式冲突`;
  }
  const effectiveOs = platform ?? explicitExtOs ?? urlExtOs;

  const declaredRes = parseDeclaredArchToken(asset.arch ?? "", effectiveOs);
  if (declaredRes.error) return declaredRes.error;
  if (declaredRes.arch && arch && declaredRes.arch !== "universal" && declaredRes.arch !== arch) {
    return `当前平台/架构 (${effectiveOs ?? "unknown"}-${arch}) 与安装包声明架构 (${declaredRes.arch}) 冲突`;
  }

  const explicitRes = inspectArchAndOsTokens("文件名", explicitName, effectiveOs);
  if (explicitRes.error) return explicitRes.error;
  const urlRes = inspectArchAndOsTokens("下载链接", urlPathname || urlBasename, effectiveOs);
  if (urlRes.error) return urlRes.error;

  if (explicitRes.osHint && urlRes.osHint && explicitRes.osHint !== urlRes.osHint) {
    return `安装包文件名 (${explicitRes.osHint}) 与下载链接 (${urlRes.osHint}) 操作系统标识矛盾`;
  }

  const archClues: Array<{ source: string; value: DesktopHostArch | "universal" }> = [];
  if (declaredRes.arch) archClues.push({ source: "声明架构", value: declaredRes.arch });
  if (explicitRes.arch) archClues.push({ source: "文件名", value: explicitRes.arch });
  if (urlRes.arch) archClues.push({ source: "下载链接", value: urlRes.arch });

  if (arch) {
    for (const clue of archClues) {
      if (clue.value !== "universal" && clue.value !== arch) {
        return `当前平台/架构 (${effectiveOs ?? "unknown"}-${arch}) 与安装包${clue.source}架构 (${clue.value}) 冲突`;
      }
    }
  }

  for (let i = 0; i < archClues.length; i += 1) {
    for (let j = i + 1; j < archClues.length; j += 1) {
      if (archClues[i]!.value !== archClues[j]!.value) {
        return `安装包${archClues[i]!.source} (${archClues[i]!.value}) 与${archClues[j]!.source} (${archClues[j]!.value}) 架构矛盾`;
      }
    }
  }

  return null;
}

/**
 * BL-020: Strict 4-platform (`darwin/arm64`, `darwin/x64`, `win32/x64`, `win32/arm64`)
 * manifest/download asset validator. Rejects any asset whose URL host, installer extension,
 * `declaredArch`, `filename`, or decoded `url` pathname contradicts the host `(platform, arch)`
 * or contradicts another explicit architecture clue.
 */
export function validateElectronPlatformAsset(
  asset: ElectronManifestPlatformAsset,
  rawPlatform: DesktopPlatformInput,
  rawArch: DesktopArchInput,
  matchedViaExactKey = true,
  allowLoopbackForTest = false,
): string | null {
  const platform = normalizeDesktopHostPlatform(rawPlatform);
  const arch = normalizeDesktopHostArch(rawArch);
  if (!platform) {
    return `当前操作系统 (${String(rawPlatform)}) 暂不支持客户端自动更新`;
  }
  if (!arch) {
    return `无法识别或不支持当前 CPU 架构 (${String(rawArch)})，已拒绝匹配更新包`;
  }

  const rawUrl = (asset.url ?? "").trim();
  const trustedUrl = parseTrustedUpdateUrl(rawUrl, allowLoopbackForTest);
  if (!rawUrl || !trustedUrl) {
    return `当前平台/架构 (${platform}-${arch}) 缺少受信任的更新包下载地址`;
  }

  const urlBasename = extractUrlBasename(trustedUrl);
  const explicitName = (asset.filename ?? "").trim();
  const effectiveName = explicitName || urlBasename;
  if (
    !effectiveName
    || !isValidInstallerExtensionForPlatform(platform, effectiveName)
    || (explicitName && !isValidInstallerExtensionForPlatform(platform, explicitName))
    || (urlBasename && !isValidInstallerExtensionForPlatform(platform, urlBasename))
  ) {
    return `安装包格式与当前平台 (${platform}) 不匹配：${explicitName || urlBasename || rawUrl}`;
  }

  const clueError = validateAssetClueConsistency(
    { filename: explicitName, url: trustedUrl, arch: asset.arch },
    platform,
    arch,
  );
  if (clueError) return clueError;

  if (!matchedViaExactKey) {
    const urlPathname = extractUrlPathname(trustedUrl);
    const hasExplicitClue =
      Boolean(parseDeclaredArchToken(asset.arch ?? "", platform).arch)
      || Boolean(inspectArchAndOsTokens("文件名", explicitName, platform).arch)
      || Boolean(inspectArchAndOsTokens("下载链接", urlPathname || urlBasename, platform).arch);
    if (!hasExplicitClue) {
      return `当前平台/架构 (${platform}-${arch}) 无法确认通用更新包的适用架构，已拒绝匹配`;
    }
  }

  if (!normalizeExpectedSha256(asset.sha256)) {
    return `当前平台/架构 (${platform}-${arch}) 更新清单缺少或包含无效的 SHA-256 校验摘要`;
  }

  return null;
}

export function resolveElectronPlatformAsset(
  platforms: Record<string, ElectronManifestPlatformAsset | undefined> | undefined,
  rawPlatform: DesktopPlatformInput,
  rawArch: DesktopArchInput,
  allowLoopbackForTest = false,
): { asset?: ElectronManifestPlatformAsset; error?: string } {
  const platform = normalizeDesktopHostPlatform(rawPlatform);
  const arch = normalizeDesktopHostArch(rawArch);
  if (!platform) {
    return { error: `当前操作系统 (${String(rawPlatform)}) 暂不支持客户端自动更新` };
  }
  if (!arch) {
    return { error: `无法识别或不支持当前 CPU 架构 (${String(rawArch)})，已拒绝匹配更新包` };
  }
  if (!platforms || typeof platforms !== "object") {
    return { error: `更新清单缺少平台配置（${platform}-${arch}）` };
  }

  const aliases =
    platform === "macos"
      ? arch === "arm64"
        ? [
            "macos-arm64",
            "macos_arm64",
            "macos-aarch64",
            "macos_aarch64",
            "darwin-arm64",
            "darwin_arm64",
            "darwin-aarch64",
            "darwin_aarch64",
          ]
        : [
            "macos-x64",
            "macos_x64",
            "macos-x86_64",
            "macos_x86_64",
            "macos-x86-64",
            "darwin-x64",
            "darwin_x64",
            "darwin-x86_64",
            "darwin_x86_64",
            "darwin-x86-64",
          ]
      : arch === "arm64"
        ? [
            "windows-arm64",
            "windows_arm64",
            "windows-aarch64",
            "windows_aarch64",
            "win32-arm64",
            "win32_arm64",
            "win32-aarch64",
            "win-arm64",
          ]
        : [
            "windows-x64",
            "windows_x64",
            "windows-x86_64",
            "windows_x86_64",
            "windows-x86-64",
            "windows-amd64",
            "win32-x64",
            "win32_x64",
            "win32-x86_64",
            "win64",
            "win-x64",
          ];

  const entries = Object.entries(platforms);
  for (const key of aliases) {
    const found = entries.find(([k]) => k.trim().toLowerCase() === key)?.[1];
    if (found) {
      const err = validateElectronPlatformAsset(found, platform, arch, true, allowLoopbackForTest);
      return err ? { error: err } : { asset: found };
    }
  }

  const genericKeys = platform === "macos" ? ["macos", "darwin"] : ["windows", "win32"];
  for (const gk of genericKeys) {
    const generic = entries.find(([k]) => k.trim().toLowerCase() === gk)?.[1];
    if (generic) {
      const err = validateElectronPlatformAsset(generic, platform, arch, false, allowLoopbackForTest);
      return err ? { error: err } : { asset: generic };
    }
  }

  return { error: `当前平台/架构 (${platform}-${arch}) 暂无可用更新包` };
}

export function safeUpdateFilename(url: string, explicit?: string | null): string {
  const candidate = (explicit ?? "").trim() || basename(extractUrlPathname(url)) || "WorkspaceX-Update.bin";
  const cleaned = candidate.replace(/[^a-zA-Z0-9._-]/g, "_");
  return cleaned.length > 0 && cleaned !== "." && cleaned !== ".." ? cleaned : "WorkspaceX-Update.bin";
}

async function computeFileSha256(filePath: string): Promise<string> {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

function initialState(): DesktopUpdateDownloadState {
  return {
    status: "idle",
    version: null,
    url: null,
    filename: null,
    file_path: null,
    downloaded_bytes: 0,
    total_bytes: 0,
    percent: 0,
    sha256: null,
    verified: false,
    error: null,
    updated_at: Date.now(),
  };
}

export interface DesktopUpdaterOptions {
  downloadDir?: string;
  platform?: DesktopPlatformInput | null;
  arch?: DesktopArchInput | null;
  currentVersion?: string | null;
  manifestUrl?: string;
  fetchImpl?: typeof fetch;
  allowLoopbackForTest?: boolean;
  strictOffline?: boolean;
  openInstallerPath?: (filePath: string) => Promise<string>;
  revealInFolder?: (filePath: string) => void;
}

export class ElectronDesktopUpdater {
  private state: DesktopUpdateDownloadState = initialState();
  private activeAbort: AbortController | null = null;
  private activeCheckAbort: AbortController | null = null;
  private verifiedFilePath: string | null = null;
  private verifiedSha256: string | null = null;
  // BL-021: Monotonic operation/session generation counter guarding ALL async boundaries
  // (checkForUpdates, downloadUpdate/startDownload, pre-install SHA-256 recheck, and
  // openInstallerPath resolve + reject callbacks) against post-cancel state revival.
  private operationGeneration = 0;
  private readonly downloadDir: string;
  private readonly configuredPlatformRaw: string | null;
  private readonly configuredArchRaw: string | null;
  private readonly currentVersion: string;
  private readonly manifestUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly allowLoopbackForTest: boolean;
  private readonly strictOffline: boolean;
  private readonly openInstallerPath: (filePath: string) => Promise<string>;
  private readonly revealInFolder?: (filePath: string) => void;

  constructor(options: DesktopUpdaterOptions = {}) {
    this.downloadDir = options.downloadDir ?? join(tmpdir(), "workspacex-updates");
    this.configuredPlatformRaw =
      typeof options.platform === "string" && options.platform.trim().length > 0
        ? options.platform.trim()
        : null;
    this.configuredArchRaw =
      typeof options.arch === "string" && options.arch.trim().length > 0
        ? options.arch.trim()
        : null;
    const rawVersion = (options.currentVersion ?? "").trim();
    this.currentVersion = rawVersion || WORKSPACEX_DESKTOP_FALLBACK_VERSION;
    this.manifestUrl = (options.manifestUrl ?? "").trim() || WORKSPACEX_UPDATE_MANIFEST_URL;
    this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.allowLoopbackForTest = options.allowLoopbackForTest ?? false;
    this.strictOffline = options.strictOffline ?? false;
    this.openInstallerPath = options.openInstallerPath ?? (async () => "");
    this.revealInFolder = options.revealInFolder;
  }

  getState(): DesktopUpdateDownloadState {
    return { ...this.state };
  }

  getOperationGeneration(): number {
    return this.operationGeneration;
  }

  cancelDownload(): DesktopUpdateDownloadState {
    this.operationGeneration += 1;
    this.activeAbort?.abort();
    this.activeAbort = null;
    this.activeCheckAbort?.abort();
    this.activeCheckAbort = null;
    this.verifiedFilePath = null;
    this.verifiedSha256 = null;
    if (
      this.state.status === "downloading"
      || this.state.status === "verifying"
      || this.state.status === "ready"
      || this.state.status === "installing"
    ) {
      this.state = {
        ...this.state,
        status: "idle",
        file_path: null,
        downloaded_bytes: 0,
        total_bytes: 0,
        sha256: null,
        verified: false,
        percent: 0,
        error: null,
        updated_at: Date.now(),
      };
    }
    return this.getState();
  }

  cancel(): DesktopUpdateDownloadState {
    return this.cancelDownload();
  }

  abort(): DesktopUpdateDownloadState {
    return this.cancelDownload();
  }

  async checkForUpdates(options?: {
    currentVersion?: string | null;
    label?: string | null;
    platform?: DesktopPlatformInput | null;
    arch?: DesktopArchInput | null;
  }): Promise<DesktopUpdateCheckResult> {
    const rawVersion = (options?.currentVersion ?? "").trim();
    const currentVersion = rawVersion || this.currentVersion || WORKSPACEX_DESKTOP_FALLBACK_VERSION;
    const label = (options?.label ?? "").trim() || currentVersion;
    const rawPlatform = options?.platform ?? this.configuredPlatformRaw ?? process.platform;
    const rawArch = options?.arch ?? this.configuredArchRaw ?? process.arch;
    const platform = normalizeDesktopHostPlatform(rawPlatform) ?? "macos";
    const arch = normalizeDesktopHostArch(rawArch) ?? "x64";

    const hasActiveTransfer =
      this.state.status === "downloading"
      || this.state.status === "verifying"
      || this.state.status === "installing";
    if (!hasActiveTransfer) {
      this.operationGeneration += 1;
    }
    const opGen = this.operationGeneration;

    this.activeCheckAbort?.abort();
    const checkController = new AbortController();
    this.activeCheckAbort = checkController;
    const isStale = () => this.operationGeneration !== opGen || checkController.signal.aborted;

    const strictPlatform = normalizeDesktopHostPlatform(rawPlatform);
    const strictArch = normalizeDesktopHostArch(rawArch);
    if (this.strictOffline) {
      return {
        currentVersion,
        label,
        platform: strictPlatform ?? platform,
        arch: strictArch ?? arch,
        latestVersion: currentVersion,
        hasUpdate: false,
        notes: "",
        releaseDate: "",
        downloadUrl: "",
        filename: "",
        sha256: "",
        offlineMode: true,
      };
    }
    if (!strictPlatform || !strictArch) {
      return {
        currentVersion,
        label,
        platform,
        arch,
        latestVersion: currentVersion,
        hasUpdate: false,
        notes: "",
        releaseDate: "",
        downloadUrl: "",
        filename: "",
        sha256: "",
        error: `当前平台/架构 (${String(rawPlatform)}-${String(rawArch)}) 暂不支持客户端自动更新`,
      };
    }

    try {
      const separator = this.manifestUrl.includes("?") ? "&" : "?";
      const timeoutSignal = AbortSignal.timeout(8000);
      const res = await this.fetchImpl(`${this.manifestUrl}${separator}t=${Date.now()}`, {
        headers: { "cache-control": "no-cache" },
        signal: AbortSignal.any([checkController.signal, timeoutSignal]),
      });
      if (isStale()) {
        return {
          currentVersion,
          label,
          platform: strictPlatform,
          arch: strictArch,
          latestVersion: currentVersion,
          hasUpdate: false,
          notes: "",
          releaseDate: "",
          downloadUrl: "",
          filename: "",
          sha256: "",
          cancelled: true,
        };
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        version?: string;
        releaseDate?: string;
        notes?: string;
        platforms?: Record<string, ElectronManifestPlatformAsset | undefined>;
      };
      if (isStale()) {
        return {
          currentVersion,
          label,
          platform: strictPlatform,
          arch: strictArch,
          latestVersion: currentVersion,
          hasUpdate: false,
          notes: "",
          releaseDate: "",
          downloadUrl: "",
          filename: "",
          sha256: "",
          cancelled: true,
        };
      }

      const resolved = resolveElectronPlatformAsset(
        data.platforms,
        strictPlatform,
        strictArch,
        this.allowLoopbackForTest,
      );
      if (resolved.error) {
        return {
          currentVersion,
          label,
          platform: strictPlatform,
          arch: strictArch,
          latestVersion: data.version || currentVersion,
          hasUpdate: false,
          notes: data.notes || "",
          releaseDate: data.releaseDate || "",
          downloadUrl: "",
          filename: "",
          sha256: "",
          error: resolved.error,
        };
      }

      const plat = resolved.asset;
      const latestVersion = plat?.version || data.version || currentVersion;
      const newer = isNewerDesktopVersion(latestVersion, currentVersion);
      if (newer && !plat?.url) {
        return {
          currentVersion,
          label,
          platform: strictPlatform,
          arch: strictArch,
          latestVersion,
          hasUpdate: false,
          notes: data.notes || "",
          releaseDate: data.releaseDate || "",
          downloadUrl: "",
          filename: "",
          sha256: "",
          error: `当前平台/架构 (${strictPlatform}-${strictArch}) 暂无可用安装包`,
        };
      }

      return {
        currentVersion,
        label,
        platform: strictPlatform,
        arch: strictArch,
        latestVersion,
        hasUpdate: newer,
        notes: data.notes || "",
        releaseDate: data.releaseDate || "",
        downloadUrl: plat?.url || "",
        filename: plat?.filename || "",
        sha256: plat?.sha256 || "",
        size: typeof plat?.size === "number" ? plat.size : undefined,
      };
    } catch (err) {
      if (isStale()) {
        return {
          currentVersion,
          label,
          platform: strictPlatform,
          arch: strictArch,
          latestVersion: currentVersion,
          hasUpdate: false,
          notes: "",
          releaseDate: "",
          downloadUrl: "",
          filename: "",
          sha256: "",
          cancelled: true,
        };
      }
      return {
        currentVersion,
        label,
        platform: strictPlatform,
        arch: strictArch,
        latestVersion: currentVersion,
        hasUpdate: false,
        notes: "",
        releaseDate: "",
        downloadUrl: "",
        filename: "",
        sha256: "",
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (this.activeCheckAbort === checkController) {
        this.activeCheckAbort = null;
      }
    }
  }

  downloadUpdate(input: StartDesktopDownloadInput): DesktopUpdateDownloadState {
    return this.startDownload(input);
  }

  startDownload(input: StartDesktopDownloadInput): DesktopUpdateDownloadState {
    if (this.strictOffline) {
      this.state = {
        ...initialState(),
        status: "error",
        error: "严格离线模式下已禁止在线下载更新包，请使用「帮助 → 安装离线更新包…」。",
        updated_at: Date.now(),
      };
      return this.getState();
    }
    if (this.state.status === "downloading" || this.state.status === "verifying") {
      return this.getState();
    }

    const trustedUrl = parseTrustedUpdateUrl(input.url, this.allowLoopbackForTest);
    if (!trustedUrl) {
      this.verifiedFilePath = null;
      this.verifiedSha256 = null;
      this.state = {
        ...initialState(),
        status: "error",
        version: input.version ?? null,
        error: "仅允许从受信任的官方源（files.workspacex.cn）下载更新包。",
        updated_at: Date.now(),
      };
      return this.getState();
    }

    const rawExpected =
      typeof input.expected_sha256 === "string" && input.expected_sha256.trim().length > 0
        ? input.expected_sha256
        : typeof input.expectedSha256 === "string"
          ? input.expectedSha256
          : null;
    const expectedSha = normalizeExpectedSha256(rawExpected);
    if (!expectedSha) {
      this.verifiedFilePath = null;
      this.verifiedSha256 = null;
      this.state = {
        ...initialState(),
        status: "error",
        version: input.version ?? null,
        url: trustedUrl,
        filename: safeUpdateFilename(trustedUrl, input.filename),
        error: "缺少或无效的安装包 SHA-256 校验摘要，已拒绝下载。",
        updated_at: Date.now(),
      };
      return this.getState();
    }

    const declaredArch =
      typeof input.declaredArch === "string" && input.declaredArch.trim().length > 0
        ? input.declaredArch
        : typeof input.arch === "string" && input.arch.trim().length > 0
          ? input.arch
          : undefined;

    const archValidationError =
      this.configuredPlatformRaw !== null || this.configuredArchRaw !== null
        ? validateElectronPlatformAsset(
            {
              url: trustedUrl,
              filename: input.filename ?? undefined,
              sha256: expectedSha,
              arch: declaredArch,
            },
            this.configuredPlatformRaw ?? process.platform,
            this.configuredArchRaw ?? process.arch,
            true,
            this.allowLoopbackForTest,
          )
        : validateAssetClueConsistency(
            {
              url: trustedUrl,
              filename: input.filename ?? undefined,
              arch: declaredArch,
            },
            null,
            null,
          );

    if (archValidationError) {
      this.verifiedFilePath = null;
      this.verifiedSha256 = null;
      this.state = {
        ...initialState(),
        status: "error",
        version: input.version ?? null,
        url: trustedUrl,
        filename: safeUpdateFilename(trustedUrl, input.filename),
        error: archValidationError,
        updated_at: Date.now(),
      };
      return this.getState();
    }

    const filename = safeUpdateFilename(trustedUrl, input.filename);
    mkdirSync(this.downloadDir, { recursive: true });
    const finalPath = join(this.downloadDir, filename);
    const partPath = `${finalPath}.part`;

    const controller = new AbortController();
    this.operationGeneration += 1;
    const opGen = this.operationGeneration;
    this.activeAbort = controller;
    this.verifiedFilePath = null;
    this.verifiedSha256 = null;

    this.state = {
      status: "downloading",
      version: input.version ?? null,
      url: trustedUrl,
      filename,
      file_path: null,
      downloaded_bytes: 0,
      total_bytes: 0,
      percent: 0,
      sha256: null,
      verified: false,
      error: null,
      updated_at: Date.now(),
    };

    void this.runDownload(trustedUrl, finalPath, partPath, expectedSha, controller, opGen);
    return this.getState();
  }

  private async runDownload(
    url: string,
    finalPath: string,
    partPath: string,
    expectedSha: string,
    controller: AbortController,
    opGen: number,
  ): Promise<void> {
    const isStale = () => this.operationGeneration !== opGen || controller.signal.aborted;
    try {
      // Reuse already-downloaded file ONLY when its disk SHA-256 matches expectedSha.
      if (existsSync(finalPath)) {
        const existingSha = await computeFileSha256(finalPath);
        if (isStale()) return;
        if (existingSha === expectedSha) {
          const size = statSync(finalPath).size;
          if (isStale()) return;
          this.verifiedFilePath = finalPath;
          this.verifiedSha256 = existingSha;
          this.state = {
            ...this.state,
            status: "ready",
            file_path: finalPath,
            downloaded_bytes: size,
            total_bytes: size,
            percent: 100,
            sha256: existingSha,
            verified: true,
            error: null,
            updated_at: Date.now(),
          };
          return;
        }
      }

      const res = await this.fetchImpl(url, { signal: controller.signal });
      if (isStale()) return;
      if (!res.ok || !res.body) {
        throw new Error(`下载失败：HTTP ${res.status}`);
      }

      const contentLength = Number.parseInt(res.headers.get("content-length") ?? "0", 10);
      const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0;
      if (isStale()) return;
      this.state = { ...this.state, total_bytes: totalBytes, updated_at: Date.now() };

      const hasher = createHash("sha256");
      const out = createWriteStream(partPath);
      const reader = res.body.getReader();
      let downloaded = 0;
      let lastReport = Date.now();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (isStale()) {
            out.destroy();
            rmSync(partPath, { force: true });
            return;
          }
          if (done) break;
          if (!value) continue;
          const chunk = Buffer.from(value);
          hasher.update(chunk);
          downloaded += chunk.length;
          if (!out.write(chunk)) {
            await new Promise<void>((resolve, reject) => {
              out.once("drain", resolve);
              out.once("error", reject);
            });
            if (isStale()) {
              out.destroy();
              rmSync(partPath, { force: true });
              return;
            }
          }
          const now = Date.now();
          if (now - lastReport >= 200) {
            if (isStale()) {
              out.destroy();
              rmSync(partPath, { force: true });
              return;
            }
            const percent = totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 0;
            this.state = {
              ...this.state,
              downloaded_bytes: downloaded,
              total_bytes: totalBytes,
              percent,
              updated_at: now,
            };
            lastReport = now;
          }
        }
        await new Promise<void>((resolve, reject) => {
          out.once("error", reject);
          out.end(() => resolve());
        });
      } catch (err) {
        out.destroy();
        rmSync(partPath, { force: true });
        throw err;
      }

      if (isStale()) {
        rmSync(partPath, { force: true });
        return;
      }

      this.state = {
        ...this.state,
        status: "verifying",
        downloaded_bytes: downloaded,
        total_bytes: totalBytes || downloaded,
        percent: 99,
        updated_at: Date.now(),
      };

      const actualSha = hasher.digest("hex");
      if (actualSha !== expectedSha) {
        rmSync(partPath, { force: true });
        throw new Error(`安装包 SHA-256 校验失败（期望 ${expectedSha.slice(0, 12)}…，实际 ${actualSha.slice(0, 12)}…）`);
      }

      if (isStale()) {
        rmSync(partPath, { force: true });
        return;
      }

      renameSync(partPath, finalPath);
      if (isStale()) return;
      this.verifiedFilePath = finalPath;
      this.verifiedSha256 = actualSha;
      this.state = {
        ...this.state,
        status: "ready",
        file_path: finalPath,
        downloaded_bytes: downloaded,
        total_bytes: totalBytes || downloaded,
        percent: 100,
        sha256: actualSha,
        verified: true,
        error: null,
        updated_at: Date.now(),
      };
    } catch (err) {
      rmSync(partPath, { force: true });
      if (isStale()) {
        return;
      }
      this.verifiedFilePath = null;
      this.verifiedSha256 = null;
      this.state = {
        ...this.state,
        status: "error",
        file_path: null,
        sha256: null,
        verified: false,
        percent: 0,
        error: err instanceof Error ? err.message : String(err),
        updated_at: Date.now(),
      };
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }

  async installAndRelaunch(filePath?: string | null): Promise<InstallDesktopUpdateResult> {
    return this.installUpdate(filePath);
  }

  async installUpdate(filePath?: string | null): Promise<InstallDesktopUpdateResult> {
    if (this.state.status === "installing") {
      return {
        ok: false,
        auto_install: false,
        status: "installing",
        message: "正在启动安装程序，请稍候…",
        error: "INSTALL_IN_PROGRESS",
      };
    }

    if (
      this.state.status !== "ready"
      || !this.state.verified
      || !this.verifiedFilePath
      || !this.verifiedSha256
    ) {
      return {
        ok: false,
        status: "error",
        message: "安装包尚未通过 SHA-256 校验，已拒绝安装。",
        error: "INSTALLER_NOT_VERIFIED",
      };
    }

    const requestedPath = (filePath ?? "").trim();
    const targetPath = requestedPath || this.verifiedFilePath;
    if (requestedPath && requestedPath !== this.verifiedFilePath) {
      return {
        ok: false,
        status: "error",
        message: "安装路径与已校验的安装包不一致，已拒绝安装。",
        error: "INSTALLER_PATH_MISMATCH",
      };
    }
    if (!existsSync(targetPath)) {
      this.verifiedFilePath = null;
      this.verifiedSha256 = null;
      this.state = {
        ...this.state,
        status: "error",
        file_path: null,
        sha256: null,
        verified: false,
        percent: 0,
        error: "尚未找到已下载的安装包，请先重新下载。",
        updated_at: Date.now(),
      };
      return {
        ok: false,
        status: "error",
        message: "尚未找到已下载的安装包，请先重新下载。",
        error: "INSTALLER_NOT_FOUND",
      };
    }

    this.operationGeneration += 1;
    const opGen = this.operationGeneration;
    const expectedPath = this.verifiedFilePath;
    const expectedSha = this.verifiedSha256;
    const isStaleInstall = () =>
      this.operationGeneration !== opGen
      || this.state.status !== "installing"
      || this.verifiedFilePath !== expectedPath
      || this.verifiedSha256 !== expectedSha
      || !expectedSha;

    this.state = { ...this.state, status: "installing", error: null, updated_at: Date.now() };

    let diskSha = "";
    try {
      diskSha = await computeFileSha256(targetPath);
    } catch (err) {
      if (isStaleInstall()) {
        return {
          ok: false,
          auto_install: false,
          status: "cancelled",
          message: "安装已取消。",
          error: "INSTALL_CANCELLED",
        };
      }
      const message = err instanceof Error ? err.message : String(err);
      this.verifiedFilePath = null;
      this.verifiedSha256 = null;
      this.state = {
        ...this.state,
        status: "error",
        file_path: null,
        sha256: null,
        verified: false,
        percent: 0,
        error: `读取安装包进行校验失败：${message}`,
        updated_at: Date.now(),
      };
      return {
        ok: false,
        status: "error",
        message: "读取已下载的安装包失败，请重新下载。",
        error: "INSTALLER_NOT_FOUND",
      };
    }

    if (isStaleInstall()) {
      return {
        ok: false,
        auto_install: false,
        status: "cancelled",
        message: "安装已取消。",
        error: "INSTALL_CANCELLED",
      };
    }
    if (diskSha !== expectedSha) {
      this.verifiedFilePath = null;
      this.verifiedSha256 = null;
      this.state = {
        ...this.state,
        status: "error",
        file_path: null,
        sha256: null,
        verified: false,
        percent: 0,
        error: "安装前复核 SHA-256 失败，安装包可能已被篡改，请重新下载。",
        updated_at: Date.now(),
      };
      return {
        ok: false,
        status: "error",
        message: "安装前复核 SHA-256 失败，已拒绝安装。",
        error: "INSTALLER_SHA256_MISMATCH",
      };
    }

    let openErr = "";
    try {
      const rawOpenRes = await this.openInstallerPath(targetPath);
      openErr = typeof rawOpenRes === "string" ? rawOpenRes.trim() : "";
    } catch (err) {
      openErr = err instanceof Error ? err.message : String(err);
    }

    // BL-021: If cancel() / cancelDownload() / abort() or a newer operation ran while
    // openInstallerPath was pending, BOTH delayed resolve AND delayed reject branches
    // must return immediately without reviving updater state from idle back to ready/error/installing.
    if (isStaleInstall()) {
      return {
        ok: false,
        auto_install: false,
        status: "cancelled",
        message: "安装已取消。",
        error: "INSTALL_CANCELLED",
      };
    }

    if (openErr) {
      this.revealInFolder?.(targetPath);
      this.state = {
        ...this.state,
        status: "ready",
        file_path: expectedPath,
        sha256: expectedSha,
        verified: true,
        percent: 100,
        error: openErr,
        updated_at: Date.now(),
      };
      return {
        ok: false,
        auto_install: false,
        status: "error",
        message: `无法自动启动安装程序，已在文件夹中定位安装包：${openErr}`,
        file_path: expectedPath,
        error: openErr,
      };
    }

    // Electron hands the verified installer off to the OS shell (manual install, auto_install: false).
    // Restore updater state to "ready" ONLY for the active generation with intact verified metadata.
    this.state = {
      ...this.state,
      status: "ready",
      file_path: expectedPath,
      sha256: expectedSha,
      verified: true,
      percent: 100,
      error: null,
      updated_at: Date.now(),
    };
    return {
      ok: true,
      auto_install: false,
      status: "ready",
      message: "已启动安装包，请按提示完成更新并重启 WorkspaceX。",
      file_path: expectedPath,
    };
  }
}
