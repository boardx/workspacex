import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ElectronDesktopUpdater,
  parseTrustedUpdateUrl,
  resolveElectronPlatformAsset,
  validateElectronPlatformAsset,
  WORKSPACEX_DESKTOP_FALLBACK_VERSION,
} from "../src/desktop-updater";
import {
  buildWorkspaceXDesktopBridge,
  CANCEL_LOCAL_MODEL_PULL,
  DELETE_LOCAL_MODEL,
  GET_LOCAL_MODEL_DISK_SPACE,
} from "../src/workspace-model-preload";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "wsx-electron-updater-"));
  tempDirs.push(dir);
  return dir;
}

async function waitForTerminal(updater: ElectronDesktopUpdater, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const st = updater.getState();
    if (st.status === "ready" || st.status === "error") return st;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for updater terminal state: ${JSON.stringify(updater.getState())}`);
}

describe("ElectronDesktopUpdater & Preload Lifecycle Bridge", () => {
  it("keeps fallback desktop version pinned to 0.3.28", async () => {
    expect(WORKSPACEX_DESKTOP_FALLBACK_VERSION).toBe("0.3.28");
    const validSha = "a".repeat(64);
    const updater = new ElectronDesktopUpdater({
      downloadDir: makeTempDir(),
      platform: "darwin",
      arch: "arm64",
      fetchImpl: vi.fn(async () =>
        new Response(
          JSON.stringify({
            version: "0.3.28",
            platforms: {
              "macos-arm64": {
                version: "0.3.28",
                filename: "WorkspaceX-0.3.28-arm64.dmg",
                url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.28-arm64.dmg",
                sha256: validSha,
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ) as unknown as typeof fetch,
    });

    const check = await updater.checkForUpdates();
    expect(check.currentVersion).toBe("0.3.28");
    expect(check.hasUpdate).toBe(false);
    expect(check.error).toBeUndefined();
  });

  it("enforces official update URL allowlist and rejects untrusted hosts", () => {
    expect(parseTrustedUpdateUrl("https://files.workspacex.cn/workspacex/WorkspaceX-0.3.28-arm64.dmg")).toBe(
      "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.28-arm64.dmg",
    );
    expect(parseTrustedUpdateUrl("http://files.workspacex.cn/workspacex/a.dmg")).toBeNull();
    expect(parseTrustedUpdateUrl("https://evil.example.com/payload.dmg")).toBeNull();
    expect(parseTrustedUpdateUrl("file:///etc/passwd")).toBeNull();
    expect(parseTrustedUpdateUrl("http://127.0.0.1:9999/test.dmg", false)).toBeNull();
    expect(parseTrustedUpdateUrl("http://127.0.0.1:9999/test.dmg", true)).toBe("http://127.0.0.1:9999/test.dmg");
  });

  it("streams download, verifies SHA-256, reuses verified file, and opens installer", async () => {
    const payload = Buffer.from("WorkspaceX-v0.3.28-installer-binary-payload".repeat(64));
    const expectedSha = createHash("sha256").update(payload).digest("hex");
    let hits = 0;

    const server = createServer((_req, res) => {
      hits += 1;
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const openInstallerPath = vi.fn(async () => "");
      const updater = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath,
      });

      const started = updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expected_sha256: expectedSha,
      });
      expect(started.status).toBe("downloading");

      const done = await waitForTerminal(updater);
      expect(done.status).toBe("ready");
      expect(done.percent).toBe(100);
      expect(done.sha256).toBe(expectedSha);
      expect(done.file_path && existsSync(done.file_path)).toBe(true);
      expect(hits).toBe(1);

      // Re-downloading same verified file reuses disk copy without hitting network.
      updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expected_sha256: expectedSha,
      });
      const reused = await waitForTerminal(updater);
      expect(reused.status).toBe("ready");
      expect(hits).toBe(1);

      const installed = await updater.installUpdate();
      expect(installed.ok).toBe(true);
      expect(installed.auto_install).toBe(false);
      expect(installed.status).toBe("ready");
      expect(updater.getState().status).toBe("ready");
      expect(updater.getState().verified).toBe(true);
      expect(openInstallerPath).toHaveBeenCalledWith(done.file_path);

      // Re-opening after user dismisses the OS installer dialog works without getting stuck in "installing".
      const reopened = await updater.installAndRelaunch();
      expect(reopened.ok).toBe(true);
      expect(reopened.auto_install).toBe(false);
      expect(openInstallerPath).toHaveBeenCalledTimes(2);

      // Cancel / abort resets cleanly from "ready" back to "idle".
      updater.cancelDownload();
      expect(updater.getState().status).toBe("idle");
      expect(updater.getState().verified).toBe(false);
      expect(updater.getState().file_path).toBeNull();
    } finally {
      server.close();
    }
  });

  it("fails closed and removes .part file when SHA-256 mismatches", async () => {
    const payload = Buffer.from("corrupted-installer-bytes");
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const dir = makeTempDir();
      const updater = new ElectronDesktopUpdater({
        downloadDir: dir,
        allowLoopbackForTest: true,
      });
      updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expected_sha256: "0".repeat(64),
      });
      const failed = await waitForTerminal(updater);
      expect(failed.status).toBe("error");
      expect(failed.verified).toBe(false);
      expect(failed.file_path).toBeNull();
      expect(failed.sha256).toBeNull();
      expect(failed.error).toContain("SHA-256");
      expect(existsSync(join(dir, "WorkspaceX-0.3.28-arm64.dmg"))).toBe(false);
      expect(existsSync(join(dir, "WorkspaceX-0.3.28-arm64.dmg.part"))).toBe(false);
    } finally {
      server.close();
    }
  });

  it("BL-016: rejects camelCase expectedSha256 mismatch on 23-byte payload and blocks install (installer counter = 0)", async () => {
    const payload = Buffer.from("synthetic-23-byte-probe");
    expect(payload.length).toBe(23);
    const openInstallerPath = vi.fn(async () => "");

    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const updater = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath,
      });
      updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: "f".repeat(64),
      });
      const failed = await waitForTerminal(updater);
      expect(failed.status).toBe("error");
      expect(failed.verified).toBe(false);
      expect(failed.file_path).toBeNull();
      expect(failed.sha256).toBeNull();
      expect(failed.error).toContain("SHA-256");

      const installAttempt = await updater.installUpdate();
      expect(installAttempt.ok).toBe(false);
      expect(installAttempt.error).toBe("INSTALLER_NOT_VERIFIED");
      expect(openInstallerPath).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("BL-016: fails closed on missing or malformed SHA-256 digest without downloading or installing", async () => {
    let hits = 0;
    const openInstallerPath = vi.fn(async () => "");
    const server = createServer((_req, res) => {
      hits += 1;
      res.writeHead(200);
      res.end("synthetic-23-byte-probe");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      for (const badDigest of [undefined, "", "not-a-valid-sha256", "abc123"]) {
        const updater = new ElectronDesktopUpdater({
          downloadDir: makeTempDir(),
          allowLoopbackForTest: true,
          openInstallerPath,
        });
        const st = updater.startDownload({
          url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
          version: "0.3.28",
          expected_sha256: badDigest,
        });
        expect(st.status).toBe("error");
        expect(st.verified).toBe(false);
        expect(st.file_path).toBeNull();
        expect(st.sha256).toBeNull();
        expect(st.error).toContain("SHA-256");

        const installRes = await updater.installUpdate();
        expect(installRes.ok).toBe(false);
        expect(installRes.error).toBe("INSTALLER_NOT_VERIFIED");
      }
      expect(hits).toBe(0);
      expect(openInstallerPath).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("BL-016: refuses install if file path differs or disk file was tampered after verification", async () => {
    const payload = Buffer.from("synthetic-23-byte-probe");
    const expectedSha = createHash("sha256").update(payload).digest("hex");
    const openInstallerPath = vi.fn(async () => "");
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const updater = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath,
      });
      updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: expectedSha,
      });
      const ready = await waitForTerminal(updater);
      expect(ready.status).toBe("ready");
      expect(ready.verified).toBe(true);

      const wrongPathRes = await updater.installUpdate("/etc/hosts");
      expect(wrongPathRes.ok).toBe(false);
      expect(wrongPathRes.error).toBe("INSTALLER_PATH_MISMATCH");

      writeFileSync(ready.file_path!, "tampered-bytes-on-disk!");
      const tamperedRes = await updater.installUpdate();
      expect(tamperedRes.ok).toBe(false);
      expect(tamperedRes.error).toBe("INSTALLER_SHA256_MISMATCH");
      expect(updater.getState().status).toBe("error");
      expect(updater.getState().verified).toBe(false);
      expect(openInstallerPath).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("P001-08: refuses to reuse a cached file whose SHA-256 does not match expectedSha256 and re-downloads fresh copy", async () => {
    const payload = Buffer.from("fresh-verified-payload-for-p001-08");
    const expectedSha = createHash("sha256").update(payload).digest("hex");
    let hits = 0;
    const server = createServer((_req, res) => {
      hits += 1;
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const dir = makeTempDir();
      writeFileSync(join(dir, "WorkspaceX-0.3.28-arm64.dmg"), "corrupted-stale-cached-bytes");

      const updater = new ElectronDesktopUpdater({
        downloadDir: dir,
        allowLoopbackForTest: true,
      });
      updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: expectedSha,
      });
      const ready = await waitForTerminal(updater);
      expect(hits).toBe(1);
      expect(ready.status).toBe("ready");
      expect(ready.verified).toBe(true);
      expect(ready.sha256).toBe(expectedSha);
    } finally {
      server.close();
    }
  });

  it("BL-020: rejects contradictory or mismatched architecture tokens in declaredArch, filename, and URL pathname across all 4 platforms (darwin/arm64, darwin/x64, win32/x64, win32/arm64)", async () => {
    const validSha = "d".repeat(64);
    let networkHits = 0;
    const server = createServer((_req, res) => {
      networkHits += 1;
      res.writeHead(200);
      res.end("should-never-be-downloaded");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      // 1. Positive baseline across all 4 host (platform, arch) combinations + macOS universal
      const validCases: Array<{
        platform: "darwin" | "win32";
        arch: "arm64" | "x64";
        key: string;
        filename: string;
        url: string;
        declaredArch?: string;
      }> = [
        {
          platform: "darwin",
          arch: "arm64",
          key: "macos-arm64",
          filename: "WorkspaceX-0.3.28-arm64.dmg",
          url: "https://files.workspacex.cn/workspacex/arm64/WorkspaceX-0.3.28-aarch64.dmg",
          declaredArch: "arm64",
        },
        {
          platform: "darwin",
          arch: "arm64",
          key: "macos",
          filename: "WorkspaceX-0.3.28-universal.dmg",
          url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.28-universal.dmg",
          declaredArch: "universal",
        },
        {
          platform: "darwin",
          arch: "x64",
          key: "darwin-x64",
          filename: "WorkspaceX-0.3.28-x86-64.dmg",
          url: "https://files.workspacex.cn/workspacex/x86_64/WorkspaceX-0.3.28-x64.dmg",
          declaredArch: "x86-64",
        },
        {
          platform: "darwin",
          arch: "x64",
          key: "macos",
          filename: "WorkspaceX-0.3.28-universal2.pkg",
          url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.28-universal2.pkg",
          declaredArch: "universal2",
        },
        {
          platform: "win32",
          arch: "x64",
          key: "win32-x64",
          filename: "WorkspaceX-Setup-0.3.28-win64.exe",
          url: "https://files.workspacex.cn/workspacex/amd64/WorkspaceX-Setup-0.3.28-x86-64.exe",
          declaredArch: "amd64",
        },
        {
          platform: "win32",
          arch: "arm64",
          key: "win32-arm64",
          filename: "WorkspaceX-Setup-0.3.28-arm64.msi",
          url: "https://files.workspacex.cn/workspacex/aarch64/WorkspaceX-Setup-0.3.28-arm64.msi",
          declaredArch: "aarch64",
        },
      ];

      for (const vc of validCases) {
        const res = resolveElectronPlatformAsset(
          {
            [vc.key]: {
              version: "0.3.28",
              filename: vc.filename,
              url: vc.url,
              sha256: validSha,
              arch: vc.declaredArch,
            },
          },
          vc.platform,
          vc.arch,
        );
        expect(res.error, `${vc.platform}/${vc.arch} (${vc.filename}) should succeed`).toBeUndefined();
        expect(res.asset?.url).toBe(vc.url);
      }

      // 2. Contradictory & cross-architecture rejection matrix across ALL 4 combinations:
      // darwin/arm64, darwin/x64, win32/x64, win32/arm64
      const rejectedCases: Array<{
        platform: "darwin" | "win32";
        arch: "arm64" | "x64";
        key: string;
        filename?: string;
        urlPath: string;
        declaredArch?: string;
        reason: string;
      }> = [
        // darwin/arm64 contradictions
        {
          platform: "darwin",
          arch: "arm64",
          key: "macos-arm64",
          filename: "WorkspaceX-0.3.28-arm64.dmg",
          urlPath: "/workspacex/WorkspaceX-0.3.28-x64.dmg",
          declaredArch: "arm64",
          reason: "darwin/arm64 filename arm64 vs URL x64",
        },
        {
          platform: "darwin",
          arch: "arm64",
          key: "darwin-arm64",
          filename: "WorkspaceX-0.3.28-aarch64.dmg",
          urlPath: "/workspacex/x86-64/WorkspaceX-0.3.28.dmg",
          reason: "darwin/arm64 filename aarch64 vs URL directory x86-64",
        },
        {
          platform: "darwin",
          arch: "arm64",
          key: "macos-arm64",
          filename: "WorkspaceX-0.3.28-arm64.dmg",
          urlPath: "/workspacex/WorkspaceX-0.3.28-arm64.dmg",
          declaredArch: "universal",
          reason: "darwin/arm64 declaredArch universal vs filename arm64",
        },
        {
          platform: "darwin",
          arch: "arm64",
          key: "macos-arm64",
          filename: "WorkspaceX-0.3.28-x86_64.dmg",
          urlPath: "/workspacex/WorkspaceX-0.3.28-x86_64.dmg",
          reason: "darwin/arm64 pure x86_64 asset under macos-arm64 key",
        },

        // darwin/x64 contradictions
        {
          platform: "darwin",
          arch: "x64",
          key: "macos-x64",
          filename: "WorkspaceX-0.3.28-x64.dmg",
          urlPath: "/workspacex/WorkspaceX-0.3.28-arm64.dmg",
          declaredArch: "x64",
          reason: "darwin/x64 filename x64 vs URL arm64",
        },
        {
          platform: "darwin",
          arch: "x64",
          key: "darwin-x64",
          filename: "WorkspaceX-0.3.28-x86-64.dmg",
          urlPath: "/workspacex/aarch64/WorkspaceX-0.3.28.dmg",
          reason: "darwin/x64 filename x86-64 vs URL directory aarch64",
        },
        {
          platform: "darwin",
          arch: "x64",
          key: "macos-x64",
          filename: "WorkspaceX-0.3.28-universal.dmg",
          urlPath: "/workspacex/WorkspaceX-0.3.28-x64.dmg",
          reason: "darwin/x64 filename universal vs URL x64",
        },
        {
          platform: "darwin",
          arch: "x64",
          key: "macos-x64",
          filename: "WorkspaceX-0.3.28-win64.dmg",
          urlPath: "/workspacex/WorkspaceX-0.3.28-win64.dmg",
          declaredArch: "win64",
          reason: "darwin/x64 Windows-only win64 token on macOS",
        },

        // win32/x64 contradictions
        {
          platform: "win32",
          arch: "x64",
          key: "windows-x64",
          filename: "WorkspaceX-Setup-0.3.28-x64.exe",
          urlPath: "/workspacex/WorkspaceX-Setup-0.3.28-arm64.exe",
          declaredArch: "x64",
          reason: "win32/x64 filename x64 vs URL arm64",
        },
        {
          platform: "win32",
          arch: "x64",
          key: "win32-x64",
          filename: "WorkspaceX-Setup-0.3.28-win64.exe",
          urlPath: "/workspacex/aarch64/WorkspaceX-Setup-0.3.28.exe",
          reason: "win32/x64 filename win64 vs URL directory aarch64",
        },
        {
          platform: "win32",
          arch: "x64",
          key: "win32-x64",
          filename: "WorkspaceX-Setup-0.3.28-universal.exe",
          urlPath: "/workspacex/WorkspaceX-Setup-0.3.28-universal.exe",
          declaredArch: "universal",
          reason: "win32/x64 universal token forbidden on Windows",
        },
        {
          platform: "win32",
          arch: "x64",
          key: "win32-x64",
          filename: "WorkspaceX-Setup-0.3.28-ia32.exe",
          urlPath: "/workspacex/WorkspaceX-Setup-0.3.28-ia32.exe",
          reason: "win32/x64 unsupported 32-bit ia32 token",
        },

        // win32/arm64 contradictions
        {
          platform: "win32",
          arch: "arm64",
          key: "windows-arm64",
          filename: "WorkspaceX-Setup-0.3.28-arm64.exe",
          urlPath: "/workspacex/WorkspaceX-Setup-0.3.28-x86-64.exe",
          declaredArch: "arm64",
          reason: "win32/arm64 filename arm64 vs URL x86-64",
        },
        {
          platform: "win32",
          arch: "arm64",
          key: "win32-arm64",
          filename: "WorkspaceX-Setup-0.3.28-win64.exe",
          urlPath: "/workspacex/WorkspaceX-Setup-0.3.28-aarch64.exe",
          reason: "win32/arm64 filename win64 vs URL aarch64",
        },
        {
          platform: "win32",
          arch: "arm64",
          key: "win32-arm64",
          filename: "WorkspaceX-Setup-0.3.28-arm64.exe",
          urlPath: "/workspacex/amd64/WorkspaceX-Setup-0.3.28.exe",
          reason: "win32/arm64 filename arm64 vs URL directory amd64",
        },
        {
          platform: "win32",
          arch: "arm64",
          key: "win32-arm64",
          filename: "WorkspaceX-Setup-0.3.28-universal.msi",
          urlPath: "/workspacex/WorkspaceX-Setup-0.3.28-universal.msi",
          reason: "win32/arm64 universal token forbidden on Windows",
        },
      ];

      for (const rc of rejectedCases) {
        const httpsUrl = `https://files.workspacex.cn${rc.urlPath}`;
        const loopbackUrl = `http://127.0.0.1:${port}${rc.urlPath}`;

        const directErr = validateElectronPlatformAsset(
          {
            version: "0.3.28",
            filename: rc.filename,
            url: httpsUrl,
            sha256: validSha,
            arch: rc.declaredArch,
          },
          rc.platform,
          rc.arch,
          true,
        );
        expect(directErr, `validateElectronPlatformAsset must reject: ${rc.reason}`).toBeTruthy();

        const resolved = resolveElectronPlatformAsset(
          {
            [rc.key]: {
              version: "0.3.28",
              filename: rc.filename,
              url: httpsUrl,
              sha256: validSha,
              arch: rc.declaredArch,
            },
          },
          rc.platform,
          rc.arch,
        );
        expect(resolved.asset, `resolveElectronPlatformAsset must reject: ${rc.reason}`).toBeUndefined();
        expect(resolved.error).toBeTruthy();

        // ElectronDesktopUpdater.downloadUpdate also rejects synchronously with 0 network hits
        const updater = new ElectronDesktopUpdater({
          downloadDir: makeTempDir(),
          platform: rc.platform,
          arch: rc.arch,
          allowLoopbackForTest: true,
        });
        const dlState = updater.downloadUpdate({
          url: loopbackUrl,
          version: "0.3.28",
          filename: rc.filename,
          declaredArch: rc.declaredArch,
          expectedSha256: validSha,
        });
        expect(dlState.status, `downloadUpdate must reject: ${rc.reason}`).toBe("error");
        expect(dlState.verified).toBe(false);
        expect(dlState.file_path).toBeNull();
        expect(dlState.error).toBeTruthy();
      }

      expect(networkHits).toBe(0);
    } finally {
      server.close();
    }
  });

  it("BL-021: operationGeneration guards delayed openInstallerPath resolve ('', error string) AND Promise reject, plus delayed download/check callbacks after cancel() / cancelDownload()", async () => {
    const payload = Buffer.from("synthetic-23-byte-probe");
    const expectedSha = createHash("sha256").update(payload).digest("hex");
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      // Case A: late openInstallerPath resolve("") after cancelDownload()
      let resolveOpenA!: (v: string) => void;
      const revealA = vi.fn();
      const updaterA = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath: () =>
          new Promise<string>((resolve) => {
            resolveOpenA = resolve;
          }),
        revealInFolder: revealA,
      });
      updaterA.downloadUpdate({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: expectedSha,
      });
      await waitForTerminal(updaterA);

      const installPromiseA = updaterA.installAndRelaunch();
      for (let i = 0; i < 40 && !resolveOpenA; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(updaterA.getState().status).toBe("installing");
      const genDuringInstallA = updaterA.getOperationGeneration();

      updaterA.cancelDownload();
      expect(updaterA.getOperationGeneration()).toBeGreaterThan(genDuringInstallA);
      expect(updaterA.getState().status).toBe("idle");
      expect(updaterA.getState().verified).toBe(false);
      expect(updaterA.getState().sha256).toBeNull();

      resolveOpenA("");
      const resA = await installPromiseA;
      expect(resA.ok).toBe(false);
      expect(resA.error).toBe("INSTALL_CANCELLED");
      expect(updaterA.getState().status).toBe("idle");
      expect(updaterA.getState().verified).toBe(false);
      expect(updaterA.getState().sha256).toBeNull();
      expect(updaterA.getState().file_path).toBeNull();
      expect(revealA).not.toHaveBeenCalled();

      // Case B: late openInstallerPath resolve("EACCES: permission denied") after cancel()
      let resolveOpenB!: (v: string) => void;
      const revealB = vi.fn();
      const updaterB = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath: () =>
          new Promise<string>((resolve) => {
            resolveOpenB = resolve;
          }),
        revealInFolder: revealB,
      });
      updaterB.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: expectedSha,
      });
      await waitForTerminal(updaterB);

      const installPromiseB = updaterB.installUpdate();
      for (let i = 0; i < 40 && !resolveOpenB; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(updaterB.getState().status).toBe("installing");

      updaterB.cancel();
      resolveOpenB("EACCES: permission denied");
      const resB = await installPromiseB;
      expect(resB.ok).toBe(false);
      expect(resB.error).toBe("INSTALL_CANCELLED");
      expect(updaterB.getState().status).toBe("idle");
      expect(updaterB.getState().verified).toBe(false);
      expect(updaterB.getState().sha256).toBeNull();
      expect(revealB).not.toHaveBeenCalled();

      // Case C: late openInstallerPath Promise REJECT after cancelDownload()
      let rejectOpenC!: (reason?: unknown) => void;
      const revealC = vi.fn();
      const updaterC = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath: () =>
          new Promise<string>((_resolve, reject) => {
            rejectOpenC = reject;
          }),
        revealInFolder: revealC,
      });
      updaterC.downloadUpdate({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: expectedSha,
      });
      await waitForTerminal(updaterC);

      const installPromiseC = updaterC.installAndRelaunch();
      for (let i = 0; i < 40 && !rejectOpenC; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(updaterC.getState().status).toBe("installing");

      updaterC.cancelDownload();
      expect(updaterC.getState().status).toBe("idle");

      rejectOpenC(new Error("spawn EPERM: installer launch rejected"));
      const resC = await installPromiseC;
      expect(resC.ok).toBe(false);
      expect(resC.error).toBe("INSTALL_CANCELLED");
      expect(updaterC.getState().status).toBe("idle");
      expect(updaterC.getState().verified).toBe(false);
      expect(updaterC.getState().sha256).toBeNull();
      expect(updaterC.getState().error).toBeNull();
      expect(revealC).not.toHaveBeenCalled();

      const retryC = await updaterC.installUpdate();
      expect(retryC.ok).toBe(false);
      expect(retryC.error).toBe("INSTALLER_NOT_VERIFIED");

      // Case D: delayed checkForUpdates() & delayed downloadUpdate() callbacks after cancel()
      let resolveCheckFetch!: (res: Response) => void;
      const updaterD = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        platform: "darwin",
        arch: "arm64",
        allowLoopbackForTest: true,
        fetchImpl: vi.fn(
          () =>
            new Promise<Response>((resolve) => {
              resolveCheckFetch = resolve;
            }),
        ) as unknown as typeof fetch,
      });
      const checkPromise = updaterD.checkForUpdates();
      updaterD.cancel();
      resolveCheckFetch(
        new Response(
          JSON.stringify({
            version: "0.3.99",
            platforms: {
              "macos-arm64": {
                version: "0.3.99",
                filename: "WorkspaceX-0.3.99-arm64.dmg",
                url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.99-arm64.dmg",
                sha256: expectedSha,
              },
            },
          }),
          { status: 200 },
        ),
      );
      const cancelledCheck = await checkPromise;
      expect(cancelledCheck.cancelled).toBe(true);
      expect(cancelledCheck.hasUpdate).toBe(false);
      expect(updaterD.getState().status).toBe("idle");

      // Case E: delayed download stream finishing after cancelDownload() must NOT revive state to verifying/ready/error
      let pushStreamChunk!: (chunk: Uint8Array | null) => void;
      const updaterE = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        fetchImpl: vi.fn(async () => {
          const stream = new ReadableStream<Uint8Array>({
            start(ctrl) {
              pushStreamChunk = (chunk) => {
                if (chunk) ctrl.enqueue(chunk);
                else ctrl.close();
              };
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { "content-length": String(payload.length) },
          });
        }) as unknown as typeof fetch,
      });
      updaterE.downloadUpdate({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: expectedSha,
      });
      for (let i = 0; i < 40 && !pushStreamChunk; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      updaterE.cancelDownload();
      expect(updaterE.getState().status).toBe("idle");
      pushStreamChunk(new Uint8Array(payload));
      pushStreamChunk(null);
      await new Promise((r) => setTimeout(r, 40));
      expect(updaterE.getState().status).toBe("idle");
      expect(updaterE.getState().verified).toBe(false);
      expect(updaterE.getState().sha256).toBeNull();

      // Case F: stale openInstallerPath rejection after cancelDownload() + brand-new downloadUpdate()
      // must NOT overwrite or cancel the newer generation's ready state
      let rejectOpenF!: (err: unknown) => void;
      const updaterF = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath: () =>
          new Promise<string>((_resolve, reject) => {
            rejectOpenF = reject;
          }),
      });
      updaterF.downloadUpdate({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: expectedSha,
      });
      await waitForTerminal(updaterF);
      const staleInstallF = updaterF.installAndRelaunch();
      for (let i = 0; i < 40 && !rejectOpenF; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      updaterF.cancelDownload();
      // Start a brand-new download generation before stale openInstallerPath settles
      const payloadV24 = Buffer.from("synthetic-v0.3.28-payload");
      const shaV24 = createHash("sha256").update(payloadV24).digest("hex");
      const dirF = (updaterF as unknown as { downloadDir: string }).downloadDir;
      writeFileSync(join(dirF, "WorkspaceX-0.3.28-arm64.dmg"), payloadV24);
      updaterF.downloadUpdate({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.28-arm64.dmg`,
        version: "0.3.28",
        expectedSha256: shaV24,
      });
      const readyV24 = await waitForTerminal(updaterF);
      expect(readyV24.status).toBe("ready");
      expect(readyV24.version).toBe("0.3.28");

      rejectOpenF(new Error("late failure from previous generation"));
      const staleResF = await staleInstallF;
      expect(staleResF.ok).toBe(false);
      expect(staleResF.error).toBe("INSTALL_CANCELLED");
      expect(updaterF.getState().status).toBe("ready");
      expect(updaterF.getState().version).toBe("0.3.28");
      expect(updaterF.getState().sha256).toBe(shaV24);
      expect(updaterF.getState().verified).toBe(true);
    } finally {
      server.close();
    }
  });

  it("exposes cancel, delete, and disk-space model lifecycle IPC methods on workspace-model-preload bridge", async () => {
    const invoke = vi.fn(async (channel: string, ...args: unknown[]) => ({
      channel,
      args,
    }));
    const bridge = buildWorkspaceXDesktopBridge(invoke);

    expect(CANCEL_LOCAL_MODEL_PULL).toBe("workspaceX:cancel-local-model-pull");
    expect(DELETE_LOCAL_MODEL).toBe("workspaceX:delete-local-model");
    expect(GET_LOCAL_MODEL_DISK_SPACE).toBe("workspaceX:get-local-model-disk-space");

    await bridge.cancelLocalModelPull("qwen3.5:4b");
    expect(invoke).toHaveBeenLastCalledWith(CANCEL_LOCAL_MODEL_PULL, "qwen3.5:4b");

    await bridge.cancelModelPull("qwen3.5:2b");
    expect(invoke).toHaveBeenLastCalledWith(CANCEL_LOCAL_MODEL_PULL, "qwen3.5:2b");

    await bridge.deleteLocalModel("hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M");
    expect(invoke).toHaveBeenLastCalledWith(
      DELETE_LOCAL_MODEL,
      "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M",
    );

    await bridge.deleteModel("qwen2.5:1.5b");
    expect(invoke).toHaveBeenLastCalledWith(DELETE_LOCAL_MODEL, "qwen2.5:1.5b");

    await bridge.getLocalModelDiskSpace({ requiredDiskBytes: 4_500_000_000 });
    expect(invoke).toHaveBeenLastCalledWith(GET_LOCAL_MODEL_DISK_SPACE, {
      requiredDiskBytes: 4_500_000_000,
    });

    await bridge.checkModelDiskSpace({ required_disk_bytes: 2_000_000_000 });
    expect(invoke).toHaveBeenLastCalledWith(GET_LOCAL_MODEL_DISK_SPACE, {
      required_disk_bytes: 2_000_000_000,
    });
  });
});
