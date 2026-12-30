import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunningStack } from "@repo/local-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ElectronDesktopUpdater,
  isStrictOfflineDesktopEnv,
} from "../src/desktop-updater";
import { recommendLocalModels } from "../src/workspace-model-recommendations";
import {
  buildWorkspaceXDesktopBridge,
  CONSUME_LOCAL_SESSION,
  SIGN_IN_LOCAL_WORKSPACE,
} from "../src/workspace-model-preload";
import { createWorkspaceModels } from "../src/workspace-models";
import { modelPanelScript } from "../src/workspace-model-view";

const browser = vi.hoisted(() => ({
  navigate: undefined as ((event: { preventDefault(): void }, destination: string) => void) | undefined,
  url: "",
  confirm: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { relaunch: vi.fn(), quit: vi.fn() },
  dialog: { showMessageBox: browser.confirm },
  contextBridge: {},
  ipcRenderer: {},
  BrowserWindow: class {
    webContents = {
      executeJavaScript: async () => undefined,
      getURL: () => browser.url,
      setWindowOpenHandler: () => undefined,
      on: (_event: string, handler: typeof browser.navigate) => { browser.navigate = handler; },
    };
    once() {}
    async loadURL(url: string) { browser.url = url; }
    isDestroyed() { return false; }
  },
}));

vi.mock("../src/workspace-model-view", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/workspace-model-view")>();
  return { ...real, modelPanelScript: vi.fn(real.modelPanelScript) };
});

const GiB = 1024 ** 3;
let dataDir: string;

beforeEach(() => {
  vi.clearAllMocks();
  dataDir = mkdtempSync(join(tmpdir(), "wsx-pb06-desktop-"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("PB06 desktop strict offline & MLX model manager convergence", () => {
  it("defaults strict offline mode to true unless WORKSPACEX_STRICT_OFFLINE=0", () => {
    expect(isStrictOfflineDesktopEnv({})).toBe(true);
    expect(isStrictOfflineDesktopEnv({ WORKSPACEX_STRICT_OFFLINE: "1" })).toBe(true);
    expect(isStrictOfflineDesktopEnv({ WORKSPACEX_STRICT_OFFLINE: "true" })).toBe(true);
    expect(isStrictOfflineDesktopEnv({ WORKSPACEX_STRICT_OFFLINE: "0" })).toBe(false);
    expect(isStrictOfflineDesktopEnv({ WORKSPACEX_STRICT_OFFLINE: "false" })).toBe(false);
  });

  it("makes zero network fetch attempts in ElectronDesktopUpdater when strictOffline is enabled", async () => {
    const fetchSpy = vi.fn();
    const updater = new ElectronDesktopUpdater({
      downloadDir: dataDir,
      platform: "darwin",
      arch: "arm64",
      currentVersion: "0.3.59",
      strictOffline: true,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    const check = await updater.checkForUpdates();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(check.hasUpdate).toBe(false);
    expect(check.offlineMode).toBe(true);
    expect(check.error).toBeUndefined();

    const dl = updater.startDownload({
      url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.59-arm64.dmg",
      version: "0.3.59",
      expected_sha256: "a".repeat(64),
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(dl.status).toBe("error");
    expect(dl.error).toContain("离线");
  });

  it("recognizes installed qwen3.5:4b-mlx as satisfying the recommended model on Apple Silicon (both 16 GiB and 32 GiB)", () => {
    for (const memoryGiB of [16, 32]) {
      const result = recommendLocalModels({
        platform: "darwin",
        arch: "arm64",
        memoryBytes: memoryGiB * GiB,
        freeDiskBytes: 18 * GiB,
        installedRefs: new Set(["qwen3.5:4b-mlx"]),
      });
      expect(result.recommended).not.toBeNull();
      expect(result.recommended?.installed).toBe(true);
      expect(result.recommended?.model.ref).toBe("qwen3.5:4b-mlx");
    }
  });

  it("hides online model download actions in strictOffline mode while keeping offline package import available", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/api/tags")) return Response.json({ models: [] });
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const stack = {
      urls: { ollama: "http://127.0.0.1:11435", asr: null },
      chatModel: "qwen3.5:4b",
      managedOllamaStore: join(dataDir, "models"),
      capabilities: [{ id: "chat-model", available: false }],
    } as RunningStack;

    createWorkspaceModels(
      {} as Parameters<typeof createWorkspaceModels>[0],
      stack,
      dataDir,
      { available: false },
      { strictOffline: true },
    )();

    const panel = () => vi.mocked(modelPanelScript).mock.lastCall?.[0];
    await vi.waitFor(() => expect(panel()?.recommended).toHaveLength(1));
    expect(panel()?.canImport).toBe(true);
    expect(panel()?.recommended[0]?.action).toBeUndefined();
    expect(panel()?.catalog.every((item) => item.action === undefined)).toBe(true);
    expect(panel()?.recommendationNote).toContain("导入离线模型包");
  });

  it("exposes trusted IPC local session handoff channels on workspaceXDesktop bridge", async () => {
    const invoke = vi.fn(async (channel: string) => ({ channel }));
    const bridge = buildWorkspaceXDesktopBridge(invoke);
    await bridge.consumeLocalSession();
    await bridge.signInLocalWorkspace();
    expect(invoke).toHaveBeenNthCalledWith(1, CONSUME_LOCAL_SESSION);
    expect(invoke).toHaveBeenNthCalledWith(2, SIGN_IN_LOCAL_WORKSPACE);
  });
});
