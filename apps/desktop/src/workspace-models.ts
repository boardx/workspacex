import { app, BrowserWindow, dialog } from "electron";
import { statfs } from "node:fs/promises";
import { totalmem } from "node:os";
import { humanImportBytes, importModels, planImport, pullModelWithProgress, type RunningStack } from "@repo/local-runtime";
import { isLocalModelReference, readModelSettings, saveModelSettings } from "./workspace-model-settings";
import { modelActionFromUrl, modelPage, modelPanelScript, type ModelPanelState } from "./workspace-model-view";

// Compatible entries from AIDT 13f7a2d, rust-server/src/models.rs.
const catalog = [
  { ref: "qwen2.5:1.5b", name: "Qwen2.5 1.5B", size: "约 986 MB", use: "快速问答" },
  { ref: "qwen3.5:2b", name: "Qwen3.5 2B", size: "约 2.7 GB", use: "轻量对话" },
  { ref: "qwen3.5:4b", name: "Qwen3.5 4B", size: "约 3.4 GB", use: "日常工作" },
  { ref: "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M", name: "Qwen3.5 9B · Q4_K_M", size: "约 6.6 GB", use: "更复杂的任务" },
  ...(process.platform === "darwin" && process.arch === "arm64"
    ? [{ ref: "qwen3.5:4b-mlx", name: "Qwen3.5 4B MLX", size: "约 4 GB", use: "Apple Silicon" }]
    : []),
];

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

export function createWorkspaceModels(parent: BrowserWindow, stack: RunningStack, dataDir: string) {
  const settings = readModelSettings(dataDir);
  const ollama = stack.urls.ollama;
  const store = stack.managedOllamaStore;
  let panel: BrowserWindow | null = null;
  let installed: InstalledModel[] | null = null;
  const memory = humanImportBytes(totalmem());
  let device = `内存 ${memory}`;
  let speechInput = "正在检查本机转写…";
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

  function render(): void {
    const selected = settings.selected;
    const active = installed?.some(({ name }) => name === stack.chatModel)
      ? stack.chatModel
      : installed === null ? "暂时无法读取已安装模型" : "当前配置的模型未安装";
    const pending = canRestart();
    const state: ModelPanelState = {
      device,
      active: pending ? `${active} · 已选择 ${selected}，重启后应用` : active,
      speechInput,
      status,
      canImport: store !== null && !busy,
      canRestart: pending && !busy,
      installed: (installed ?? []).map(({ name, size, capability }) => {
        const purpose = capability ? modelCapabilityText[capability] : "正在确认用途…";
        const state = name === stack.chatModel ? "当前配置" : name === selected ? "已选用" : humanImportBytes(size);
        return {
          name, detail: purpose ? `${purpose} · ${state}` : state,
          ...(capability !== "chat" || busy || name === selected || (name === stack.chatModel && !pending)
            ? {} : { action: { path: `select/${encodeURIComponent(name)}`, label: "选用" } }),
        };
      }),
      catalog: ollama ? catalog.map(({ ref, name, size, use }, index) => {
        const sizeAndUse = `${size} · ${use}`;
        if (installed?.some((model) => model.name === ref)) return { name, detail: `${sizeAndUse} · 已安装` };
        const phase = settings.transfers[ref];
        if (phase === "downloading" && download) {
          return { name, detail: `${sizeAndUse} · 下载中`, action: { path: "pause", label: "暂停" } };
        }
        const detail = phase === "paused" ? `${sizeAndUse} · 已暂停` : sizeAndUse;
        const label = phase === "paused" ? "继续下载" : phase === "failed" ? "重试下载" : "下载";
        return { name, detail, ...(busy ? {} : { action: { path: `download/${index}`, label } }) };
      }) : [],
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
    const hardwareCheck = statfs(dataDir).then(({ bavail, bsize }) => {
      device = `内存 ${memory} · 可用空间 ${humanImportBytes(bavail * bsize)}`;
    }).catch(() => undefined);
    const speechCheck = (async () => {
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
      } else if (action === "restart") {
        if (!canRestart()) return;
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
        const choice = catalog[Number(action.slice("download/".length))];
        if (!choice || installed?.some(({ name }) => name === choice.ref)) return;
        const resume = settings.transfers[choice.ref] === "paused";
        const result = await dialog.showMessageBox(window, {
          type: "question", title: "下载本机模型", message: `${choice.name} · ${choice.size}`,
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
      parent, width: 680, height: 760, minWidth: 520, minHeight: 480, show: false,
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
