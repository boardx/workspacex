import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";

export type DesktopUpdatePhase = "idle" | "downloading" | "verifying" | "ready" | "installing" | "error";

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
  error: string | null;
  updated_at: number;
}

export interface StartDesktopDownloadInput {
  url: string;
  version?: string | null;
  filename?: string | null;
  expected_sha256?: string | null;
}

export interface InstallDesktopUpdateResult {
  ok: boolean;
  status: string;
  message: string;
  file_path?: string | null;
  error?: string | null;
}

const TRUSTED_UPDATE_HOSTS = new Set(["files.workspacex.cn", "workspacex.cn", "workspacex.us"]);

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

export function safeUpdateFilename(url: string, explicit?: string | null): string {
  const candidate = (explicit ?? "").trim() || basename(new URL(url).pathname) || "WorkspaceX-Update.bin";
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
    error: null,
    updated_at: Date.now(),
  };
}

export interface DesktopUpdaterOptions {
  downloadDir?: string;
  allowLoopbackForTest?: boolean;
  openInstallerPath?: (filePath: string) => Promise<string>;
  revealInFolder?: (filePath: string) => void;
}

export class ElectronDesktopUpdater {
  private state: DesktopUpdateDownloadState = initialState();
  private activeAbort: AbortController | null = null;
  private readonly downloadDir: string;
  private readonly allowLoopbackForTest: boolean;
  private readonly openInstallerPath: (filePath: string) => Promise<string>;
  private readonly revealInFolder?: (filePath: string) => void;

  constructor(options: DesktopUpdaterOptions = {}) {
    this.downloadDir = options.downloadDir ?? join(tmpdir(), "workspacex-updates");
    this.allowLoopbackForTest = options.allowLoopbackForTest ?? false;
    this.openInstallerPath = options.openInstallerPath ?? (async () => "");
    this.revealInFolder = options.revealInFolder;
  }

  getState(): DesktopUpdateDownloadState {
    return { ...this.state };
  }

  abort(): void {
    this.activeAbort?.abort();
    this.activeAbort = null;
    if (this.state.status === "downloading" || this.state.status === "verifying") {
      this.state = {
        ...this.state,
        status: "idle",
        error: "下载已取消",
        updated_at: Date.now(),
      };
    }
  }

  startDownload(input: StartDesktopDownloadInput): DesktopUpdateDownloadState {
    if (this.state.status === "downloading" || this.state.status === "verifying") {
      return this.getState();
    }

    const trustedUrl = parseTrustedUpdateUrl(input.url, this.allowLoopbackForTest);
    if (!trustedUrl) {
      this.state = {
        ...initialState(),
        status: "error",
        version: input.version ?? null,
        error: "仅允许从受信任的官方源（files.workspacex.cn）下载更新包。",
        updated_at: Date.now(),
      };
      return this.getState();
    }

    const filename = safeUpdateFilename(trustedUrl, input.filename);
    const expectedSha = (input.expected_sha256 ?? "").trim().toLowerCase() || null;
    mkdirSync(this.downloadDir, { recursive: true });
    const finalPath = join(this.downloadDir, filename);
    const partPath = `${finalPath}.part`;

    const controller = new AbortController();
    this.activeAbort = controller;

    this.state = {
      status: "downloading",
      version: input.version ?? null,
      url: trustedUrl,
      filename,
      file_path: finalPath,
      downloaded_bytes: 0,
      total_bytes: 0,
      percent: 0,
      sha256: expectedSha,
      error: null,
      updated_at: Date.now(),
    };

    void this.runDownload(trustedUrl, finalPath, partPath, expectedSha, controller);
    return this.getState();
  }

  private async runDownload(
    url: string,
    finalPath: string,
    partPath: string,
    expectedSha: string | null,
    controller: AbortController,
  ): Promise<void> {
    try {
      // Reuse already-downloaded file if SHA-256 matches expected digest.
      if (expectedSha && existsSync(finalPath)) {
        const existingSha = await computeFileSha256(finalPath);
        if (existingSha === expectedSha) {
          const size = statSync(finalPath).size;
          this.state = {
            ...this.state,
            status: "ready",
            downloaded_bytes: size,
            total_bytes: size,
            percent: 100,
            sha256: existingSha,
            error: null,
            updated_at: Date.now(),
          };
          return;
        }
      }

      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok || !res.body) {
        throw new Error(`下载失败：HTTP ${res.status}`);
      }

      const contentLength = Number.parseInt(res.headers.get("content-length") ?? "0", 10);
      const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0;
      this.state = { ...this.state, total_bytes: totalBytes, updated_at: Date.now() };

      const hasher = createHash("sha256");
      const out = createWriteStream(partPath);
      const reader = res.body.getReader();
      let downloaded = 0;
      let lastReport = Date.now();

      try {
        while (true) {
          const { done, value } = await reader.read();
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
          }
          const now = Date.now();
          if (now - lastReport >= 200) {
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

      this.state = {
        ...this.state,
        status: "verifying",
        downloaded_bytes: downloaded,
        total_bytes: totalBytes || downloaded,
        percent: 99,
        updated_at: Date.now(),
      };

      const actualSha = hasher.digest("hex");
      if (expectedSha && actualSha !== expectedSha) {
        rmSync(partPath, { force: true });
        throw new Error(`安装包 SHA-256 校验失败（期望 ${expectedSha.slice(0, 12)}…，实际 ${actualSha.slice(0, 12)}…）`);
      }

      renameSync(partPath, finalPath);
      this.state = {
        ...this.state,
        status: "ready",
        downloaded_bytes: downloaded,
        total_bytes: totalBytes || downloaded,
        percent: 100,
        sha256: actualSha,
        error: null,
        updated_at: Date.now(),
      };
    } catch (err) {
      if (controller.signal.aborted) return;
      rmSync(partPath, { force: true });
      this.state = {
        ...this.state,
        status: "error",
        error: err instanceof Error ? err.message : String(err),
        updated_at: Date.now(),
      };
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }

  async installUpdate(filePath?: string | null): Promise<InstallDesktopUpdateResult> {
    const targetPath = (filePath ?? "").trim() || this.state.file_path;
    if (!targetPath || !existsSync(targetPath)) {
      return {
        ok: false,
        status: "error",
        message: "尚未找到已下载的安装包，请先重新下载。",
        error: "INSTALLER_NOT_FOUND",
      };
    }
    this.state = { ...this.state, status: "installing", error: null, updated_at: Date.now() };
    const openErr = await this.openInstallerPath(targetPath);
    if (openErr) {
      this.revealInFolder?.(targetPath);
      this.state = { ...this.state, status: "ready", error: openErr, updated_at: Date.now() };
      return {
        ok: false,
        status: "error",
        message: `无法自动启动安装程序，已在文件夹中定位安装包：${openErr}`,
        file_path: targetPath,
        error: openErr,
      };
    }
    return {
      ok: true,
      status: "installing",
      message: "已启动安装包，请按提示完成更新并重启 WorkspaceX。",
      file_path: targetPath,
    };
  }
}
