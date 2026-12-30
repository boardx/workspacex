/**
 * Hardware / toolchain self-check. The installer promises "if your machine meets the
 * requirements it just works", so the requirements must be checked by code, not by a
 * paragraph in a README. Numbers come from PROP-LOCAL-WORKSPACE-001 §2.
 */
import { execFileSync } from "node:child_process";
import { existsSync, statfsSync } from "node:fs";
import { arch, platform, totalmem } from "node:os";
import { join } from "node:path";
import { capabilityNotices, localCapabilities, type CapabilityStatus } from "./capabilities";

export interface DoctorReport {
  /**
   * Whether this machine can run the app.
   *
   * ⚠ Determined strictly by **hardware** (RAM / disk). Previously this was
   *   `findings.every(f => f.startsWith("...") || ...)` — coupling control flow to copy text so
   *   rewording a notice changed whether startup was blocked. Missing installable components
   *   (model / runtime / ASR model) do not prevent launch; they only limit capabilities, which
   *   `capabilities` reports honestly.
   */
  readonly ok: boolean;
  readonly platform: string;
  readonly arch: string;
  readonly memoryGb: number;
  readonly freeDiskGb: number;
  readonly ollama: { found: boolean; path: string | null; version: string | null };
  readonly python: { venv: boolean; bundled: boolean };
  readonly asrModel: boolean;
  /** Actual state of each capability for this check (`capabilities.ts` is the single source of truth). */
  readonly capabilities: readonly CapabilityStatus[];
  /** User-facing lines, one per unavailable capability. */
  readonly findings: readonly string[];
}

export const MIN_MEMORY_GB = 8;
export const MIN_FREE_DISK_GB = 12;
export const MIN_WARM_FREE_DISK_GB = 1;

/**
 * Cold install requires 12 GiB for initial DB + model import working room; once `pgdata` exists on
 * disk, warm launches only need 1 GiB so users can still open WorkspaceX offline and read existing text.
 */
export function requiredFreeDiskGb(dataDir: string): number {
  return existsSync(join(dataDir, "pgdata")) ? MIN_WARM_FREE_DISK_GB : MIN_FREE_DISK_GB;
}

export function findOllama(bundleBinDir?: string): string | null {
  const candidates = [
    bundleBinDir ? join(bundleBinDir, platform() === "win32" ? "ollama.exe" : "ollama") : null,
    "/usr/local/bin/ollama",
    "/opt/homebrew/bin/ollama",
    "/Applications/Ollama.app/Contents/Resources/ollama",
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Programs", "Ollama", "ollama.exe") : null,
  ].filter((p): p is string => p !== null);
  for (const p of candidates) if (existsSync(p)) return p;
  try {
    const which = platform() === "win32" ? "where" : "which";
    const out = execFileSync(which, ["ollama"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const first = out.split(/\r?\n/)[0];
    if (first && existsSync(first)) return first;
  } catch {
    /* not on PATH */
  }
  return null;
}

export function runDoctor(opts: {
  dataDir: string;
  repoRoot: string;
  bundleBinDir?: string;
  bundlePythonDir?: string;
  freeDiskGbOverride?: number;
}): DoctorReport {
  const blocking: string[] = [];
  const memoryGb = Math.round((totalmem() / 1024 ** 3) * 10) / 10;
  if (memoryGb < MIN_MEMORY_GB) blocking.push(`内存 ${memoryGb} GB 低于最低要求 ${MIN_MEMORY_GB} GB`);
  const minDiskGb = requiredFreeDiskGb(opts.dataDir);
  let freeDiskGb = 0;
  try {
    if (typeof opts.freeDiskGbOverride === "number" && Number.isFinite(opts.freeDiskGbOverride)) {
      freeDiskGb = Math.round(opts.freeDiskGbOverride * 10) / 10;
    } else {
      const probe = existsSync(opts.dataDir) ? opts.dataDir : opts.repoRoot;
      const fs = statfsSync(probe);
      freeDiskGb = Math.round(((fs.bavail * fs.bsize) / 1024 ** 3) * 10) / 10;
    }
    if (freeDiskGb < minDiskGb) blocking.push(`磁盘空闲 ${freeDiskGb} GB 低于最低要求 ${minDiskGb} GB`);
  } catch {
    blocking.push("无法读取磁盘空闲空间");
  }
  const ollamaPath = findOllama(opts.bundleBinDir);
  let version: string | null = null;
  if (ollamaPath !== null) {
    try {
      version = execFileSync(ollamaPath, ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      version = null;
    }
  }
  const venv = existsSync(join(opts.repoRoot, "apps", "deep-agent-service", ".venv"));
  const bundled = opts.bundlePythonDir
    ? existsSync(join(opts.bundlePythonDir, "cpython", platform() === "win32" ? "python.exe" : join("bin", "python3")))
    : false;
  const capabilities = localCapabilities(
    { repoRoot: opts.repoRoot, dataDir: opts.dataDir },
    // `doctor` does not start the stack, so the strongest evidence it has is whether the binary
    // exists; true "can reply" evidence comes from `up()`'s preflight (see `chatModel` in capabilities.ts).
    { chatModel: ollamaPath !== null, toolsAndSkills: venv || bundled },
  );
  const byId = (id: string): boolean => capabilities.find((c) => c.id === id)?.available ?? false;
  return {
    ok: blocking.length === 0,
    platform: platform(),
    arch: arch(),
    memoryGb,
    freeDiskGb,
    ollama: { found: ollamaPath !== null, path: ollamaPath, version },
    python: { venv, bundled },
    asrModel: byId("live-transcription"),
    capabilities,
    findings: [...blocking, ...capabilityNotices(capabilities)],
  };
}
