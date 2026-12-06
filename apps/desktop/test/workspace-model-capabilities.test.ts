import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type RunningStack } from "@repo/local-runtime";
import { afterEach, expect, it, vi } from "vitest";
import { createWorkspaceModels } from "../src/workspace-models";
import { readModelSettings } from "../src/workspace-model-settings";
import { modelPanelScript } from "../src/workspace-model-view";

const browser = vi.hoisted(() => ({
  navigate: undefined as ((event: { preventDefault(): void }, destination: string) => void) | undefined,
  url: "",
}));

vi.mock("electron", () => ({
  app: {},
  dialog: {},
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

const dataDir = mkdtempSync(join(tmpdir(), "wsx-model-capabilities-"));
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
  const stack = { urls: { ollama: "http://127.0.0.1:11434" }, chatModel: active, managedOllamaStore: null } as RunningStack;
  createWorkspaceModels({} as Parameters<typeof createWorkspaceModels>[0], stack, dataDir, true)();
  const rows = () => vi.mocked(modelPanelScript).mock.lastCall?.[0].installed ?? [];
  const row = (name: string) => rows().find(item => item.name === name);
  const select = (name: string) => browser.navigate?.(
    { preventDefault() {} }, `https://workspacex-models.invalid/select/${encodeURIComponent(name)}`,
  );

  await vi.waitFor(() => expect(row(replacement)?.action?.label).toBe("选用"));
  expect(row(embedding)?.detail).toContain("语义检索");
  expect(row(embedding)?.action).toBeUndefined();
  expect(row(unavailable)?.action).toBeUndefined();

  select(replacement);
  await vi.waitFor(() => expect(readModelSettings(dataDir).selected).toBe(replacement));
  await vi.waitFor(() => expect(vi.mocked(modelPanelScript).mock.lastCall?.[0].canRestart).toBe(true));
  select(embedding);
  await vi.waitFor(() => expect(vi.mocked(modelPanelScript).mock.lastCall?.[0].status).toBe("请选用支持文字对话的模型。"));
  expect(readModelSettings(dataDir).selected).toBe(replacement);
});
