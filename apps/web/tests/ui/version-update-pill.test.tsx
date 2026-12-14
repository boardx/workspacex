import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VersionUpdatePill } from "@/components/shell/version-update-pill";

const MANIFEST_WITH_UPDATE = {
  version: "0.3.19",
  releaseDate: "2026-12-14",
  notes: "一键无缝自动升级体验优化",
  platforms: {
    macos: {
      version: "0.3.19",
      filename: "WorkspaceX-0.3.19-arm64.dmg",
      url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.19-arm64.dmg",
      sha256: "abc123macos",
      size: 8_074_035,
    },
    windows: {
      version: "0.3.19",
      filename: "WorkspaceX-Setup-0.3.19-x64.exe",
      url: "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.19-x64.exe",
      sha256: "def456win",
      size: 9_123_456,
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

describe("VersionUpdatePill one-click auto-upgrade", () => {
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

  it("auto-detects current OS and renders ONE primary update button without macOS vs Windows choice", async () => {
    setNavigatorPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Win32");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => MANIFEST_WITH_UPDATE,
      }),
    );

    render(<VersionUpdatePill />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));

    const primaryBtn = screen.getByTestId("version-primary-update-btn");
    expect(primaryBtn.textContent).toContain("立即更新到 v0.3.19");
    // No dual OS selector links with target="_blank"
    expect(screen.queryByTestId("version-download-macos")).toBeNull();
    expect(screen.queryByTestId("version-download-windows")).toBeNull();
    expect(screen.getByTestId("version-update-popover").textContent).toContain("(Windows)");
    expect(screen.getByTestId("version-update-popover").querySelectorAll('a[target="_blank"]').length).toBe(0);
  });

  it("runs Tauri 2 download -> 300ms status polling -> SHA-256 verify -> install_update flow", async () => {
    let pollStep = 0;
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return { version: "0.3.18", engine: "tauri2+workspacex-core-rust" };
      }
      if (cmd === "check_for_update") {
        return {
          ok: true,
          current_version: "0.3.18",
          latest_version: "0.3.19",
          update_available: true,
          download_url: MANIFEST_WITH_UPDATE.platforms.macos.url,
          sha256: MANIFEST_WITH_UPDATE.platforms.macos.sha256,
          size: MANIFEST_WITH_UPDATE.platforms.macos.size,
          release_date: "2026-12-14",
          notes: "自动升级体验优化",
        };
      }
      if (cmd === "download_update") {
        return {
          status: "downloading",
          version: "0.3.19",
          downloaded_bytes: Math.round(3.5 * 1024 * 1024),
          total_bytes: Math.round(7.7 * 1024 * 1024),
          percent: 45,
          filename: "WorkspaceX-0.3.19-arm64.dmg",
        };
      }
      if (cmd === "get_update_status") {
        pollStep += 1;
        if (pollStep === 1) {
          return {
            status: "verifying",
            version: "0.3.19",
            downloaded_bytes: Math.round(7.7 * 1024 * 1024),
            total_bytes: Math.round(7.7 * 1024 * 1024),
            percent: 99,
            filename: "WorkspaceX-0.3.19-arm64.dmg",
          };
        }
        return {
          status: "ready",
          version: "0.3.19",
          downloaded_bytes: Math.round(7.7 * 1024 * 1024),
          total_bytes: Math.round(7.7 * 1024 * 1024),
          percent: 100,
          file_path: "/tmp/WorkspaceX-0.3.19-arm64.dmg",
          filename: "WorkspaceX-0.3.19-arm64.dmg",
          sha256: "abc123macos",
        };
      }
      if (cmd === "install_update") {
        return {
          ok: true,
          auto_install: true,
          platform: "macos",
          file_path: "/tmp/WorkspaceX-0.3.19-arm64.dmg",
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
    const primaryBtn = screen.getByTestId("version-primary-update-btn");
    expect(primaryBtn.textContent).toContain("立即更新到 v0.3.19");

    await act(async () => {
      fireEvent.click(primaryBtn);
      await Promise.resolve();
    });

    expect(invoke).toHaveBeenCalledWith("download_update", {
      url: MANIFEST_WITH_UPDATE.platforms.macos.url,
      version: "0.3.19",
      filename: "WorkspaceX-0.3.19-arm64.dmg",
      expected_sha256: "abc123macos",
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe(
      "下载中 45% · 3.5 / 7.7 MB",
    );

    // First 300ms poll -> verifying
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe("校验 SHA-256…");

    // Second 300ms poll -> ready
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("立即安装并重启");

    // Click install -> calls install_update({ file_path })
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(invoke).toHaveBeenCalledWith("install_update", {
      file_path: "/tmp/WorkspaceX-0.3.19-arm64.dmg",
    });
    expect(screen.getByTestId("version-update-status-text").textContent).toBe(
      "正在自动替换并重启，请稍候 3–10 秒…",
    );
  });

  it("runs local Rust Core Gateway /_core/update-* flow on 127.0.0.1 without __TAURI__", async () => {
    setWindowHostname("127.0.0.1");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/_core/update-check")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            current_version: "0.3.18",
            latest_version: "0.3.19",
            update_available: true,
            download_url: MANIFEST_WITH_UPDATE.platforms.macos.url,
            sha256: MANIFEST_WITH_UPDATE.platforms.macos.sha256,
            size: MANIFEST_WITH_UPDATE.platforms.macos.size,
            release_date: "2026-12-14",
            notes: "一键无缝自动升级体验优化",
          }),
        };
      }
      if (url.includes("latest.json")) {
        return { ok: true, json: async () => MANIFEST_WITH_UPDATE };
      }
      if (url === "/_core/update-download") {
        return {
          ok: true,
          json: async () => ({
            status: "downloading",
            version: "0.3.19",
            downloaded_bytes: Math.round(3.5 * 1024 * 1024),
            total_bytes: Math.round(7.7 * 1024 * 1024),
            percent: 45,
            filename: "WorkspaceX-0.3.19-arm64.dmg",
          }),
        };
      }
      if (url === "/_core/update-status") {
        return {
          ok: true,
          json: async () => ({
            status: "ready",
            version: "0.3.19",
            downloaded_bytes: Math.round(7.7 * 1024 * 1024),
            total_bytes: Math.round(7.7 * 1024 * 1024),
            percent: 100,
            file_path: "/tmp/WorkspaceX-0.3.19-arm64.dmg",
            filename: "WorkspaceX-0.3.19-arm64.dmg",
            sha256: "abc123macos",
          }),
        };
      }
      if (url === "/_core/update-install") {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            auto_install: true,
            file_path: "/tmp/WorkspaceX-0.3.19-arm64.dmg",
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/_core/update-download",
      expect.objectContaining({ method: "POST" }),
    );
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
    expect(fetchMock).toHaveBeenCalledWith(
      "/_core/update-install",
      expect.objectContaining({ method: "POST" }),
    );
    expect(screen.getByTestId("version-update-status-text").textContent).toBe(
      "正在自动替换并重启，请稍候 3–10 秒…",
    );
  });

  it("triggers real programmatic anchor download (without target=_blank) and cache-busts latest.json in browser fallback", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => MANIFEST_WITH_UPDATE,
    });
    vi.stubGlobal("fetch", fetchMock);

    const clickedAnchors: HTMLAnchorElement[] = [];
    const origClick = HTMLAnchorElement.prototype.click;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchors.push(this);
    });

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/latest\.json\?t=\d+/);

    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(clickedAnchors.length).toBe(1);
    expect(clickedAnchors[0]!.href).toBe(MANIFEST_WITH_UPDATE.platforms.macos.url);
    expect(clickedAnchors[0]!.download).toBe("WorkspaceX-0.3.19-arm64.dmg");
    expect(clickedAnchors[0]!.target).toBe("");
    expect(screen.getByTestId("version-fallback-feedback").textContent).toContain(
      "已开始下载 WorkspaceX-0.3.19-arm64.dmg…",
    );

    HTMLAnchorElement.prototype.click = origClick;
  });

  it("uses workspaceXDesktop.openExternalUrl when native Electron updater is unavailable", async () => {
    const openExternalUrl = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("workspaceXDesktop", { openExternalUrl });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => MANIFEST_WITH_UPDATE,
      }),
    );

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    expect(openExternalUrl).toHaveBeenCalledWith(MANIFEST_WITH_UPDATE.platforms.macos.url);
    expect(screen.getByTestId("version-fallback-feedback").textContent).toContain(
      "已开始下载 WorkspaceX-0.3.19-arm64.dmg…",
    );
  });

  it("runs Electron native download -> poll -> ready -> open installer and supports cancel (Round 2)", async () => {
    const downloadDesktopUpdate = vi.fn().mockResolvedValue({
      status: "downloading",
      version: "0.3.19",
      downloaded_bytes: 0,
      total_bytes: 0,
      percent: 0,
      filename: "WorkspaceX-0.3.19-arm64.dmg",
    });
    const getDesktopUpdateStatus = vi
      .fn()
      .mockRejectedValueOnce(new Error("transient ipc timeout"))
      .mockResolvedValueOnce({
        status: "ready",
        version: "0.3.19",
        downloaded_bytes: 8_074_035,
        total_bytes: 8_074_035,
        percent: 100,
        file_path: "/tmp/WorkspaceX-0.3.19-arm64.dmg",
        filename: "WorkspaceX-0.3.19-arm64.dmg",
        sha256: "abc123macos",
      });
    const installDesktopUpdate = vi.fn().mockResolvedValue({
      ok: true,
      auto_install: false,
      platform: "macos",
      file_path: "/tmp/WorkspaceX-0.3.19-arm64.dmg",
    });
    const cancelDesktopUpdate = vi.fn().mockResolvedValue({
      status: "idle",
      downloaded_bytes: 0,
      total_bytes: 0,
      percent: 0,
    });
    const openExternalUrl = vi.fn().mockResolvedValue(true);

    vi.stubGlobal("workspaceXDesktop", {
      downloadDesktopUpdate,
      getDesktopUpdateStatus,
      installDesktopUpdate,
      cancelDesktopUpdate,
      openExternalUrl,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => MANIFEST_WITH_UPDATE,
      }),
    );

    render(<VersionUpdatePill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });

    // Indeterminate state (total_bytes === 0) shows live status & cancel button
    expect(screen.getByTestId("version-update-status-text").textContent).toBe("正在连接下载服务器…");
    expect(screen.getByTestId("version-cancel-download-btn")).toBeTruthy();

    // 1st poll fails transiently -> tolerated, stays downloading
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.queryByTestId("version-update-error")).toBeNull();

    // 2nd poll succeeds -> ready with Electron copy "打开安装包"
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("version-primary-update-btn").textContent).toContain("打开安装包");

    // Clicking install in Electron opens installer (auto_install: false) and shows clear feedback
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-primary-update-btn"));
      await Promise.resolve();
    });
    expect(installDesktopUpdate).toHaveBeenCalledWith("/tmp/WorkspaceX-0.3.19-arm64.dmg");
    expect(screen.getByTestId("version-fallback-feedback").textContent).toContain(
      "已打开安装包 WorkspaceX-0.3.19-arm64.dmg",
    );

    // Other-platform download uses openExternalUrl directly without hijacking native downloader
    await act(async () => {
      fireEvent.click(screen.getByTestId("version-download-other-windows"));
      await Promise.resolve();
    });
    expect(openExternalUrl).toHaveBeenCalledWith(MANIFEST_WITH_UPDATE.platforms.windows.url);
    expect(downloadDesktopUpdate).toHaveBeenCalledTimes(1);
  });
});
