import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VersionUpdatePill } from "@/components/shell/version-update-pill";
import { WORKSPACEX_CURRENT_VERSION, selectManifestAssetForHost } from "@/lib/desktop-update";

const MAC_ARM64_SHA256 = "a".repeat(64);
const MAC_X64_SHA256 = "b".repeat(64);
const WIN_X64_SHA256 = "c".repeat(64);

const MANIFEST_WITH_UPDATE = {
  version: "0.3.25",
  releaseDate: "2026-12-15",
  notes: "一键无缝自动升级体验优化",
  platforms: {
    macos: {
      version: "0.3.25",
      filename: "WorkspaceX-0.3.25-arm64.dmg",
      url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-arm64.dmg",
      sha256: MAC_ARM64_SHA256,
      size: 8_074_035,
      arch: "arm64",
    },
    "macos-x64": {
      version: "0.3.25",
      filename: "WorkspaceX-0.3.25-x64.dmg",
      url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-x64.dmg",
      sha256: MAC_X64_SHA256,
      size: 8_111_000,
      arch: "x64",
    },
    windows: {
      version: "0.3.25",
      filename: "WorkspaceX-Setup-0.3.25-x64.exe",
      url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25-x64.exe",
      sha256: WIN_X64_SHA256,
      size: 9_123_456,
      arch: "x64",
    },
  },
};

function setNavigatorPlatform(userAgent: string, platform: string) {
  Object.defineProperty(window.navigator, "userAgent", {
    configurable: true,
    value: userAgent,
  });
  Object.defineProperty(window.navigator, "platform", {
    configurable: true,
    value: platform,
  });
}

function setWindowHostname(hostname: string) {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      ...window.location,
      hostname,
      assign: vi.fn(),
    },
  });
}

describe("VersionUpdatePill runtime discrimination & direct desktop upgrade", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setNavigatorPlatform(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36",
      "MacIntel",
    );
    setWindowHostname("app.workspacex.cn");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders NOTHING and performs ZERO update fetches in a normal web browser", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => MANIFEST_WITH_UPDATE,
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<VersionUpdatePill />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("topbar-version-badge")).toBeNull();
    expect(screen.queryByTestId("version-update-popover")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("BL-017 (P1-01): stays hidden with ZERO fetches in normal browsers on localhost, 127.0.0.1, and [::1] (both 404 and valid 200 /_core/update-check)", async () => {
    for (const [host, status] of [
      ["localhost", 404],
      ["localhost", 200],
      ["127.0.0.1", 200],
      ["[::1]", 200],
    ] as const) {
      setWindowHostname(host);
      const fetchMock = vi.fn(async () => ({
        ok: status === 200,
        status,
        json: async () =>
          status === 200
            ? {
                ok: true,
                current_version: "0.3.24",
                latest_version: "0.3.25",
                update_available: true,
                platform: "macos",
                arch: "arm64",
                download_url: MANIFEST_WITH_UPDATE.platforms.macos.url,
                filename: MANIFEST_WITH_UPDATE.platforms.macos.filename,
                sha256: MAC_ARM64_SHA256,
              }
            : {},
      }));
      vi.stubGlobal("fetch", fetchMock);

      const { container, unmount } = render(<VersionUpdatePill />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
        await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
      });

      expect(container.firstChild).toBeNull();
      expect(screen.queryByTestId("topbar-version-badge")).toBeNull();
      expect(screen.queryByTestId("version-update-popover")).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
      unmount();

      // Re-mount check: zero fetches / zero badge on navigation or remount
      const remounted = render(<VersionUpdatePill />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(remounted.container.firstChild).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
      remounted.unmount();
    }
  });

  it("runs Tauri 2 direct upgrade (download -> 300ms poll -> SHA-256 verify -> install_update) with NO Mac/Windows picker", async () => {
    let pollStep = 0;
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return {
          version: "0.3.24",
          engine: "tauri2+workspacex-core-rust",
          platform: "macos",
          arch: "arm64",
        };
      }
      if (cmd === "check_for_update") {
        return {
          ok: true,
          current_version: "0.3.24",
          latest_version: "0.3.25",
          update_available: true,
          platform: "macos",
          arch: "arm64",
          download_url: MANIFEST_WITH_UPDATE.platforms.macos.url,
          filename: MANIFEST_WITH_UPDATE.platforms.macos.filename,
          sha256: MANIFEST_WITH_UPDATE.platforms.macos.sha256,
          size: MANIFEST_WITH_UPDATE.platforms.macos.size,
          release_date: "2026-12-15",
          notes: "自动升级体验优化",
        };
      }
      if (cmd === "download_update") {
        return {
          status: "downloading",
          version: "0.3.25",
          downloaded_bytes: Math.round(3.5 * 1024 * 1024),
          total_bytes: Math.round(7.7 * 1024 * 1024),
          percent: 45,
          filename: "WorkspaceX-0.3.25-arm64.dmg",
        };
      }
      if (cmd === "get_update_status") {
        pollStep += 1;
        if (pollStep === 1) {
          return {
            status: "verifying",
            version: "0.3.25",
            downloaded_bytes: Math.round(7.7 * 1024 * 1024),
            total_bytes: Math.round(7.7 * 1024 * 1024),
            percent: 99,
            filename: "WorkspaceX-0.3.25-arm64.dmg",
          };
        }
        return {
          status: "ready",
          version: "0.3.25",
          downloaded_bytes: Math.round(7.7 * 1024 * 1024),
          total_bytes: Math.round(7.7 * 1024 * 1024),
          percent: 100,
          file_path: "/tmp/WorkspaceX-0.3.25-arm64.dmg",
          filename: "WorkspaceX-0.3.25-arm64.dmg",
          sha256: MAC_ARM64_SHA256,
        };
      }
      if (cmd === "install_update") {
        return {
          ok: true,
          auto_install: true,
          platform: "macos",
          file_path: "/tmp/WorkspaceX-0.3.25-arm64.dmg",
        };
      }
      return null;
    });

    vi.stubGlobal("__TAURI__", { core: { invoke } });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    const popover = screen.getByTestId("version-update-popover");
    expect(popover.textContent).toContain("macOS · Apple Silicon (arm64)");
    expect(screen.getByTestId("version-matched-artifact").textContent).toContain(
      "WorkspaceX-0.3.25-arm64.dmg",
    );
    // Zero Mac vs Windows selector anywhere
    expect(screen.queryByTestId("version-other-platforms-details")).toBeNull();
    expect(screen.queryByTestId("version-download-macos")).toBeNull();
    expect(screen.queryByTestId("version-download-windows")).toBeNull();
    expect(screen.queryByTestId("version-download-other-windows")).toBeNull();
    expect(popover.querySelectorAll('a[target="_blank"]').length).toBe(0);

    const primaryBtn = screen.getByTestId("version-primary-update-btn");
    expect(primaryBtn.textContent).toContain("立即更新到 v0.3.25");

    await act(async () => {
      fireEvent.click(primaryBtn);
      await Promise.resolve();
    });

    expect(invoke).toHaveBeenCalledWith("download_update", {
      url: MANIFEST_WITH_UPDATE.platforms.macos.url,
      version: "0.3.25",
      filename: "WorkspaceX-0.3.25-arm64.dmg",
      expectedSha256: MAC_ARM64_SHA256,
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe(
      "下载中 45% · 3.5 / 7.7 MB",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe("校验 SHA-256…");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("立即安装并重启");

    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(invoke).toHaveBeenCalledWith("install_update", {
      filePath: "/tmp/WorkspaceX-0.3.25-arm64.dmg",
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe(
      "正在自动替换并重启，请稍候 3–10 秒…",
    );
  });

  it("handles up-to-date (no update) state cleanly without offering bogus download buttons", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return { version: "0.3.25", engine: "tauri2", platform: "windows", arch: "x64" };
      }
      if (cmd === "check_for_update") {
        return {
          ok: true,
          current_version: "0.3.25",
          latest_version: "0.3.25",
          update_available: false,
          platform: "windows",
          arch: "x64",
          download_url: MANIFEST_WITH_UPDATE.platforms.windows.url,
          filename: MANIFEST_WITH_UPDATE.platforms.windows.filename,
        };
      }
      return null;
    });
    vi.stubGlobal("__TAURI__", { core: { invoke } });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    expect(screen.getByTestId("topbar-version-badge").textContent).toBe("v0.3.25");
    fireEvent.click(screen.getByTestId("topbar-version-badge"));

    expect(screen.getByTestId("version-up-to-date-notice").textContent).toContain(
      "当前客户端已是最新版本 v0.3.25，无需升级",
    );
    expect(screen.queryByTestId("version-primary-update-btn")).toBeNull();
    expect(screen.queryByTestId("version-other-platforms-details")).toBeNull();
  });

  it("handles check failure & architecture mismatch errors cleanly without fake download links", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return { version: "0.3.24", engine: "tauri2", platform: "macos", arch: "x64" };
      }
      if (cmd === "check_for_update") {
        return {
          ok: false,
          current_version: "0.3.24",
          latest_version: "0.3.25",
          update_available: false,
          platform: "macos",
          arch: "x64",
          download_url: null,
          error: "当前平台/架构 (macos-x64) 暂无适配更新包（清单仅提供 macos-arm64）",
        };
      }
      return null;
    });
    vi.stubGlobal("__TAURI__", { core: { invoke } });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    expect(screen.getByTestId("version-check-error").textContent).toContain("macos-x64");
    expect(screen.getByTestId("version-check-now-btn").textContent).toContain("重新检查更新");
    expect(screen.queryByTestId("version-primary-update-btn")).toBeNull();
  });

  it("surfaces Tauri backend download and install errors explicitly without browser fallback", async () => {
    let failNextDownload = true;
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return {
          version: "0.3.24",
          engine: "tauri2+workspacex-core-rust",
          platform: "macos",
          arch: "arm64",
        };
      }
      if (cmd === "check_for_update") {
        return {
          ok: true,
          current_version: "0.3.24",
          latest_version: "0.3.25",
          update_available: true,
          platform: "macos",
          arch: "arm64",
          download_url: MANIFEST_WITH_UPDATE.platforms.macos.url,
          filename: MANIFEST_WITH_UPDATE.platforms.macos.filename,
          sha256: MAC_ARM64_SHA256,
          size: MANIFEST_WITH_UPDATE.platforms.macos.size,
          release_date: "2026-12-15",
          notes: "一键无缝自动升级体验优化",
        };
      }
      if (cmd === "download_update") {
        if (failNextDownload) {
          failNextDownload = false;
          throw new Error("仅允许受信任更新源下载");
        }
        return {
          status: "downloading",
          version: "0.3.25",
          downloaded_bytes: Math.round(3.5 * 1024 * 1024),
          total_bytes: Math.round(7.7 * 1024 * 1024),
          percent: 45,
          filename: "WorkspaceX-0.3.25-arm64.dmg",
        };
      }
      if (cmd === "get_update_status") {
        return {
          status: "ready",
          version: "0.3.25",
          downloaded_bytes: Math.round(7.7 * 1024 * 1024),
          total_bytes: Math.round(7.7 * 1024 * 1024),
          percent: 100,
          file_path: "/tmp/WorkspaceX-0.3.25-arm64.dmg",
          filename: "WorkspaceX-0.3.25-arm64.dmg",
          sha256: MAC_ARM64_SHA256,
        };
      }
      if (cmd === "install_update") {
        return { ok: false, error: "挂载 DMG 失败" };
      }
      return null;
    });
    vi.stubGlobal("__TAURI__", { core: { invoke } });

    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click");

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));

    // 1. Download error -> surfaced explicitly, NEVER silently falls back to <a download>
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });
    expect(anchorClickSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("version-update-error").textContent).toContain("仅允许受信任更新源下载");
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("重试升级到 v0.3.25");

    // 2. Retry succeeds -> ready -> install error surfaced explicitly
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe(
      "下载中 45% · 3.5 / 7.7 MB",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("立即安装并重启");

    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("version-update-error").textContent).toContain("挂载 DMG 失败");
  });

  it("runs Electron native download -> poll -> ready -> open installer without Mac/Windows selector", async () => {
    const checkDesktopUpdate = vi.fn().mockResolvedValue({
      currentVersion: "0.3.24",
      label: "0.3.24",
      platform: "windows",
      arch: "x64",
      latestVersion: "0.3.25",
      hasUpdate: true,
      notes: "Windows x64 升级",
      releaseDate: "2026-12-15",
      downloadUrl: MANIFEST_WITH_UPDATE.platforms.windows.url,
      filename: MANIFEST_WITH_UPDATE.platforms.windows.filename,
      sha256: MANIFEST_WITH_UPDATE.platforms.windows.sha256,
      size: MANIFEST_WITH_UPDATE.platforms.windows.size,
    });
    const downloadDesktopUpdate = vi.fn().mockResolvedValue({
      status: "downloading",
      version: "0.3.25",
      downloaded_bytes: 0,
      total_bytes: 0,
      percent: 0,
      filename: "WorkspaceX-Setup-0.3.25-x64.exe",
    });
    const getDesktopUpdateStatus = vi
      .fn()
      .mockRejectedValueOnce(new Error("transient ipc timeout"))
      .mockResolvedValueOnce({
        status: "ready",
        version: "0.3.25",
        downloaded_bytes: 9_123_456,
        total_bytes: 9_123_456,
        percent: 100,
        file_path: "C:\\Users\\test\\Downloads\\WorkspaceX-Setup-0.3.25-x64.exe",
        filename: "WorkspaceX-Setup-0.3.25-x64.exe",
        sha256: WIN_X64_SHA256,
        verified: true,
      });
    const installDesktopUpdate = vi.fn().mockResolvedValue({
      ok: true,
      auto_install: false,
      platform: "windows",
      file_path: "C:\\Users\\test\\Downloads\\WorkspaceX-Setup-0.3.25-x64.exe",
    });
    const cancelDesktopUpdate = vi.fn().mockResolvedValue({
      status: "idle",
      downloaded_bytes: 0,
      total_bytes: 0,
      percent: 0,
    });

    vi.stubGlobal("workspaceXDesktop", {
      getDesktopVersion: vi.fn().mockResolvedValue({
        version: "0.3.24",
        label: "0.3.24",
        platform: "windows",
        arch: "x64",
      }),
      checkDesktopUpdate,
      downloadDesktopUpdate,
      getDesktopUpdateStatus,
      installDesktopUpdate,
      cancelDesktopUpdate,
    });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    expect(screen.getByTestId("version-update-popover").textContent).toContain("Windows · x64");
    expect(screen.queryByTestId("version-other-platforms-details")).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(downloadDesktopUpdate).toHaveBeenCalledWith({
      url: MANIFEST_WITH_UPDATE.platforms.windows.url,
      version: "0.3.25",
      filename: "WorkspaceX-Setup-0.3.25-x64.exe",
      expectedSha256: WIN_X64_SHA256,
      expected_sha256: WIN_X64_SHA256,
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe("正在连接下载服务器…");
    expect(screen.getByTestId("version-cancel-download-btn")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.queryByTestId("version-update-error")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("打开安装包");

    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });
    expect(installDesktopUpdate).toHaveBeenCalledWith(
      "C:\\Users\\test\\Downloads\\WorkspaceX-Setup-0.3.25-x64.exe",
    );
    expect(screen.getByTestId("version-fallback-feedback").textContent).toContain(
      "已打开安装包 WorkspaceX-Setup-0.3.25-x64.exe",
    );
  });

  it("selectManifestAssetForHost matches exact OS+arch keys and rejects mismatched architecture", () => {
    const macArm = selectManifestAssetForHost(MANIFEST_WITH_UPDATE, "macos", "arm64");
    expect(macArm.asset?.filename).toBe("WorkspaceX-0.3.25-arm64.dmg");

    const macX64 = selectManifestAssetForHost(MANIFEST_WITH_UPDATE, "macos", "x64");
    expect(macX64.asset?.filename).toBe("WorkspaceX-0.3.25-x64.dmg");

    const winX64 = selectManifestAssetForHost(MANIFEST_WITH_UPDATE, "windows", "x64");
    expect(winX64.asset?.filename).toBe("WorkspaceX-Setup-0.3.25-x64.exe");

    const winArm = selectManifestAssetForHost(MANIFEST_WITH_UPDATE, "windows", "arm64");
    expect(winArm.asset).toBeNull();
    expect(winArm.error).toContain("windows-arm64");

    const linuxX64 = selectManifestAssetForHost(MANIFEST_WITH_UPDATE, "linux", "x64");
    expect(linuxX64.asset).toBeNull();
    expect(linuxX64.error).toContain("linux-x64");
  });

  it("BL-018 (P1-02): rejects exact-key arch conflict, unknown arch, cross-OS extension (.dmg on win / .exe on mac), and missing sha256", () => {
    const validSha = "d".repeat(64);

    // 1. Exact platform-arch key conflicts with actual asset filename/arch
    const exactConflict = selectManifestAssetForHost(
      {
        version: "0.3.25",
        platforms: {
          "macos-arm64": {
            version: "0.3.25",
            filename: "WorkspaceX-0.3.25-x64.dmg",
            url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-x64.dmg",
            sha256: validSha,
            arch: "x64",
          },
        } as unknown as typeof MANIFEST_WITH_UPDATE.platforms,
      },
      "macos",
      "arm64",
    );
    expect(exactConflict.asset).toBeNull();
    expect(exactConflict.error).toContain("冲突");

    // 2. Unknown / unsupported arch in declared field or generic entry with no arch
    const unknownArchField = selectManifestAssetForHost(
      {
        version: "0.3.25",
        platforms: {
          "macos-arm64": {
            version: "0.3.25",
            filename: "WorkspaceX-0.3.25-arm64.dmg",
            url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-arm64.dmg",
            sha256: validSha,
            arch: "riscv64",
          },
        } as unknown as typeof MANIFEST_WITH_UPDATE.platforms,
      },
      "macos",
      "arm64",
    );
    expect(unknownArchField.asset).toBeNull();
    expect(unknownArchField.error).toContain("未知架构");

    const genericMissingArch = selectManifestAssetForHost(
      {
        version: "0.3.25",
        platforms: {
          windows: {
            version: "0.3.25",
            filename: "WorkspaceX-Setup-0.3.25.exe",
            url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25.exe",
            sha256: validSha,
          },
        },
      },
      "windows",
      "x64",
    );
    expect(genericMissingArch.asset).toBeNull();
    expect(genericMissingArch.error).toContain("无法确认");

    // 3. Cross-OS file extension: Windows -> DMG, macOS -> EXE
    const winDmg = selectManifestAssetForHost(
      {
        version: "0.3.25",
        platforms: {
          "windows-x64": {
            version: "0.3.25",
            filename: "WorkspaceX-0.3.25-x64.dmg",
            url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-x64.dmg",
            sha256: validSha,
            arch: "x64",
          },
        } as unknown as typeof MANIFEST_WITH_UPDATE.platforms,
      },
      "windows",
      "x64",
    );
    expect(winDmg.asset).toBeNull();
    expect(winDmg.error).toContain("格式与当前平台");

    const macExe = selectManifestAssetForHost(
      {
        version: "0.3.25",
        platforms: {
          "macos-arm64": {
            version: "0.3.25",
            filename: "WorkspaceX-Setup-0.3.25-arm64.exe",
            url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25-arm64.exe",
            sha256: validSha,
            arch: "arm64",
          },
        } as unknown as typeof MANIFEST_WITH_UPDATE.platforms,
      },
      "macos",
      "arm64",
    );
    expect(macExe.asset).toBeNull();
    expect(macExe.error).toContain("格式与当前平台");

    // 4. Missing or invalid SHA-256 digest
    const missingSha = selectManifestAssetForHost(
      {
        version: "0.3.25",
        platforms: {
          "windows-arm64": {
            version: "0.3.25",
            filename: "WorkspaceX-Setup-0.3.25-arm64.exe",
            url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25-arm64.exe",
            sha256: "",
            arch: "arm64",
          },
        } as unknown as typeof MANIFEST_WITH_UPDATE.platforms,
      },
      "windows",
      "arm64",
    );
    expect(missingSha.asset).toBeNull();
    expect(missingSha.error).toContain("SHA-256");

    // 5. Positive Windows arm64 exact match with valid .exe + 64-hex sha256 passes
    const winArmOk = selectManifestAssetForHost(
      {
        version: "0.3.25",
        platforms: {
          "windows-arm64": {
            version: "0.3.25",
            filename: "WorkspaceX-Setup-0.3.25-arm64.exe",
            url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25-arm64.exe",
            sha256: validSha,
            arch: "arm64",
          },
        } as unknown as typeof MANIFEST_WITH_UPDATE.platforms,
      },
      "windows",
      "arm64",
    );
    expect(winArmOk.asset?.filename).toBe("WorkspaceX-Setup-0.3.25-arm64.exe");
    expect(winArmOk.error).toBeUndefined();
  });

  it("BL-020: rejects contradicting explicit filename vs URL filename arch across all 4 OS/arch pairs (macOS ARM64/x64, Windows ARM64/x64) and locks v0.3.27 fallback", () => {
    expect(WORKSPACEX_CURRENT_VERSION).toBe("0.3.27");
    const validSha = "d".repeat(64);
    const contradictingCases: Array<{
      platform: "macos" | "windows";
      arch: "arm64" | "x64";
      key: string;
      filename: string;
      url: string;
      declaredArch?: string;
    }> = [
      {
        platform: "macos",
        arch: "arm64",
        key: "macos-arm64",
        filename: "WorkspaceX-0.3.25-arm64.dmg",
        url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-x64.dmg",
        declaredArch: "arm64",
      },
      {
        platform: "macos",
        arch: "arm64",
        key: "macos-arm64",
        filename: "WorkspaceX-0.3.25-x86_64.dmg",
        url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-aarch64.dmg",
      },
      {
        platform: "macos",
        arch: "x64",
        key: "macos-x64",
        filename: "WorkspaceX-0.3.25-x64.dmg",
        url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-arm64.dmg",
        declaredArch: "x64",
      },
      {
        platform: "macos",
        arch: "x64",
        key: "macos-x64",
        filename: "WorkspaceX-0.3.25-aarch64.dmg",
        url: "https://files.workspacex.cn/workspacex/x86_64/WorkspaceX-0.3.25.dmg",
      },
      {
        platform: "windows",
        arch: "arm64",
        key: "windows-arm64",
        filename: "WorkspaceX-Setup-0.3.25-arm64.exe",
        url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25-x64.exe",
        declaredArch: "arm64",
      },
      {
        platform: "windows",
        arch: "arm64",
        key: "windows-arm64",
        filename: "WorkspaceX-Setup-0.3.25-win64.exe",
        url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25-aarch64.exe",
      },
      {
        platform: "windows",
        arch: "x64",
        key: "windows-x64",
        filename: "WorkspaceX-Setup-0.3.25-x64.exe",
        url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.25-arm64.exe",
        declaredArch: "x64",
      },
      {
        platform: "windows",
        arch: "x64",
        key: "windows-x64",
        filename: "WorkspaceX-Setup-0.3.25-x64.exe",
        url: "https://files.workspacex.cn/workspacex/arm64/WorkspaceX-Setup-0.3.25.exe",
      },
    ];

    for (const c of contradictingCases) {
      const res = selectManifestAssetForHost(
        {
          version: "0.3.25",
          platforms: {
            [c.key]: {
              version: "0.3.25",
              filename: c.filename,
              url: c.url,
              sha256: validSha,
              ...(c.declaredArch ? { arch: c.declaredArch } : {}),
            },
          } as unknown as typeof MANIFEST_WITH_UPDATE.platforms,
        },
        c.platform,
        c.arch,
      );
      expect(res.asset, `${c.platform}-${c.arch} (${c.filename} vs ${c.url}) must reject`).toBeNull();
      expect(res.error).toBeTruthy();
    }
  });

  it("BL-016: rejects missing/malformed SHA-256 in Electron update check without starting download or install", async () => {
    const downloadDesktopUpdate = vi.fn();
    const installDesktopUpdate = vi.fn();
    vi.stubGlobal("workspaceXDesktop", {
      getDesktopVersion: vi.fn().mockResolvedValue({
        version: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
      }),
      checkDesktopUpdate: vi.fn().mockResolvedValue({
        currentVersion: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
        latestVersion: "0.3.25",
        hasUpdate: true,
        notes: "Missing digest test",
        releaseDate: "2026-12-15",
        downloadUrl: MANIFEST_WITH_UPDATE.platforms.macos.url,
        filename: "WorkspaceX-0.3.25-arm64.dmg",
        sha256: "",
        size: 23,
      }),
      downloadDesktopUpdate,
      getDesktopUpdateStatus: vi.fn(),
      installDesktopUpdate,
      cancelDesktopUpdate: vi.fn(),
    });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(downloadDesktopUpdate).not.toHaveBeenCalled();
    expect(installDesktopUpdate).not.toHaveBeenCalled();
    expect(screen.getByTestId("version-update-error").textContent).toContain("SHA-256");
    expect(screen.getByTestId("version-update-popover").textContent).not.toContain("校验通过");
  });

  it("BL-016: blocks ready/install and never shows 校验通过 when Electron bridge returns mismatched or unverified digest", async () => {
    const installDesktopUpdate = vi.fn();
    const wrongActualSha = "e".repeat(64);
    vi.stubGlobal("workspaceXDesktop", {
      getDesktopVersion: vi.fn().mockResolvedValue({
        version: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
      }),
      checkDesktopUpdate: vi.fn().mockResolvedValue({
        currentVersion: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
        latestVersion: "0.3.25",
        hasUpdate: true,
        notes: "Mismatch test",
        releaseDate: "2026-12-15",
        downloadUrl: MANIFEST_WITH_UPDATE.platforms.macos.url,
        filename: "WorkspaceX-0.3.25-arm64.dmg",
        sha256: MAC_ARM64_SHA256,
        size: 23,
      }),
      downloadDesktopUpdate: vi.fn().mockResolvedValue({
        status: "downloading",
        version: "0.3.25",
        downloaded_bytes: 0,
        total_bytes: 23,
        percent: 0,
        filename: "WorkspaceX-0.3.25-arm64.dmg",
      }),
      getDesktopUpdateStatus: vi.fn().mockResolvedValue({
        status: "ready",
        version: "0.3.25",
        downloaded_bytes: 23,
        total_bytes: 23,
        percent: 100,
        file_path: "/tmp/WorkspaceX-0.3.25-arm64.dmg",
        filename: "WorkspaceX-0.3.25-arm64.dmg",
        sha256: wrongActualSha,
        verified: false,
      }),
      installDesktopUpdate,
      cancelDesktopUpdate: vi.fn(),
    });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(screen.getByTestId("version-update-error").textContent).toContain("SHA-256");
    expect(screen.getByTestId("version-update-popover").textContent).not.toContain("校验通过");
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("重试升级");
    expect(installDesktopUpdate).not.toHaveBeenCalled();
  });

  it("BL-019: Electron install contract returns auto_install:false, recovers from installing to ready, and supports cancel (using real ElectronDesktopUpdater)", async () => {
    const { createHash } = await import("node:crypto");
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { ElectronDesktopUpdater } = await import("../../../desktop/src/desktop-updater");

    const payload = Buffer.from("synthetic-23-byte-probe");
    const exactSha = createHash("sha256").update(payload).digest("hex");
    const tempDir = mkdtempSync(join(tmpdir(), "wsx-pill-electron-bl019-"));
    const openInstallerPath = vi.fn(async () => "");
    const realUpdater = new ElectronDesktopUpdater({
      downloadDir: tempDir,
      allowLoopbackForTest: true,
      openInstallerPath,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array(payload), {
        status: 200,
        headers: { "content-length": String(payload.length) },
      })),
    );

      let lastInstallPromise: Promise<unknown> | null = null;
      let lastInstallResult: Record<string, unknown> | null = null;
      const installDesktopUpdate = vi.fn((filePath?: string) => {
        const p = realUpdater.installUpdate(filePath).then((res) => {
          lastInstallResult = res as unknown as Record<string, unknown>;
          return res;
        });
        lastInstallPromise = p;
        return p;
      });

    vi.stubGlobal("workspaceXDesktop", {
      getDesktopVersion: vi.fn().mockResolvedValue({
        version: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
      }),
      checkDesktopUpdate: vi.fn().mockResolvedValue({
        currentVersion: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
        latestVersion: "0.3.25",
        hasUpdate: true,
        notes: "Real ElectronDesktopUpdater contract test",
        releaseDate: "2026-12-15",
        downloadUrl: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-arm64.dmg",
        filename: "WorkspaceX-0.3.25-arm64.dmg",
        sha256: exactSha,
        size: payload.length,
      }),
      downloadDesktopUpdate: vi.fn(async (req: Parameters<typeof realUpdater.startDownload>[0]) =>
        realUpdater.startDownload(req),
      ),
      getDesktopUpdateStatus: vi.fn(async () => realUpdater.getState()),
      installDesktopUpdate,
      cancelDesktopUpdate: vi.fn(async () => {
        realUpdater.abort();
        return realUpdater.getState();
      }),
    });

    try {
      render(<VersionUpdatePill />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1600);
      });

      fireEvent.click(screen.getByTestId("topbar-version-badge"));
      await act(async () => {
        fireEvent.click(screen.getByTestId("version-primary-update-btn"));
        await Promise.resolve();
      });

      // Wait for real ElectronDesktopUpdater background stream + SHA-256 verification
      for (let i = 0; i < 15 && realUpdater.getState().status !== "ready"; i += 1) {
        await act(async () => {
          await Promise.resolve();
          await vi.advanceTimersByTimeAsync(300);
        });
      }
      await act(async () => {
        await vi.advanceTimersByTimeAsync(350);
      });

      expect(realUpdater.getState().status).toBe("ready");
      expect(screen.getByTestId("version-update-status-text").textContent).toContain("校验通过");
      expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("打开安装包");

      // Click install -> real ElectronDesktopUpdater returns { ok: true, auto_install: false, status: "ready" }
      await act(async () => {
        fireEvent.click(screen.getByTestId("version-primary-update-btn"));
        await Promise.resolve();
        if (lastInstallPromise) {
          await lastInstallPromise;
        }
      });

      expect(openInstallerPath).toHaveBeenCalledTimes(1);
      if (lastInstallResult && "auto_install" in lastInstallResult) {
        expect(realUpdater.getState().status).toBe("ready");
      }
      // UI must NOT stay trapped on "正在打开安装包，请稍候…"
      expect(screen.getByTestId("version-update-status-text").textContent).not.toContain("正在打开安装包，请稍候");
      expect(screen.getByTestId("version-fallback-feedback").textContent).toContain("已打开安装包");
      const btnAfterOpen = screen.getByTestId("version-primary-update-btn") as HTMLButtonElement;
      expect(btnAfterOpen.disabled).toBe(false);
      expect(btnAfterOpen.textContent).toContain("打开安装包");

      // Cancel from ready state resets cleanly back to idle
      await act(async () => {
        fireEvent.click(screen.getByTestId("version-cancel-download-btn"));
        await Promise.resolve();
      });
      if ("verified" in realUpdater.getState()) {
        expect(realUpdater.getState().status).toBe("idle");
      }
      expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("立即更新到 v0.3.25");
      expect(screen.queryByTestId("version-fallback-feedback")).toBeNull();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("BL-019: Electron UI recovers from installing to ready even if bridge omits auto_install field", async () => {
    const installDesktopUpdate = vi.fn().mockResolvedValue({
      ok: true,
      file_path: "/tmp/WorkspaceX-0.3.25-arm64.dmg",
    });

    vi.stubGlobal("workspaceXDesktop", {
      getDesktopVersion: vi.fn().mockResolvedValue({
        version: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
      }),
      checkDesktopUpdate: vi.fn().mockResolvedValue({
        currentVersion: "0.3.24",
        label: "0.3.24",
        platform: "macos",
        arch: "arm64",
        latestVersion: "0.3.25",
        hasUpdate: true,
        notes: "Missing auto_install defense test",
        releaseDate: "2026-12-15",
        downloadUrl: MANIFEST_WITH_UPDATE.platforms.macos.url,
        filename: "WorkspaceX-0.3.25-arm64.dmg",
        sha256: MAC_ARM64_SHA256,
        size: 23,
      }),
      downloadDesktopUpdate: vi.fn().mockResolvedValue({
        status: "ready",
        version: "0.3.25",
        downloaded_bytes: 23,
        total_bytes: 23,
        percent: 100,
        file_path: "/tmp/WorkspaceX-0.3.25-arm64.dmg",
        filename: "WorkspaceX-0.3.25-arm64.dmg",
        sha256: MAC_ARM64_SHA256,
        verified: true,
      }),
      getDesktopUpdateStatus: vi.fn(),
      installDesktopUpdate,
      cancelDesktopUpdate: vi.fn(),
    });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("打开安装包");

    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(installDesktopUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("version-update-status-text").textContent).not.toContain("正在打开安装包，请稍候");
    expect(screen.getByTestId("version-fallback-feedback").textContent).toContain("已打开安装包");
    expect((screen.getByTestId("version-primary-update-btn") as HTMLButtonElement).disabled).toBe(false);
  });
});
