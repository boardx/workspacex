import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type RunningStack } from "@repo/local-runtime";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localSpeechEngine, localSpeechEngineInfo } from "../src/workspace-local-speech";
import { createWorkspaceModels, readFreeDiskBytes } from "../src/workspace-models";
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

it("shows bundled transcription and speech engine availability independently of chat model readiness", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith("/healthz")) return Response.json({ ok: true });
    if (url.endsWith("/api/tags")) return Response.json({ models: [] });
    return new Response(null, { status: 404 });
  }));
  const stackNoChat = {
    urls: { ollama: "http://127.0.0.1:11434", asr: "ws://127.0.0.1:8765" },
    chatModel: "qwen3.5:4b",
    managedOllamaStore: null,
    capabilities: [{ id: "chat-model", available: false }],
  } as RunningStack;
  createWorkspaceModels({} as Parameters<typeof createWorkspaceModels>[0], stackNoChat, dataDir, {
    available: true,
    label: "Qwen3-TTS",
  })();
  const panel = () => vi.mocked(modelPanelScript).mock.lastCall?.[0];

  await vi.waitFor(() => expect(panel()?.speechInput).toBe("可用 · Zipformer 本机转写"));
  expect(panel()?.speechOutput).toBe("可用 · Qwen3-TTS 本机语音播报");
  expect(panel()?.voiceDialogue).toBe("需要聊天模型");
  expect(panel()?.recommended).toEqual([]);
  expect(panel()?.recommendationNote).toContain("暂时无法确认模型盘空间");

  const stackAllReady = {
    urls: { ollama: "http://127.0.0.1:11434", asr: "ws://127.0.0.1:8765" },
    chatModel: "qwen3.5:4b",
    managedOllamaStore: null,
    capabilities: [{ id: "chat-model", available: true }],
  } as RunningStack;
  createWorkspaceModels({} as Parameters<typeof createWorkspaceModels>[0], stackAllReady, dataDir, {
    available: true,
    label: "Qwen3-TTS",
  })();
  await vi.waitFor(() => expect(panel()?.voiceDialogue).toBe("可用 · 本机离线识别、对话与 Qwen3-TTS 语音播报"));

  const stackNone = {
    urls: { ollama: "http://127.0.0.1:11434", asr: null },
    chatModel: "qwen3.5:4b",
    managedOllamaStore: null,
    capabilities: [{ id: "chat-model", available: false }],
  } as RunningStack;
  createWorkspaceModels({} as Parameters<typeof createWorkspaceModels>[0], stackNone, dataDir, {
    available: false,
  })();
  await vi.waitFor(() => expect(panel()?.speechInput).toBe("本机转写模型未安装"));
  expect(panel()?.speechOutput).toBe("本机语音播报引擎未安装");
  expect(panel()?.voiceDialogue).toBe("需要本机转写、聊天模型、语音播报引擎");
});

it("resolves free disk space from the parent directory when the managed model store does not exist yet", async () => {
  const nonexistentStore = join(dataDir, "models", "nested-store");
  const freeBytes = await readFreeDiskBytes(nonexistentStore);
  expect(freeBytes).not.toBeNull();
  expect(freeBytes!).toBeGreaterThan(0);
});

it("surfaces one recommended model in the panel and completes download confirmation and selection", async () => {
  const installedTags: { name: string; size: number }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/tags")) return Response.json({ models: installedTags });
    if (url.endsWith("/api/show")) return Response.json({ capabilities: ["completion"] });
    if (url.endsWith("/api/pull")) {
      const parsed = JSON.parse(init?.body as string) as { model?: string; name?: string };
      const tag = parsed.model ?? parsed.name ?? "qwen3.5:4b";
      installedTags.push({ name: tag, size: 3_400_000_000 });
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ status: "success" })}\n`));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }
    return new Response(null, { status: 404 });
  }));
  const stack = {
    urls: { ollama: "http://127.0.0.1:11434", asr: null },
    chatModel: "qwen3.5:4b",
    managedOllamaStore: join(dataDir, "models"),
    capabilities: [{ id: "chat-model", available: false }],
  } as RunningStack;
  createWorkspaceModels({} as Parameters<typeof createWorkspaceModels>[0], stack, dataDir, { available: true })();
  const panel = () => vi.mocked(modelPanelScript).mock.lastCall?.[0];
  const navigate = (path: string) => browser.navigate?.({ preventDefault() {} }, `https://workspacex-models.invalid/${path}`);

  await vi.waitFor(() => expect(panel()?.recommended).toHaveLength(1));
  const rec = panel()!.recommended[0]!;
  expect(rec.action?.path).toMatch(/^download\/[0-9]+$/);
  expect(panel()!.catalog.some(item => item.name === rec.name)).toBe(false);

  browser.confirm.mockResolvedValueOnce({ response: 1 });
  navigate(rec.action!.path);
  await vi.waitFor(() => expect(panel()?.installed).toHaveLength(1));
  expect(browser.confirm).toHaveBeenCalledOnce();
  expect(panel()?.status).toContain("已下载");
});

it("detects bundled Qwen3-TTS speech engine metadata", () => {
  expect(localSpeechEngineInfo(dataDir)).toBeNull();
  expect(localSpeechEngine(dataDir)).toBeNull();
  const root = join(dataDir, "speech-output");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, process.platform === "win32" ? "speech.exe" : "speech"), "");
  writeFileSync(join(root, "model.gguf"), "");
  expect(localSpeechEngineInfo(dataDir)).toEqual({ root, label: "Qwen3-TTS" });
  expect(localSpeechEngine(dataDir)).toBe(root);
});
