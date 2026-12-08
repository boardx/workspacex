import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type RunningStack } from "@repo/local-runtime";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWorkspaceModels } from "../src/workspace-models";
import { readModelSettings } from "../src/workspace-model-settings";
import { modelPanelScript } from "../src/workspace-model-view";

const browser = vi.hoisted(() => ({
  navigate: undefined as ((event: { preventDefault(): void }, destination: string) => void) | undefined,
  url: "",
  confirm: vi.fn(),
  relaunch: vi.fn(),
  quit: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { relaunch: browser.relaunch, quit: browser.quit },
  dialog: { showMessageBox: browser.confirm },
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

vi.mock("../src/workspace-model-view", async importOriginal => {
  const real = await importOriginal<typeof import("../src/workspace-model-view")>();
  return { ...real, modelPanelScript: vi.fn(real.modelPanelScript) };
});

let dataDir: string;
beforeEach(() => {
  vi.clearAllMocks();
  dataDir = mkdtempSync(join(tmpdir(), "wsx-model-capabilities-"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dataDir, { recursive: true, force: true });
});

it("keeps embedding models visible for search and only allows confirmed chat models to be selected", async () => {
  const active = "qwen3.5:4b";
  const embedding = "qwen3-embedding:0.6b";
  const replacement = "custom-dual-use:latest";
  const unavailable = "custom-unavailable:latest";
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/tags")) {
      return Response.json({ models: [active, embedding, replacement, unavailable].map(name => ({ name, size: 900_000_000 })) });
    }
    const { model } = JSON.parse(init?.body as string) as { model: string };
    return model === unavailable ? new Response(null, { status: 503 })
      : Response.json({ capabilities: model === embedding ? ["embedding"] : ["embedding", "completion"] });
  }));
  const stack = {
    urls: { ollama: "http://127.0.0.1:11434" }, chatModel: active, managedOllamaStore: null,
    capabilities: [{ id: "chat-model", available: true }],
  } as RunningStack;
  createWorkspaceModels({} as Parameters<typeof createWorkspaceModels>[0], stack, dataDir, true)();
  const rows = () => vi.mocked(modelPanelScript).mock.lastCall?.[0].installed ?? [];
  const row = (name: string) => rows().find(item => item.name === name);
  const select = (name: string) => browser.navigate?.(
    { preventDefault() {} }, `https://workspacex-models.invalid/select/${encodeURIComponent(name)}`,
  );

  await vi.waitFor(() => expect(row(replacement)?.action?.label).toBe("设为当前模型"));
  expect(row(active)?.state).toBe("当前使用中");
  expect(row(embedding)?.detail).toContain("语义检索");
  expect(row(embedding)?.action).toBeUndefined();
  expect(row(unavailable)?.action).toBeUndefined();
  expect(row(replacement)?.secondaryAction).toBeUndefined();

  select(replacement);
  await vi.waitFor(() => expect(readModelSettings(dataDir).selected).toBe(replacement));
  await vi.waitFor(() => expect(vi.mocked(modelPanelScript).mock.lastCall?.[0].canRestart).toBe(true));
  expect(vi.mocked(modelPanelScript).mock.lastCall?.[0]).toMatchObject({ active, pendingModel: replacement });
  expect(row(replacement)?.state).toBe("待重启启用");
  select(embedding);
  await vi.waitFor(() => expect(vi.mocked(modelPanelScript).mock.lastCall?.[0].status).toBe("请选用支持文字对话的模型。"));
  expect(readModelSettings(dataDir).selected).toBe(replacement);
});

it("protects configured, pending and embedding models and only deletes after confirmation", async () => {
  const active = "qwen3.5:4b";
  const replacement = "qwen3.5:2b";
  const spare = "qwen2.5:1.5b";
  const embedding = "qwen3-embedding:0.6b";
  const names = new Set([active, replacement, spare, embedding]);
  const deleteModel = vi.fn((model: string) => names.delete(model));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/tags")) {
      return Response.json({ models: Array.from(names, name => ({ name, size: 900_000_000 })) });
    }
    const { model } = JSON.parse(init?.body as string) as { model: string };
    if (url.endsWith("/api/delete") && init?.method === "DELETE") {
      return new Response(null, { status: deleteModel(model) ? 200 : 404 });
    }
    return Response.json({ capabilities: model === embedding ? ["embedding"] : ["completion"] });
  }));
  const countActiveRuns = vi.fn().mockResolvedValue(1);
  const stack = {
    urls: { ollama: "http://127.0.0.1:11434" }, chatModel: active, managedOllamaStore: dataDir,
    capabilities: [{ id: "chat-model", available: true }], countActiveRuns,
  } as RunningStack;
  createWorkspaceModels({} as Parameters<typeof createWorkspaceModels>[0], stack, dataDir, false)();
  const panel = () => vi.mocked(modelPanelScript).mock.lastCall?.[0];
  const row = (name: string) => panel()?.installed.find(item => item.name === name);
  const navigate = (path: string) => browser.navigate?.({ preventDefault() {} }, `https://workspacex-models.invalid/${path}`);

  await vi.waitFor(() => expect(row(spare)?.secondaryAction?.label).toBe("删除模型"));
  navigate(`select/${encodeURIComponent(replacement)}`);
  await vi.waitFor(() => expect(panel()?.canRestart).toBe(true));
  for (const protectedModel of [active, replacement, embedding]) {
    expect(row(protectedModel)?.secondaryAction).toBeUndefined();
    navigate(`delete/${encodeURIComponent(protectedModel)}`);
    await vi.waitFor(() => expect(row(spare)?.secondaryAction).toBeDefined());
  }
  expect(browser.confirm).not.toHaveBeenCalled();
  expect(deleteModel).not.toHaveBeenCalled();

  browser.confirm.mockResolvedValueOnce({ response: 0 }).mockResolvedValueOnce({ response: 1 });
  navigate(`delete/${encodeURIComponent(spare)}`);
  await vi.waitFor(() => expect(row(spare)?.secondaryAction).toBeDefined());
  expect(deleteModel).not.toHaveBeenCalled();
  navigate(`delete/${encodeURIComponent(spare)}`);
  await vi.waitFor(() => expect(panel()?.canRestart).toBe(true));
  expect(deleteModel).toHaveBeenCalledOnce();
  expect(deleteModel).toHaveBeenCalledWith(spare);
  expect(row(spare)).toBeUndefined();

  navigate("restart");
  await vi.waitFor(() => expect(panel()?.canRestart).toBe(true));
  expect(panel()?.status).toBe("请等正在运行的任务结束后再重启。");
  expect(browser.relaunch).not.toHaveBeenCalled();
  countActiveRuns.mockResolvedValue(0);
  browser.confirm.mockResolvedValueOnce({ response: 1 });
  navigate("restart");
  await vi.waitFor(() => expect(browser.relaunch).toHaveBeenCalledOnce());
  expect(browser.quit).toHaveBeenCalledOnce();
  expect(readModelSettings(dataDir).selected).toBe(replacement);
  await vi.waitFor(() => expect(panel()?.canRestart).toBe(true));
});
