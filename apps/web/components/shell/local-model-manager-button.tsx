"use client";

import * as React from "react";
import { CheckCircle2, Cpu, Download, Mic, RefreshCw, SlidersHorizontal, Sparkles, X } from "lucide-react";

interface HardwareModelRec {
  readonly id: string;
  readonly role: "chat" | "embedding" | "asr";
  readonly size: string;
  readonly reason_zh: string;
  readonly reason_en: string;
}

interface CoreModelsPayload {
  readonly ok?: boolean;
  readonly ollama_running?: boolean;
  readonly models?: readonly string[];
  readonly hardware?: {
    readonly chip: string;
    readonly ram_gb: number;
    readonly tier: string;
    readonly recommended_models?: readonly HardwareModelRec[];
  };
}

const DEFAULT_CATALOG: readonly HardwareModelRec[] = [
  { id: "qwen3.5:2b", role: "chat", size: "~1.4 GB", reason_zh: "8GB 轻薄本推荐 · 超轻量离线对话模型", reason_en: "8GB RAM · Ultra-light local chat" },
  { id: "qwen3.5:4b", role: "chat", size: "~2.5 GB", reason_zh: "16GB 主流配置推荐 · 均衡速度与质量", reason_en: "16GB RAM · Balanced speed & quality" },
  { id: "qwen3.5:9b", role: "chat", size: "~6.0 GB", reason_zh: "32GB+ 高配芯片推荐 · 接近云端推理能力", reason_en: "32GB+ RAM · Near-cloud reasoning" },
  { id: "qwen3-embedding:0.6b", role: "embedding", size: "~0.6 GB", reason_zh: "本地知识库、白板与文档语义检索必备", reason_en: "Required for local knowledge & search" },
  { id: "qwen3-asr-flash", role: "asr", size: "云端/本地混合", reason_zh: "对齐 AIDT 的实时语音转写与会议纪要模型", reason_en: "AIDT-aligned live voice transcription" },
];

const ACTIVE_MODEL_STORAGE_KEY = "wsx.localModel.active.v1";

export function LocalModelManagerButton(): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<"chat" | "embedding" | "asr">("chat");
  const [loading, setLoading] = React.useState(false);
  const [pullingId, setPullingId] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<CoreModelsPayload | null>(null);
  const [activeModel, setActiveModel] = React.useState<string>("qwen3.5:4b");
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ACTIVE_MODEL_STORAGE_KEY);
      if (saved) setActiveModel(saved);
    } catch { /* ignore */ }
  }, []);

  const fetchStatus = React.useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const resp = await fetch("/_core/models/status");
      if (resp.ok) {
        setStatus((await resp.json()) as CoreModelsPayload);
      } else {
        setStatus(null);
      }
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (open) void fetchStatus();
  }, [open, fetchStatus]);

  const handlePull = async (modelId: string) => {
    setPullingId(modelId);
    setNotice(`正在通过本机 Ollama 下载 ${modelId}，请稍候…`);
    try {
      const resp = await fetch("/_core/models/pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelId }),
      });
      if (resp.ok) {
        setNotice(`已成功安装 ${modelId}`);
        await fetchStatus();
      } else {
        setNotice(`安装 ${modelId} 失败，请确认本机已安装并运行 Ollama`);
      }
    } catch {
      setNotice("当前为纯浏览器云端环境，请在 WorkspaceX 桌面端中使用本机离线模型管理");
    } finally {
      setPullingId(null);
    }
  };

  const handleSelectActive = (modelId: string) => {
    setActiveModel(modelId);
    try { window.localStorage.setItem(ACTIVE_MODEL_STORAGE_KEY, modelId); } catch { /* ignore */ }
    setNotice(`已切换默认本地模型为 ${modelId}`);
  };

  const installed = status?.models ?? [];
  const hw = status?.hardware;
  const recommendedIds = new Set((hw?.recommended_models ?? []).map((m) => m.id));
  const items = DEFAULT_CATALOG.filter((m) => m.role === tab);

  return (
    <>
      <button
        type="button"
        data-testid="local-model-manager-btn"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SlidersHorizontal aria-hidden className="h-3 w-3 text-primary" />
        模型管理
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="本地与云端模型配置管理"
          data-testid="local-model-manager-dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-5 text-foreground shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-16 font-semibold text-foreground">WorkspaceX 模型配置与管理</h2>
                <p className="mt-0.5 text-12 text-muted-foreground">
                  参考 AIDT 分层模型管理：按本机芯片与内存自动推荐离线模型，支持一键下载与默认切换。
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭模型管理"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-12">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Cpu aria-hidden className="h-4 w-4 text-primary" />
                {hw
                  ? `本机配置：${hw.chip} · ${hw.ram_gb} GB 内存（${hw.tier === "high" ? "高配推荐 9B" : hw.tier === "standard" ? "标准推荐 4B" : "轻量推荐 2B"}）`
                  : "连接桌面端后自动识别本机芯片与内存（当前可使用云端模型）"}
              </span>
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchStatus()}
                className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors hover:bg-muted disabled:bg-disabled disabled:text-disabled-foreground"
              >
                <RefreshCw aria-hidden className={loading ? "h-3 w-3 animate-spin" : "h-3 w-3"} />
                刷新
              </button>
            </div>

            <div className="mt-3 flex items-center gap-1.5 border-b border-border pb-2">
              <button
                type="button"
                onClick={() => setTab("chat")}
                className={tab === "chat"
                  ? "inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-1 text-12 font-semibold text-primary-foreground"
                  : "inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-12 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"}
              >
                <Sparkles aria-hidden className="h-3.5 w-3.5" />
                文本对话 (LLM)
              </button>
              <button
                type="button"
                onClick={() => setTab("embedding")}
                className={tab === "embedding"
                  ? "inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-1 text-12 font-semibold text-primary-foreground"
                  : "inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-12 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"}
              >
                <Cpu aria-hidden className="h-3.5 w-3.5" />
                知识库向量 (Embedding)
              </button>
              <button
                type="button"
                onClick={() => setTab("asr")}
                className={tab === "asr"
                  ? "inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-1 text-12 font-semibold text-primary-foreground"
                  : "inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-12 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"}
              >
                <Mic aria-hidden className="h-3.5 w-3.5" />
                语音转写 (ASR)
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {items.map((item) => {
                const isInstalled = item.role === "asr" || installed.some((m) => m === item.id || m.startsWith(item.id));
                const isRec = recommendedIds.has(item.id);
                const isActive = activeModel === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-13 font-semibold text-foreground">{item.id}</span>
                        <span className="text-11 text-muted-foreground">({item.size})</span>
                        {isRec && (
                          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-10 font-semibold text-primary">
                            本机推荐
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-11 text-muted-foreground">{item.reason_zh}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isInstalled ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-11 font-semibold text-primary">
                            <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
                            已就绪
                          </span>
                          {item.role === "chat" && (
                            <button
                              type="button"
                              onClick={() => handleSelectActive(item.id)}
                              className={isActive
                                ? "rounded-control bg-primary px-2 py-1 text-11 font-semibold text-primary-foreground"
                                : "rounded-control border border-border bg-card px-2 py-1 text-11 font-medium text-foreground transition-colors hover:bg-muted"}
                            >
                              {isActive ? "当前默认" : "设为默认"}
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={pullingId !== null}
                          onClick={() => void handlePull(item.id)}
                          className="inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-1 text-11 font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-disabled disabled:text-disabled-foreground"
                        >
                          <Download aria-hidden className="h-3 w-3" />
                          {pullingId === item.id ? "下载中…" : "一键安装"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {notice && (
              <p role="status" className="mt-3 text-11 text-muted-foreground">
                {notice}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
