// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WORKSPACEX_CURRENT_VERSION,
  checkWorkspaceXUpdate,
} from "@/lib/desktop-update";

type MockWindow = Window & {
  __TAURI__?: {
    core?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  };
  workspaceXDesktop?: Record<string, unknown>;
};

describe("desktop-update HTTP fallback when desktop bridge IPC fails", () => {
  const originalFetch = globalThis.fetch;
  const originalLocation = window.location;

  beforeEach(() => {
    const win = window as MockWindow;
    delete win.__TAURI__;
    delete win.workspaceXDesktop;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: new URL("http://127.0.0.1:3198/home"),
    });
  });

  afterEach(() => {
    const win = window as MockWindow;
    delete win.__TAURI__;
    delete win.workspaceXDesktop;
    globalThis.fetch = originalFetch;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
    vi.restoreAllMocks();
  });

  it("defaults WORKSPACEX_CURRENT_VERSION to 0.3.27", () => {
    expect(WORKSPACEX_CURRENT_VERSION).toBe("0.3.27");
  });

  it("falls back cleanly to /_core/update-check when Tauri check_for_update rejects with ACL error", async () => {
    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return { version: "0.3.25", engine: "tauri", platform: "macos", arch: "arm64" };
      }
      if (cmd === "check_for_update") {
        throw new Error("Command check_for_update not allowed by ACL");
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });
    (window as MockWindow).__TAURI__ = { core: { invoke: invokeMock } };

    const validSha = "a".repeat(64);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toContain("/_core/update-check?t=");
      return new Response(
        JSON.stringify({
          ok: true,
          current_version: "0.3.25",
          latest_version: "0.3.27",
          update_available: true,
          platform: "macos",
          arch: "arm64",
          download_url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.27-arm64.dmg",
          filename: "WorkspaceX-0.3.27-arm64.dmg",
          sha256: validSha,
          release_date: "2026-12-17",
          notes: "Core gateway fallback update",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await checkWorkspaceXUpdate("tauri", "en");

    expect(invokeMock).toHaveBeenCalledWith("check_for_update");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.error).toBeUndefined();
    expect(result.currentVersion).toBe("0.3.25");
    expect(result.latestVersion).toBe("0.3.27");
    expect(result.hasUpdate).toBe(true);
    expect(result.downloadUrl).toBe(
      "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.27-arm64.dmg",
    );
    expect(result.filename).toBe("WorkspaceX-0.3.27-arm64.dmg");
    expect(result.sha256).toBe(validSha);
  });

  it("returns the original IPC error when /_core/update-check fallback is unavailable", async () => {
    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return { version: "0.3.25", engine: "tauri", platform: "macos", arch: "arm64" };
      }
      throw new Error("Command check_for_update not allowed by ACL");
    });
    (window as MockWindow).__TAURI__ = { core: { invoke: invokeMock } };

    const fetchMock = vi.fn(async () => new Response("Not Found", { status: 404 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await checkWorkspaceXUpdate("tauri", "en");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.hasUpdate).toBe(false);
    expect(result.error).toContain("Command check_for_update not allowed by ACL");
  });
});
