"use client";

import * as React from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  KeyRound,
  Lock,
  Mic,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Image as ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MODEL_CAPABILITY_SLOT_META,
  MODEL_COST_TIER_BADGES,
  MODEL_POLICY_PRESETS,
  MULTIMODAL_MODEL_CATALOG,
  applyPolicyUpdateLocally,
  createDefaultPolicyForPreset,
  fetchCoreModelsStatus,
  fetchCorePullStatus,
  loadModelRoutingPolicy,
  normalizeCorePullProgress,
  pauseCoreModelPull,
  pullCoreModel,
  readCachedModelRoutingPolicy,
  saveModelRoutingPolicy,
  type CoreModelPullProgress,
  type CoreModelsStatusPayload,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
  type MultimodalCategory,
} from "@/lib/model-routing-policy";

const SLOT_IDS: readonly ModelCapabilitySlotId[] = [
  "chat.fast",
  "chat.reasoning",
  "audio.asr",
  "embedding",
  "vision.ocr",
  "image.generate",
];

const SLOT_MODEL_SUGGESTIONS: Readonly<Record<ModelCapabilitySlotId, readonly string[]>> = {
  "chat.fast": ["qwen3.5:4b", "qwen3.8-flash", "deepseek-v4.1-flash", "gpt-6-luna", "claude-haiku-5-5", "gemini-3.8-flash"],
  "chat.reasoning": ["qwen3.5:4b", "qwen4-max", "qwen3.8-max", "deepseek-v4-pro", "claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "gpt-6.3-astra", "gpt-6.2-sol", "gemini-4-carbon"],
  "audio.asr": ["qwen3-asr-0.6b-int8", "qwen3-asr-flash", "gpt-4o-transcribe"],
  embedding: ["qwen3-embedding:0.6b", "text-embedding-v4", "text-embedding-3-large"],
  "vision.ocr": ["pp-ocrv5-mobile", "qwen3.5:4b", "qwen3-omni-flash", "gpt-6.1-terra", "claude-sonnet-5-5", "gemini-4-carbon"],
  "image.generate": ["flux2-klein-4b", "qwen-image-3.0-pro", "gpt-image-2.6", "nano-banana-3"],
};

function costBadgeClass(tier: ModelCostTier): string {
  if (tier === "free") {
    return "bg-success-tint text-success-tint-foreground border-success-tint-foreground/20";
  }
  if (tier === "standard") {
    return "bg-ai-tint text-ai-tint-foreground border-ai-tint-foreground/20";
  }
  return "bg-warning-tint text-warning-tint-foreground border-warning-tint-foreground/20";
}

function inferCostTier(target: "local" | "cloud" | "private", modelId: string, preset: ModelPolicyPreset): ModelCostTier {
  if (target === "local") return "free";
  const lower = modelId.toLowerCase();
  if (
    lower.includes("claude") ||
    lower.includes("gpt-6") ||
    lower.includes("gpt-image") ||
    lower.includes("gemini-4") ||
    lower.includes("nano-banana") ||
    preset === "hybrid-flagship"
  ) {
    return "flagship";
  }
  return "standard";
}

function slotTestIdSuffix(slotId: ModelCapabilitySlotId): string {
  return slotId.replace(".", "-");
}

function modelTestIdSuffix(modelId: string): string {
  return modelId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export interface ModelRoutingPolicyPanelProps {
  readonly baseUrl?: string;
  readonly initialTab?: "policy" | "models";
  readonly onPolicySaved?: (policy: ModelRoutingPolicy) => void;
}

export function ModelRoutingPolicyPanel({
  baseUrl,
  initialTab = "policy",
  onPolicySaved,
}: ModelRoutingPolicyPanelProps): React.ReactElement {
  const [activeTab, setActiveTab] = React.useState<"policy" | "models">(initialTab);
  const [policy, setPolicy] = React.useState<ModelRoutingPolicy>(() =>
    readCachedModelRoutingPolicy(),
  );
  const [loadingPolicy, setLoadingPolicy] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [saveNotice, setSaveNotice] = React.useState<string | null>(null);

  // BYOK plaintext key is held strictly in transient component state while typing, never pre-populated from storage/GET.
  const [byokApiKeyInput, setByokApiKeyInput] = React.useState("");
  const [clearByokKey, setClearByokKey] = React.useState(false);

  // Multimodal local model catalog state
  const [catalogCategory, setCatalogCategory] = React.useState<"all" | MultimodalCategory>("all");
  const [modelsStatus, setModelsStatus] = React.useState<CoreModelsStatusPayload | null>(null);
  const [pullProgress, setPullProgress] = React.useState<Record<string, CoreModelPullProgress>>({});
  const [loadingModels, setLoadingModels] = React.useState(false);
  const [startingOllama, setStartingOllama] = React.useState(false);
  const [modelNotice, setModelNotice] = React.useState<string | null>(null);

  const refreshPolicy = React.useCallback(async () => {
    setLoadingPolicy(true);
    try {
      const loaded = await loadModelRoutingPolicy({ baseUrl });
      setPolicy(loaded);
    } finally {
      setLoadingPolicy(false);
    }
  }, [baseUrl]);

  const refreshModels = React.useCallback(async () => {
    setLoadingModels(true);
    try {
      const [statusPayload, pullMap] = await Promise.all([
        fetchCoreModelsStatus({ baseUrl }),
        fetchCorePullStatus({ baseUrl }),
      ]);
      setModelsStatus(statusPayload);
      const statusPulls = statusPayload?.pulls
        ? Object.fromEntries(
            Object.entries(statusPayload.pulls).map(([key, val]) => [
              key,
              normalizeCorePullProgress(val ?? {}, key),
            ]),
          )
        : {};
      setPullProgress({ ...statusPulls, ...pullMap });
    } finally {
      setLoadingModels(false);
    }
  }, [baseUrl]);

  React.useEffect(() => {
    void refreshPolicy();
    void refreshModels();
  }, [refreshPolicy, refreshModels]);

  // Poll active pull status when any model is downloading
  const hasActiveDownload = React.useMemo(
    () => Object.values(pullProgress).some((p) => p.status === "downloading"),
    [pullProgress],
  );
  React.useEffect(() => {
    if (!hasActiveDownload) return;
    const timer = window.setInterval(() => {
      void fetchCorePullStatus({ baseUrl }).then((map) => setPullProgress(map));
    }, 1500);
    return () => window.clearInterval(timer);
  }, [baseUrl, hasActiveDownload]);

  const handleSelectPreset = (preset: ModelPolicyPreset) => {
    setSaveNotice(null);
    setPolicy((prev) => applyPolicyUpdateLocally(prev, { preset }));
  };

  const handleUpdateSlot = (
    slotId: ModelCapabilitySlotId,
    patch: { target?: "local" | "cloud" | "private"; modelId?: string },
  ) => {
    setSaveNotice(null);
    setPolicy((prev) => {
      const currentSlot = prev.slots[slotId];
      const nextPreset: ModelPolicyPreset =
        prev.preset === "local-only" && patch.target && patch.target !== "local"
          ? "custom"
          : prev.preset;
      const nextTarget =
        nextPreset === "local-only" ? "local" : (patch.target ?? currentSlot.target);
      const nextModel = patch.modelId ?? currentSlot.modelId;
      const nextCostTier = inferCostTier(nextTarget, nextModel, nextPreset);
      const updatedSlot = {
        ...currentSlot,
        target: nextTarget,
        modelId: nextModel,
        costTier: nextCostTier,
        costBadge: MODEL_COST_TIER_BADGES[nextCostTier],
      };
      return applyPolicyUpdateLocally(prev, {
        preset: nextPreset,
        slots:
          nextPreset !== prev.preset
            ? {
                ...prev.slots,
                [slotId]: updatedSlot,
              }
            : {
                [slotId]: updatedSlot,
              },
      });
    });
  };

  const handleSavePolicy = async () => {
    setSaving(true);
    setSaveNotice(null);
    try {
      const res = await saveModelRoutingPolicy(
        {
          preset: policy.preset,
          slots: policy.slots,
          byok: {
            enabled: policy.byok.enabled,
            provider: policy.byok.provider,
            endpoint: policy.byok.endpoint ?? null,
            model: policy.byok.model ?? null,
            ...(byokApiKeyInput.trim() ? { apiKey: byokApiKeyInput.trim() } : {}),
            ...(clearByokKey ? { clearApiKey: true } : {}),
          },
          budget: {
            limitTokens: policy.budget.limitTokens,
            autoDowngradeToLocal: policy.budget.autoDowngradeToLocal,
          },
          privacyLock: policy.privacyLock,
          fallbackRules: policy.fallbackRules,
        },
        { baseUrl },
      );
      setPolicy(res.policy);
      setByokApiKeyInput("");
      setClearByokKey(false);
      onPolicySaved?.(res.policy);
      setSaveNotice(
        res.persistedRemotely
          ? "路由策略已保存并持久化至本机策略文件（model-routing.json）。"
          : "路由策略已保存在本地浏览器缓存；连接本地桌面引擎后将自动同步。",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetLocal = async () => {
    const fresh = createDefaultPolicyForPreset("local-only");
    setPolicy(fresh);
    setByokApiKeyInput("");
    setClearByokKey(true);
    const res = await saveModelRoutingPolicy(
      {
        preset: "local-only",
        slots: fresh.slots,
        byok: { enabled: false, clearApiKey: true },
        budget: { limitTokens: null, autoDowngradeToLocal: true },
        privacyLock: { lockLocalAttachments: true, blockCloudForSensitiveDocs: true },
        fallbackRules: { onLocalUnavailable: "fail", onCloudUnavailable: "fallback-local", requireCloudAuthorization: true },
      },
      { baseUrl },
    );
    setPolicy(res.policy);
    setClearByokKey(false);
    onPolicySaved?.(res.policy);
    setSaveNotice("已恢复默认「A · 纯本地零成本」策略。");
  };

  const handlePullModel = async (modelId: string) => {
    setModelNotice(`正在拉取 ${modelId}（支持断点续传）…`);
    setPullProgress((prev) => ({
      ...prev,
      [modelId]: {
        model: modelId,
        status: "downloading",
        percent: prev[modelId]?.percent ?? 0,
        resumable: true,
      },
    }));
    const res = await pullCoreModel(modelId, { baseUrl });
    if (res.ok) {
      setModelNotice(`已触发 ${modelId} 下载任务。`);
      await refreshModels();
    } else {
      setPullProgress((prev) => ({
        ...prev,
        [modelId]: {
          model: modelId,
          status: "error",
          resumable: true,
          error: res.error ?? "CORE_UNAVAILABLE",
        },
      }));
      setModelNotice(`拉取 ${modelId} 未完成（${res.error ?? "本地核心服务未连接"}），支持稍后断点续传。`);
    }
  };

  const handlePauseModel = async (modelId: string) => {
    const res = await pauseCoreModelPull(modelId, { baseUrl });
    if (res.ok) {
      setPullProgress((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] ?? { model: modelId }),
          model: modelId,
          status: "paused",
          resumable: true,
        },
      }));
      setModelNotice(`已暂停 ${modelId} 下载（进度已保留，可随时续传）。`);
    } else {
      setModelNotice(`暂停 ${modelId} 失败，请检查本地运行时连接。`);
    }
  };

  const handleStartOllama = async () => {
    setStartingOllama(true);
    setModelNotice("正在启动本地 Ollama…");
    const base = baseUrl ? baseUrl.replace(/\/+$/, "") : "";
    try {
      const resp = await fetch(`${base}/_core/models/start-ollama`, {
        method: "POST",
      });
      if (!resp.ok) {
        setModelNotice(`启动本地 Ollama 失败（HTTP_${resp.status}），请确认已安装 Ollama 或本地核心服务可用。`);
        return;
      }
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        ollama_running?: boolean;
        error?: string;
      };
      if (!data.ollama_running && data.error) {
        setModelNotice(`启动本地 Ollama 失败：${data.error}`);
      } else {
        setModelNotice("已触发本地 Ollama 启动，正在刷新状态…");
      }
      await refreshModels();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "本地核心服务不可达";
      setModelNotice(`启动本地 Ollama 失败（${msg}），请检查本地 WorkSpaceX Core 连接。`);
    } finally {
      setStartingOllama(false);
    }
  };

  const ollamaRunning = Boolean(modelsStatus?.ollama_running);

  const installedSet = React.useMemo(() => {
    const list = [
      ...(modelsStatus?.models ?? []),
      ...(modelsStatus?.installed ?? []),
      ...(modelsStatus?.catalog ?? [])
        .filter((entry) => entry.installed === true || entry.ready === true || entry.status === "installed")
        .map((entry) => entry.id),
      ...Object.values(pullProgress)
        .filter((p) => p.status === "installed" || p.status === "completed")
        .map((p) => p.model),
    ];
    if (modelsStatus?.voice?.sttReady) list.push("sensevoice-small-int8");
    if (modelsStatus?.voice?.ttsReady) list.push("qwen3-tts-q5-k");
    return Array.from(new Set(list));
  }, [modelsStatus, pullProgress]);

  const recommendedSet = React.useMemo(
    () => new Set((modelsStatus?.hardware?.recommended_models ?? []).map((m) => m.id)),
    [modelsStatus],
  );

  const visibleCatalog = React.useMemo(
    () =>
      catalogCategory === "all"
        ? MULTIMODAL_MODEL_CATALOG
        : MULTIMODAL_MODEL_CATALOG.filter((m) => m.category === catalogCategory),
    [catalogCategory],
  );

  const budgetLimit = policy.budget.limitTokens;
  const budgetUsed = policy.budget.usedTokens;
  const budgetPercent =
    budgetLimit && budgetLimit > 0
      ? Math.min(100, Math.round((budgetUsed / budgetLimit) * 100))
      : 0;
  const budgetExceeded = budgetLimit !== null && budgetUsed >= budgetLimit;

  return (
    <div data-testid="model-policy-panel" className="flex flex-col gap-4 text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={activeTab === "policy" ? "primary" : "outline"}
            data-testid="policy-tab-routing"
            onClick={() => setActiveTab("policy")}
          >
            <SlidersHorizontal aria-hidden className="mr-1.5 h-3.5 w-3.5" />
            路由策略与护栏 (A/B/C/D)
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeTab === "models" ? "primary" : "outline"}
            data-testid="policy-tab-models"
            onClick={() => setActiveTab("models")}
          >
            <Download aria-hidden className="mr-1.5 h-3.5 w-3.5" />
            多模态本地模型管理
          </Button>
        </div>

        <div className="flex items-center gap-2 text-11 text-muted-foreground">
          {loadingPolicy ? <span>正在同步策略…</span> : <span>当前预设：{policy.preset}</span>}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              void refreshPolicy();
              void refreshModels();
            }}
          >
            <RefreshCw aria-hidden className="mr-1 h-3 w-3" />
            刷新
          </Button>
        </div>
      </div>

      {activeTab === "policy" ? (
        <div className="space-y-5">
          {/* 1. 4 Strategy Presets */}
          <section aria-label="策略预设" className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-13 font-semibold text-foreground">1. 选择模型路由策略预设</h3>
              <span className="text-11 text-muted-foreground">未登录默认 A · 纯本地零成本</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {MODEL_POLICY_PRESETS.map((preset) => {
                const selected = policy.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`policy-preset-${preset.id}`}
                    aria-pressed={selected}
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`flex flex-col items-start gap-1 rounded-card border p-3 text-left transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-card text-foreground hover:bg-muted/60"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-13 font-semibold">{preset.title}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-10 font-medium ${costBadgeClass(preset.defaultCostTier)}`}
                      >
                        {MODEL_COST_TIER_BADGES[preset.defaultCostTier]}
                      </span>
                    </div>
                    <p className="text-11 text-muted-foreground">{preset.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. 6 Capability Slots */}
          <section aria-label="能力槽位配置" className="space-y-2">
            <h3 className="text-13 font-semibold text-foreground">2. 六大能力槽位与费用倍率</h3>
            <div className="space-y-2">
              {SLOT_IDS.map((slotId) => {
                const meta = MODEL_CAPABILITY_SLOT_META[slotId];
                const slot = policy.slots[slotId];
                const badge = slot.costBadge ?? MODEL_COST_TIER_BADGES[slot.costTier];
                const testSuffix = slotTestIdSuffix(slotId);
                const suggestions = SLOT_MODEL_SUGGESTIONS[slotId];
                return (
                  <div
                    key={slotId}
                    data-testid={`policy-slot-${testSuffix}`}
                    className="flex flex-col gap-2 rounded-card border border-border bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-12 font-semibold text-foreground">{meta.label}</span>
                        <span className="text-10 text-muted-foreground">{slotId}</span>
                        <span
                          data-testid={`policy-slot-badge-${testSuffix}`}
                          className={`rounded-full border px-2 py-0.5 text-10 font-medium ${costBadgeClass(slot.costTier)}`}
                        >
                          {badge}
                        </span>
                      </div>
                      <p className="mt-0.5 text-11 text-muted-foreground">{meta.description}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`${meta.label} 路由目标`}
                        data-testid={`policy-slot-target-${testSuffix}`}
                        value={slot.target}
                        onChange={(e) =>
                          handleUpdateSlot(slotId, {
                            target: e.target.value as "local" | "cloud" | "private",
                          })
                        }
                        className="h-8 rounded-control border border-border bg-card px-2 text-12 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground"
                      >
                        <option value="local">本机执行</option>
                        <option value="cloud">云端模型</option>
                        <option value="private">企业私有云</option>
                      </select>

                      <select
                        aria-label={`${meta.label} 模型选择`}
                        data-testid={`policy-slot-model-${testSuffix}`}
                        value={suggestions.includes(slot.modelId) ? slot.modelId : "__custom__"}
                        onChange={(e) => {
                          if (e.target.value !== "__custom__") {
                            handleUpdateSlot(slotId, { modelId: e.target.value });
                          }
                        }}
                        className="h-8 rounded-control border border-border bg-card px-2 text-12 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {suggestions.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                        {!suggestions.includes(slot.modelId) && (
                          <option value="__custom__">{slot.modelId}</option>
                        )}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. Guardrails: BYOK, Monthly Budget, Privacy Lock & Fallback */}
          <section aria-label="安全护栏与预算" className="grid gap-3 sm:grid-cols-2">
            {/* BYOK Card */}
            <div className="space-y-2.5 rounded-card border border-border bg-card p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-12 font-semibold">
                  <KeyRound aria-hidden className="h-3.5 w-3.5 text-primary" />
                  自带密钥 (BYOK)
                </span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-11">
                  <input
                    type="checkbox"
                    data-testid="byok-enabled-toggle"
                    checked={policy.byok.enabled}
                    onChange={(e) =>
                      setPolicy((prev) =>
                        applyPolicyUpdateLocally(prev, {
                          byok: { enabled: e.target.checked },
                        }),
                      )
                    }
                  />
                  启用 BYOK
                </label>
              </div>

              <div className="grid gap-2">
                <select
                  aria-label="BYOK 服务商"
                  data-testid="byok-provider-select"
                  value={policy.byok.provider}
                  onChange={(e) =>
                    setPolicy((prev) =>
                      applyPolicyUpdateLocally(prev, {
                        byok: { provider: e.target.value },
                      }),
                    )
                  }
                  className="h-8 rounded-control border border-border bg-background px-2 text-12 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="openai">OpenAI / 兼容协议</option>
                  <option value="qwen">通义千问 (DashScope)</option>
                  <option value="deepseek">DeepSeek</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="custom">自定义兼容端点</option>
                </select>

                <Input
                  aria-label="BYOK 接口地址"
                  data-testid="byok-endpoint-input"
                  placeholder="https://api.openai.com"
                  value={policy.byok.endpoint ?? ""}
                  onChange={(e) =>
                    setPolicy((prev) =>
                      applyPolicyUpdateLocally(prev, {
                        byok: { endpoint: e.target.value || null },
                      }),
                    )
                  }
                />

                <Input
                  aria-label="BYOK 默认模型"
                  data-testid="byok-model-input"
                  placeholder="例如 claude-opus-5-5 / gpt-6.3-astra / qwen4-max"
                  value={policy.byok.model ?? ""}
                  onChange={(e) =>
                    setPolicy((prev) =>
                      applyPolicyUpdateLocally(prev, {
                        byok: { model: e.target.value || null },
                      }),
                    )
                  }
                />

                <div className="flex items-center gap-2">
                  <Input
                    type="password"
                    autoComplete="off"
                    aria-label="BYOK API Key"
                    data-testid="byok-apikey-input"
                    placeholder={
                      policy.byok.apiKeyConfigured
                        ? `已配置 (${policy.byok.apiKeyMasked ?? "****"})，输入新密钥可覆盖`
                        : "输入 API Key（保存后永不回显明文）"
                    }
                    value={byokApiKeyInput}
                    onChange={(e) => {
                      setByokApiKeyInput(e.target.value);
                      if (e.target.value) setClearByokKey(false);
                    }}
                  />
                  {policy.byok.apiKeyConfigured && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="byok-clear-key-btn"
                      onClick={() => {
                        setByokApiKeyInput("");
                        setClearByokKey(true);
                        setPolicy((prev) =>
                          applyPolicyUpdateLocally(prev, {
                            byok: { clearApiKey: true },
                          }),
                        );
                      }}
                    >
                      清除
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Budget + Privacy Lock + Fallback Card */}
            <div className="space-y-3 rounded-card border border-border bg-card p-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-12 font-semibold">
                    <ShieldCheck aria-hidden className="h-3.5 w-3.5 text-primary" />
                    月度 Token 预算上限
                  </span>
                  <span className="text-10 text-muted-foreground">
                    周期：{policy.budget.resetMonth}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    aria-label="月度 Token 上限"
                    data-testid="budget-limit-input"
                    placeholder="留空表示不限"
                    value={policy.budget.limitTokens ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const nextLimit = raw === "" ? null : Math.max(0, Number.parseInt(raw, 10) || 0);
                      setPolicy((prev) =>
                        applyPolicyUpdateLocally(prev, {
                          budget: { limitTokens: nextLimit },
                        }),
                      );
                    }}
                  />
                </div>
                {budgetLimit !== null && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={budgetExceeded ? "h-full bg-destructive" : "h-full bg-primary"}
                        style={{ width: `${budgetPercent}%` }}
                      />
                    </div>
                    <p data-testid="budget-usage-label" className="text-11 text-muted-foreground">
                      已用 {budgetUsed.toLocaleString()} / {budgetLimit.toLocaleString()} Tokens ({budgetPercent}%)
                      {budgetExceeded ? " · 已触及上限" : ""}
                    </p>
                  </div>
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-11">
                  <input
                    type="checkbox"
                    data-testid="budget-autodowngrade-toggle"
                    checked={policy.budget.autoDowngradeToLocal}
                    onChange={(e) =>
                      setPolicy((prev) =>
                        applyPolicyUpdateLocally(prev, {
                          budget: { autoDowngradeToLocal: e.target.checked },
                        }),
                      )
                    }
                  />
                  超额时自动降级回本地模型（0 费用继续运行）
                </label>
              </div>

              <div className="space-y-1.5 border-t border-border pt-2">
                <span className="inline-flex items-center gap-1.5 text-12 font-semibold">
                  <Lock aria-hidden className="h-3.5 w-3.5 text-primary" />
                  本地隐私锁与回退规则
                </span>
                <label className="flex cursor-pointer items-center gap-1.5 text-11">
                  <input
                    type="checkbox"
                    data-testid="privacy-lock-attachments-toggle"
                    checked={policy.privacyLock.lockLocalAttachments}
                    onChange={(e) =>
                      setPolicy((prev) =>
                        applyPolicyUpdateLocally(prev, {
                          privacyLock: { lockLocalAttachments: e.target.checked },
                        }),
                      )
                    }
                  />
                  本地附件隐私锁：含本地附件/敏感文档强制本机处理，禁止外发云端
                </label>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    aria-label="本地不可用时"
                    data-testid="fallback-local-unavailable-select"
                    disabled={policy.preset === "local-only"}
                    value={policy.fallbackRules.onLocalUnavailable}
                    onChange={(e) =>
                      setPolicy((prev) =>
                        applyPolicyUpdateLocally(prev, {
                          fallbackRules: {
                            onLocalUnavailable: e.target.value as "fail" | "fallback-cloud",
                          },
                        }),
                      )
                    }
                    className="h-8 rounded-control border border-border bg-background px-2 text-11 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground"
                  >
                    <option value="fail">本地不可用时：严格阻断</option>
                    <option value="fallback-cloud">本地不可用时：回退云端</option>
                  </select>

                  <select
                    aria-label="云端不可用时"
                    data-testid="fallback-cloud-unavailable-select"
                    value={policy.fallbackRules.onCloudUnavailable}
                    onChange={(e) =>
                      setPolicy((prev) =>
                        applyPolicyUpdateLocally(prev, {
                          fallbackRules: {
                            onCloudUnavailable: e.target.value as "fail" | "fallback-local",
                          },
                        }),
                      )
                    }
                    className="h-8 rounded-control border border-border bg-background px-2 text-11 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="fallback-local">云端不可用时：回退本机</option>
                    <option value="fail">云端不可用时：直接报错</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="policy-reset-local-btn"
              onClick={() => void handleResetLocal()}
            >
              恢复纯本地默认
            </Button>
            <div className="flex items-center gap-2">
              {saveNotice && (
                <span data-testid="policy-save-status" role="status" className="text-11 text-muted-foreground">
                  {saveNotice}
                </span>
              )}
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="policy-save-btn"
                disabled={saving}
                onClick={() => void handleSavePolicy()}
              >
                {saving ? "保存中…" : "保存策略"}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3" data-testid="multimodal-catalog-section">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-muted/40 px-3 py-2 text-12">
            <span data-testid="core-models-hardware-banner" className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Cpu aria-hidden className="h-4 w-4 text-primary" />
              {modelsStatus?.hardware
                ? `本机配置：${modelsStatus.hardware.chip} · ${modelsStatus.hardware.ram_gb} GB 内存（${modelsStatus.hardware.tier}）`
                : "连接本地 WorkSpaceX Core 后自动识别芯片与内存；支持断点续传下载全部四类模型"}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {!ollamaRunning && (
                <Button
                  type="button"
                  size="xs"
                  variant="primary"
                  data-testid="models-start-ollama-btn"
                  disabled={startingOllama}
                  onClick={() => void handleStartOllama()}
                >
                  {startingOllama ? "正在启动 Ollama…" : "▶ 一键启动本地 Ollama"}
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={loadingModels}
                onClick={() => void refreshModels()}
              >
                <RefreshCw aria-hidden className={loadingModels ? "mr-1 h-3 w-3 animate-spin" : "mr-1 h-3 w-3"} />
                刷新状态
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "全部 8 个模型", icon: Sparkles },
                { id: "llm", label: "对话 (LLM)", icon: Sparkles },
                { id: "embedding", label: "向量 (Embedding)", icon: Cpu },
                { id: "stt", label: "录后复转 (ASR)", icon: Mic },
                { id: "ocr", label: "OCR 入库", icon: Sparkles },
                { id: "vision", label: "抠图/深度", icon: ImageIcon },
                { id: "tts", label: "配音 (TTS)", icon: Volume2 },
                { id: "image", label: "分镜生图 (FLUX.2)", icon: ImageIcon },
              ] as const
            ).map((cat) => {
              const Icon = cat.icon;
              return (
                <Button
                  key={cat.id}
                  type="button"
                  size="xs"
                  variant={catalogCategory === cat.id ? "primary" : "outline"}
                  data-testid={`catalog-filter-${cat.id}`}
                  onClick={() => setCatalogCategory(cat.id)}
                >
                  <Icon aria-hidden className="mr-1 h-3 w-3" />
                  {cat.label}
                </Button>
              );
            })}
          </div>

          <div className="space-y-2">
            {visibleCatalog.map((item) => {
              const progress = pullProgress[item.id];
              const isInstalled =
                installedSet.some((m) => m === item.id || m.startsWith(item.id)) ||
                progress?.status === "installed" ||
                progress?.status === "completed";
              const isRec = recommendedSet.has(item.id);
              const isDownloading = !isInstalled && progress?.status === "downloading";
              const isPaused = !isInstalled && progress?.status === "paused";
              const completedBytes = progress?.downloaded_bytes ?? progress?.completedBytes;
              const totalBytes = progress?.total_bytes ?? progress?.totalBytes;
              const speedBps = progress?.speed_bps ?? progress?.speedBps;
              const progressPercent =
                typeof progress?.percent === "number"
                  ? progress.percent
                  : typeof completedBytes === "number" && typeof totalBytes === "number" && totalBytes > 0
                    ? Math.min(100, Math.round((completedBytes / totalBytes) * 100))
                    : undefined;
              const testSuffix = modelTestIdSuffix(item.id);
              const isAssigned = policy.slots[item.slotId]?.modelId === item.id;

              return (
                <div
                  key={item.id}
                  data-testid={`catalog-model-${testSuffix}`}
                  className="flex flex-col gap-2 rounded-card border border-border bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-13 font-semibold text-foreground">{item.displayName}</span>
                      <span className="text-11 text-muted-foreground">{item.id}</span>
                      <span className="text-11 text-muted-foreground">({item.sizeLabel})</span>
                      {isRec && (
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-10 font-semibold text-primary">
                          本机推荐
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-11 text-muted-foreground">{item.reasonZh}</p>
                    {(isDownloading || isPaused) && typeof progressPercent === "number" && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-primary"
                            style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
                          />
                        </div>
                        <span className="text-10 text-muted-foreground">
                          {progressPercent}%
                          {typeof speedBps === "number" && speedBps > 0 && isDownloading
                            ? ` · ${(speedBps / (1024 * 1024)).toFixed(1)} MB/s`
                            : ""}
                          {isPaused ? " (已暂停)" : ""}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isInstalled ? (
                      <>
                        <span className="inline-flex items-center gap-1 text-11 font-semibold text-primary">
                          <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
                          已就绪
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant={isAssigned ? "primary" : "outline"}
                          onClick={() => {
                            handleUpdateSlot(item.slotId, { target: "local", modelId: item.id });
                            setModelNotice(`已将 ${item.slotId} 槽位设为 ${item.id}（请点击保存策略生效）。`);
                          }}
                        >
                          {isAssigned ? "当前槽位模型" : "设为默认"}
                        </Button>
                      </>
                    ) : isDownloading ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid={`catalog-pause-${testSuffix}`}
                        onClick={() => void handlePauseModel(item.id)}
                      >
                        <Pause aria-hidden className="mr-1 h-3 w-3" />
                        暂停
                      </Button>
                    ) : isPaused ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="primary"
                        data-testid={`catalog-resume-${testSuffix}`}
                        onClick={() => void handlePullModel(item.id)}
                      >
                        <Play aria-hidden className="mr-1 h-3 w-3" />
                        继续下载
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="primary"
                        data-testid={`catalog-pull-${testSuffix}`}
                        onClick={() => void handlePullModel(item.id)}
                      >
                        <Download aria-hidden className="mr-1 h-3 w-3" />
                        下载（断点续传）
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {modelNotice && (
            <p role="status" data-testid="catalog-notice" className="text-11 text-muted-foreground">
              {modelNotice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
