import { app, BrowserWindow, dialog } from "electron";
import { statfs } from "node:fs/promises";
import { availableParallelism, cpus, totalmem } from "node:os";
import { dirname } from "node:path";
import { humanImportBytes, importModels, planImport, pullModelWithProgress, type RunningStack } from "@repo/local-runtime";
import { isLocalModelReference, readModelSettings, saveModelSettings } from "./workspace-model-settings";
import { recommendLocalModels, type LocalModelFit } from "./workspace-model-recommendations";
import { modelActionFromUrl, modelPage, modelPanelScript, type ModelPanelState, type ModelRow } from "./workspace-model-view";

function downloadSize(bytes: number): string {
  return bytes < 1e9 ? `约 ${Math.round(bytes / 1e6)} MB` : `约 ${Math.round(bytes / 1e8) / 10} GB`;
}

type ModelCapability = "chat" | "embedding" | "other" | "unknown";

interface ModelTag {
  name: string;
  size: number;
  remote_host?: string;
  remote_model?: string;
}

interface InstalledModel extends ModelTag {
  capability?: ModelCapability;
}

async function readModelCapability(ollama: string, ref: string, refreshSignal?: AbortSignal): Promise<ModelCapability> {
  const timeout = AbortSignal.timeout(6000);
  try {
    const response = await fetch(`${ollama}/api/show`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: ref }),
      redirect: "error", signal: refreshSignal ? AbortSignal.any([refreshSignal, timeout]) : timeout,
    });
    if (!response.ok) return "unknown";
    const detail = await response.json() as { capabilities?: unknown } | null;
    if (!Array.isArray(detail?.capabilities)) return "unknown";
    if (detail.capabilities.includes("completion")) return "chat";
    return detail.capabilities.includes("embedding") ? "embedding" : "other";
  } catch {
    return "unknown";
  }
}

const modelCapabilityText: Record<ModelCapability, string> = {
  chat: "",
  embedding: "向量模型 · 用于语义检索",
  other: "不支持文字对话",
  unknown: "用途暂未确认",
};

function modelPurpose(capability: ModelCapability | undefined): string {
  return capability ? modelCapabilityText[capability] : "正在确认用途…";
}

export type SpeechEngineStatus = boolean | { available: boolean; label?: string };

export async function readFreeDiskBytes(store: string): Promise<number | null> {
  let current = store;
  for (let depth = 0; depth < 8; depth += 1) {
    try {
      const { bavail, bsize } = await statfs(current);
      if (Number.isFinite(bavail) && Number.isFinite(bsize) && bavail >= 0 && bsize > 0) {
        return bavail * bsize;
      }
      return null;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code !== "ENOENT") return null;
      const parent = dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
  return null;
}

export interface WorkspaceModelsOptions {
  readonly strictOffline?: boolean;
}

export function createWorkspaceModels(
  parent: BrowserWindow,
  stack: RunningStack,
  dataDir: string,
  speechEngine: SpeechEngineStatus,
  options?: WorkspaceModelsOptions,
) {
  const strictOffline = options?.strictOffline ?? false;
  const settings = readModelSettings(dataDir);
  const ollama = stack.urls.ollama;
  const store = stack.managedOllamaStore;
  const speechEngineAvailable = typeof speechEngine === "boolean" ? speechEngine : speechEngine.available;
  const speechEngineLabel = typeof speechEngine === "boolean" ? "Qwen3-TTS" : (speechEngine.label ?? "Qwen3-TTS");
  let panel: BrowserWindow | null = null;
  let installed: InstalledModel[] | null = null;
  const memoryBytes = totalmem();
  const cpu = cpus()[0]?.model.trim() || process.arch;
  const memory = humanImportBytes(memoryBytes);
  const platform = process.platform === "darwin" ? "macOS" : process.platform === "win32" ? "Windows" : process.platform;
  const chatAvailable = stack.capabilities.some(({ id, available }) => id === "chat-model" && available);
  let freeDiskBytes: number | null = null;
  let speechInput = "正在检查本机转写…";
  let transcriptionAvailable = false;
  let status = "";
  let busy = false;
  let download: AbortController | null = null;
  let inventory: AbortController | null = null;

  function display(script: string): void {
    if (panel && !panel.isDestroyed()) void panel.webContents.executeJavaScript(script).catch(() => undefined);
  }

  function report(message: string): void {
    status = message;
    display(`document.getElementById("status").textContent = ${JSON.stringify(message)}`);
  }

  function canRestart(): boolean {
    return settings.selected !== stack.chatModel
      && (installed?.some(({ name, capability }) => name === settings.selected && capability === "chat") ?? false);
  }

  function canDelete(ref: string): boolean {
    return Boolean(store && ref !== stack.chatModel && ref !== settings.selected
      && installed?.some(({ name, capability }) => name === ref && capability === "chat"));
  }

  function installedActions(ref: string, capability: ModelCapability | undefined): Pick<ModelRow, "state" | "active" | "action" | "secondaryAction"> {
    const current = ref === stack.chatModel;
    const pending = !current && ref === settings.selected && capability === "chat";
    const active = current && chatAvailable && capability === "chat";
    const selectable = capability === "chat" && !busy && (current ? canRestart() : !pending);
    return {
      state: active ? "当前使用中" : current ? "当前配置" : pending ? "待重启启用" : "已安装",
      active,
      ...(selectable ? { action: { path: `select/${encodeURIComponent(ref)}`, label: current ? "保留当前模型" : "设为当前模型" } } : {}),
      ...(!busy && canDelete(ref) ? { secondaryAction: { path: `delete/${encodeURIComponent(ref)}`, label: "删除模型" } } : {}),
    };
  }

  function inventoryPending(): boolean {
    return installed === null || installed.some(({ capability }) => capability === undefined);
  }

  function recommendations() {
    const models = installed ?? [];
    return recommendLocalModels({
      platform: process.platform, arch: process.arch, memoryBytes, freeDiskBytes,
      installedRefs: new Set(models.map(({ name }) => name)),
      inventoryPending: inventoryPending(),
      unconfirmedInstalledRefs: new Set(models.filter(({ capability }) => capability !== "chat").map(({ name }) => name)),
    });
  }

  function catalogRow({ model, fit, installed: isInstalled, index, minimumMemoryGiB, recommendedDiskBytes }: LocalModelFit): ModelRow {
    const { ref, name, use } = model;
    const sizeAndUse = `${downloadSize(model.downloadBytes)} · ${use}`;
    const capacityNote = fit === "memory" ? `建议 ${minimumMemoryGiB} GB 内存`
      : fit === "disk" ? `建议预留 ${humanImportBytes(recommendedDiskBytes)}` : "";
    const detail = [sizeAndUse, capacityNote].filter(Boolean).join(" · ");
    if (isInstalled) {
      const capability = installed?.find(({ name: installedRef }) => installedRef === ref)?.capability;
      return { name, detail: [detail, modelPurpose(capability)].filter(Boolean).join(" · "), ...installedActions(ref, capability) };
    }
    if (strictOffline) {
      return { name, detail, state: "未安装（离线可导入）" };
    }
    const phase = settings.transfers[ref];
    if (phase === "downloading" && download) {
      return { name, detail, state: "下载中", action: { path: "pause", label: "暂停" } };
    }
    const label = phase === "paused" ? "继续下载" : phase === "failed" ? "重试下载" : "下载";
    return { name, detail, state: phase === "paused" ? "已暂停" : phase === "failed" ? "下载失败" : "未安装",
      ...(busy ? {} : { action: { path: `download/${index}`, label } }) };
  }

  function render(): void {
    const selected = settings.selected;
    const active = installed?.some(({ name }) => name === stack.chatModel)
      ? stack.chatModel
      : installed === null ? "暂时无法读取已安装模型" : "当前配置的模型未安装";
    const pending = canRestart();
    const { recommended, models, tightStorage } = recommendations();
    const recommendationNote = !ollama ? "本机 Ollama 就绪后可以下载。"
      : inventoryPending() ? (installed === null && status ? "暂时无法确认已安装模型，请刷新重试。" : "正在检查已安装模型及其用途…")
      : recommended?.installed ? "这款模型适合这台电脑，可从下方状态查看是否已启用。"
      : strictOffline ? "当前处于严格离线模式，不联网下载模型。请点击下方「导入离线模型包」从本机目录导入。"
        : recommended && freeDiskBytes !== null
          ? (tightStorage
            ? `当前模型盘空间较紧，优先推荐更轻量的模型以适配 ${memory} 内存。下载后模型盘预计剩余 ${humanImportBytes(freeDiskBytes - recommended.model.downloadBytes)}。`
            : `适合 ${memory} 内存。下载后模型盘预计剩余 ${humanImportBytes(freeDiskBytes - recommended.model.downloadBytes)}。`)
          : freeDiskBytes === null ? "暂时无法确认模型盘空间。下载前请检查对应磁盘，并参考下方内存与空间建议。"
            : tightStorage ? "模型盘可用空间偏紧，暂不推荐直接下载。请查看下方列表里的空间建议或先释放磁盘空间。"
              : "本机内存偏紧，暂不推荐直接下载。请查看下方列表里的内存建议。";
    const disk = freeDiskBytes === null ? "模型盘空间未知" : `模型盘剩余 ${humanImportBytes(freeDiskBytes)}`;
    const speechOutput = speechEngineAvailable
      ? `可用 · ${speechEngineLabel} 本机语音播报`
      : "本机语音播报引擎未安装";
    const missingVoiceParts = [
      ...(!transcriptionAvailable ? ["本机转写"] : []),
      ...(!chatAvailable ? ["聊天模型"] : []),
      ...(!speechEngineAvailable ? ["语音播报引擎"] : []),
    ];
    const voiceDialogue = missingVoiceParts.length === 0
      ? `可用 · 本机离线识别、对话与 ${speechEngineLabel} 语音播报`
      : `需要${missingVoiceParts.join("、")}`;
    const state: ModelPanelState = {
      device: `${platform} · ${cpu} · ${availableParallelism()} 个可用逻辑核心 · 内存 ${memory} · ${disk}`,
      active,
      speechInput,
      speechOutput,
      voiceDialogue,
      status,
      canImport: store !== null && !busy,
      canRestart: pending && !busy,
      pendingModel: pending ? selected ?? undefined : undefined,
      installed: (installed ?? []).map(({ name, size, capability }) => {
        return {
          name, detail: [modelPurpose(capability), humanImportBytes(size)].filter(Boolean).join(" · "),
          ...installedActions(name, capability),
        };
      }),
      recommendationNote,
      recommended: ollama && recommended ? [catalogRow(recommended)] : [],
      catalog: ollama ? models.filter(row => row !== recommended).map(catalogRow) : [],
    };
    display(modelPanelScript(state));
  }

  async function refreshInventory(): Promise<void> {
    inventory?.abort();
    const controller = new AbortController();
    inventory = controller;
    const { signal } = controller;
    try {
      if (!ollama) throw new Error("Missing Ollama");
      const response = await fetch(`${ollama}/api/tags`, {
        redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      });
      if (!response.ok) throw new Error("Ollama unavailable");
      const body = await response.json() as { models?: ModelTag[] } | null;
      if (signal.aborted) return;
      const models: InstalledModel[] = Array.isArray(body?.models) ? body.models.filter((item) =>
        isLocalModelReference(item?.name) && Number.isFinite(item.size) && item.size > 0
          && !item.remote_host && !item.remote_model) : [];
      installed = models;
      render();
      const pending = models.values();
      await Promise.all(Array.from({ length: Math.min(models.length, 4) }, async () => {
        for (const item of pending) {
          if (signal.aborted) return;
          item.capability = await readModelCapability(ollama, item.name, signal);
        }
      }));
    } catch {
      if (signal.aborted) return;
      installed = null;
      if (!status) status = "暂时连不上本机 Ollama。";
    }
  }

  async function refresh(): Promise<void> {
    const hardwareCheck = store ? readFreeDiskBytes(store).then((bytes) => {
      freeDiskBytes = bytes;
    }) : Promise.resolve();
    const speechCheck = (async () => {
      transcriptionAvailable = false;
      if (!stack.urls.asr) {
        speechInput = "本机转写模型未安装";
        return;
      }
      try {
        const healthUrl = new URL("/healthz", stack.urls.asr);
        healthUrl.protocol = "http:";
        const response = await fetch(healthUrl, { redirect: "error", signal: AbortSignal.timeout(3000) });
        const health: unknown = response.ok ? await response.json() : null;
        if (typeof health === "object" && health !== null && "ok" in health && health.ok === true) {
          transcriptionAvailable = true;
          speechInput = "可用 · Zipformer 本机转写";
          return;
        }
      } catch { /* The gateway may still be starting. Refresh can check it again. */ }
      speechInput = "本机转写服务暂未就绪";
    })();
    await Promise.all([hardwareCheck, speechCheck, refreshInventory()]);
    render();
  }

  async function act(window: BrowserWindow, action: string): Promise<void> {
    if (action === "pause") { download?.abort(); return; }
    if (busy || !ollama) return;
    if (action === "refresh") { status = ""; await refresh(); return; }

    busy = true;
    render();
    try {
      if (action.startsWith("select/")) {
        const ref = decodeURIComponent(action.slice("select/".length));
        if (!isLocalModelReference(ref) || !installed?.some(({ name }) => name === ref)) return;
        const capability = await readModelCapability(ollama, ref);
        if (capability !== "chat") {
          report(capability === "unknown" ? "暂时无法确认模型是否支持文字对话。" : "请选用支持文字对话的模型。");
          return;
        }
        saveModelSettings(dataDir, { ...settings, selected: ref });
        settings.selected = ref;
        report(ref === stack.chatModel ? `已保留 ${ref}。` : `已选择 ${ref}，重启后生效。`);
      } else if (action.startsWith("delete/")) {
        const ref = decodeURIComponent(action.slice("delete/".length));
        if (!isLocalModelReference(ref) || !canDelete(ref)) return;
        const result = await dialog.showMessageBox(window, {
          type: "warning", title: "删除本机模型", message: `删除 ${ref}？`,
          detail: "再次使用时需要重新下载或导入。", buttons: ["取消", "删除"], defaultId: 0, cancelId: 0,
        });
        if (result.response !== 1 || !canDelete(ref)) return;
        if (await readModelCapability(ollama, ref) !== "chat") {
          report("暂时无法确认模型用途，请刷新后重试。");
          return;
        }
        const response = await fetch(`${ollama}/api/delete`, {
          method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: ref }),
          redirect: "error", signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error("Ollama rejected deletion");
        report(`已删除 ${ref}。`);
      } else if (action === "restart") {
        if (!canRestart() || !settings.selected) return;
        if (await readModelCapability(ollama, settings.selected) !== "chat") {
          report("所选模型暂不可用，请刷新后重新选择。");
          return;
        }
        if (await stack.countActiveRuns() !== 0) {
          report("请等正在运行的任务结束后再重启。");
          return;
        }
        const result = await dialog.showMessageBox(window, {
          type: "question", title: "应用所选模型", message: "重启 WorkspaceX？",
          detail: "请先保存正在编辑的内容。", buttons: ["取消", "重启"], defaultId: 0, cancelId: 0,
        });
        if (result.response === 1) { app.relaunch(); app.quit(); }
      } else if (action === "import" && store) {
        const result = await dialog.showOpenDialog(window, {
          title: "选择包含 manifests 和 blobs 的 Ollama 模型包", properties: ["openDirectory"],
        });
        if (result.canceled || !result.filePaths[0]) return;
        const source = result.filePaths[0];
        const plan = planImport(source, store);
        if (!plan.models.length) { report("这个目录没有可导入的新模型。"); return; }
        const confirm = await dialog.showMessageBox(window, {
          type: "question", title: "导入本机模型", message: plan.models.join("、"),
          detail: `将校验 ${humanImportBytes(plan.bytesTotal)} 模型文件并导入本机模型库。`,
          buttons: ["取消", "导入"], defaultId: 0, cancelId: 0,
        });
        if (confirm.response !== 1) return;
        report("正在校验模型文件…");
        const imported = await importModels(source, store, {
          onProgress: ({ bytesDone, bytesTotal }) => report(`正在导入 ${humanImportBytes(bytesDone)} / ${humanImportBytes(bytesTotal)}`),
        });
        report(`已导入 ${imported.imported.join("、")}。`);
      } else if (/^download\/[0-9]+$/.test(action)) {
        if (strictOffline) {
          report("当前处于严格离线模式，已禁止联网拉取模型，请点击「导入离线模型包」。");
          return;
        }
        const entry = recommendations().models.find(row => row.index === Number(action.slice("download/".length)));
        const choice = entry?.model;
        if (!choice || installed?.some(({ name }) => name === choice.ref)) return;
        const resume = settings.transfers[choice.ref] === "paused";
        const result = await dialog.showMessageBox(window, {
          type: "question", title: "下载本机模型", message: `${choice.name} · ${downloadSize(choice.downloadBytes)}`,
          detail: "联网下载完成后可离线使用。",
          buttons: ["取消", resume ? "继续下载" : "下载"], defaultId: 0, cancelId: 0,
        });
        if (result.response !== 1) return;
        download = new AbortController();
        const { signal } = download;
        settings.transfers[choice.ref] = "downloading";
        saveModelSettings(dataDir, settings);
        report(`正在连接 ${choice.name}…`);
        render();
        const pulled = await pullModelWithProgress(ollama, choice.ref, report,
          (url, init) => fetch(url, { ...init, signal, redirect: "error" }));
        if (pulled.ok) delete settings.transfers[choice.ref];
        else settings.transfers[choice.ref] = signal.aborted ? "paused" : "failed";
        saveModelSettings(dataDir, settings);
        report(pulled.ok ? `已下载 ${choice.name}。` : signal.aborted ? "已暂停，可以继续下载。" : "下载失败，可以重试。");
      }
    } catch {
      report("模型操作失败。请检查本机 Ollama、模型包和可用磁盘空间。");
    } finally {
      await refresh();
      busy = false;
      download = null;
      render();
    }
  }

  return () => {
    if (panel && !panel.isDestroyed()) { panel.focus(); return; }
    const window = new BrowserWindow({
      parent, width: 860, height: 780, minWidth: 480, minHeight: 480, show: false,
      title: "本机模型 · WorkspaceX",
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, partition: "workspace-models" },
    });
    panel = window;
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event, destination) => {
      event.preventDefault();
      if (window.webContents.getURL() !== modelPage) return;
      const action = modelActionFromUrl(destination);
      if (action) void act(window, action);
    });
    window.once("closed", () => {
      panel = null;
      download?.abort();
      inventory?.abort();
    });
    window.once("ready-to-show", () => window.show());
    void window.loadURL(modelPage).then(refresh).catch(() => window.destroy());
  };
}
