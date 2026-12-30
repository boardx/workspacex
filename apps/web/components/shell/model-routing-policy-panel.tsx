"use client";

import * as React from "react";
import Link from "next/link";
import { DesktopCreditSource } from "@/components/billing/desktop-credit-source";
import { getStoredSessionToken } from "@/lib/api-client";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Mic,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey, MessageParams } from "@/lib/i18n/messages";
import {
  LOCAL_ONLY_MODEL_IDS,
  MODEL_COST_TIER_BADGES,
  MODEL_POLICY_PRESETS,
  MULTIMODAL_MODEL_CATALOG,
  applyPolicyUpdateLocally,
  cancelCoreModelPull,
  isCloudWebRuntime,
  createDefaultPolicyForPreset,
  deleteCoreModel,
  fetchCoreModelsStatus,
  fetchCorePullStatus,
  formatCatalogModelReason,
  formatCatalogModelTierLabel,
  getDrawingRuntimeReady,
  installDrawingRuntime,
  loadModelRoutingPolicy,
  normalizeCorePullProgress,
  normalizePolicyForEdition,
  parseDiskSpaceWarning,
  pauseCoreModelPull,
  pullCoreModel,
  readCachedModelRoutingPolicy,
  saveModelRoutingPolicy,
  type CoreModelPullProgress,
  type CoreModelsStatusPayload,
  type DiskSpaceWarning,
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

const COST_TIER_KEYS: Readonly<Record<ModelCostTier, MessageKey>> = {
  free: "shell.modelPolicy.costTier.free",
  standard: "shell.modelPolicy.costTier.standard",
  flagship: "shell.modelPolicy.costTier.flagship",
};

const PRESET_TITLE_KEYS: Readonly<Record<ModelPolicyPreset, MessageKey>> = {
  "local-only": "shell.modelPolicy.preset.local-only.title",
  "hybrid-cn": "shell.modelPolicy.preset.hybrid-cn.title",
  "hybrid-flagship": "shell.modelPolicy.preset.hybrid-flagship.title",
  custom: "shell.modelPolicy.preset.custom.title",
};

const PRESET_SUBTITLE_KEYS: Readonly<Record<ModelPolicyPreset, MessageKey>> = {
  "local-only": "shell.modelPolicy.preset.local-only.subtitle",
  "hybrid-cn": "shell.modelPolicy.preset.hybrid-cn.subtitle",
  "hybrid-flagship": "shell.modelPolicy.preset.hybrid-flagship.subtitle",
  custom: "shell.modelPolicy.preset.custom.subtitle",
};

const SLOT_LABEL_KEYS: Readonly<Record<ModelCapabilitySlotId, MessageKey>> = {
  "chat.fast": "shell.modelPolicy.slot.chat.fast.label",
  "chat.reasoning": "shell.modelPolicy.slot.chat.reasoning.label",
  "audio.asr": "shell.modelPolicy.slot.audio.asr.label",
  embedding: "shell.modelPolicy.slot.embedding.label",
  "vision.ocr": "shell.modelPolicy.slot.vision.ocr.label",
  "image.generate": "shell.modelPolicy.slot.image.generate.label",
};

const SLOT_DESC_KEYS: Readonly<Record<ModelCapabilitySlotId, MessageKey>> = {
  "chat.fast": "shell.modelPolicy.slot.chat.fast.desc",
  "chat.reasoning": "shell.modelPolicy.slot.chat.reasoning.desc",
  "audio.asr": "shell.modelPolicy.slot.audio.asr.desc",
  embedding: "shell.modelPolicy.slot.embedding.desc",
  "vision.ocr": "shell.modelPolicy.slot.vision.ocr.desc",
  "image.generate": "shell.modelPolicy.slot.image.generate.desc",
};

type LocalizedNotice = {
  readonly key: MessageKey;
  readonly params?: MessageParams;
  readonly fallbackKeyParam?: { readonly param: string; readonly key: MessageKey };
};

function renderLocalizedNotice(
  notice: LocalizedNotice | null,
  t: (key: MessageKey, params?: MessageParams) => string,
): string | null {
  if (!notice) return null;
  const resolvedParams: MessageParams = { ...(notice.params ?? {}) };
  if (notice.fallbackKeyParam) {
    resolvedParams[notice.fallbackKeyParam.param] = t(notice.fallbackKeyParam.key);
  }
  return t(notice.key, resolvedParams);
}

function costBadgeClass(tier: ModelCostTier): string {
  if (tier === "free") {
    return "bg-success-tint text-success-tint-foreground border-success-tint-foreground/20";
  }
  if (tier === "standard") {
    return "bg-ai-tint text-ai-tint-foreground border-ai-tint-foreground/20";
  }
  return "bg-warning-tint text-warning-tint-foreground border-warning-tint-foreground/20";
}

function inferCostTier(
  target: "local" | "cloud" | "private",
  modelId: string,
  preset: ModelPolicyPreset,
): ModelCostTier {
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
  readonly priorityIds?: readonly string[];
  readonly initialTab?: "policy" | "models";
  readonly onPolicySaved?: (policy: ModelRoutingPolicy) => void;
}

export function ModelRoutingPolicyPanel({
  baseUrl,
  initialTab = "policy",
  priorityIds,
  onPolicySaved,
}: ModelRoutingPolicyPanelProps): React.ReactElement {
  const { t, locale } = useI18n();
  const [isCloudWeb, setIsCloudWeb] = React.useState<boolean>(() => isCloudWebRuntime());
  React.useEffect(() => {
    const cloud = isCloudWebRuntime();
    setIsCloudWeb(cloud);
    if (cloud) {
      setActiveTab("policy");
      setPolicy((prev) => normalizePolicyForEdition(prev, true));
    }
  }, []);
  const [activeTab, setActiveTab] = React.useState<"policy" | "models">(
    isCloudWeb ? "policy" : initialTab,
  );
  const [policy, setPolicy] = React.useState<ModelRoutingPolicy>(() =>
    readCachedModelRoutingPolicy(),
  );
  const [savedPreset, setSavedPreset] = React.useState(policy.preset);
  const [loadingPolicy, setLoadingPolicy] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [saveNotice, setSaveNotice] = React.useState<LocalizedNotice | null>(null);
  const [isSignedIn, setIsSignedIn] = React.useState(true);

  React.useEffect(() => {
    const token = getStoredSessionToken();
    setIsSignedIn(Boolean(token) && !isGuestLocalSession(token));
  }, []);

  // BYOK plaintext key is held strictly in transient component state while typing, never pre-populated from storage/GET.
  const [byokApiKeyInput, setByokApiKeyInput] = React.useState("");
  const [clearByokKey, setClearByokKey] = React.useState(false);

  // Multimodal local model catalog state
  const [catalogCategory, setCatalogCategory] = React.useState<"all" | MultimodalCategory>("all");
  const [modelsStatus, setModelsStatus] = React.useState<CoreModelsStatusPayload | null>(null);
  const [pullProgress, setPullProgress] = React.useState<Record<string, CoreModelPullProgress>>({});
  const [deletedOverrides, setDeletedOverrides] = React.useState<Record<string, boolean>>({});
  const [actionDiskWarning, setActionDiskWarning] = React.useState<DiskSpaceWarning | null>(null);
  const [loadingModels, setLoadingModels] = React.useState(false);
  const [startingOllama, setStartingOllama] = React.useState(false);
  const [installingDrawingRuntime, setInstallingDrawingRuntime] = React.useState(false);
  const [drawingRuntimeError, setDrawingRuntimeError] = React.useState<LocalizedNotice | null>(null);
  const [modelNotice, setModelNotice] = React.useState<LocalizedNotice | null>(null);

  const refreshPolicy = React.useCallback(async () => {
    setLoadingPolicy(true);
    try {
      const loaded = await loadModelRoutingPolicy({ baseUrl });
      const current = normalizePolicyForEdition(loaded, isCloudWebRuntime());
      setPolicy(current);
      setSavedPreset(current.preset);
      setSaveNotice(null);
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
      return statusPayload;
    } finally {
      setLoadingModels(false);
    }
  }, [baseUrl]);

  React.useEffect(() => {
    void refreshPolicy();
    if (!isCloudWeb) {
      void refreshModels();
    }
  }, [refreshPolicy, refreshModels, isCloudWeb]);

  // Poll active pull status when any model is downloading
  const hasActiveDownload = React.useMemo(
    () => Object.values(pullProgress).some((p) => p.status === "downloading"),
    [pullProgress],
  );
  React.useEffect(() => {
    if (!hasActiveDownload) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void fetchCorePullStatus({ baseUrl }).then((map) => {
        if (!active) return;
        setPullProgress(map);
        // A model pull can also install and start Ollama on desktop.
        if (!Object.values(map).some((p) => p.status === "downloading")) void refreshModels();
      });
    }, 1500);
    return () => { active = false; window.clearInterval(timer); };
  }, [baseUrl, hasActiveDownload, refreshModels]);

  const handleSelectPreset = (preset: ModelPolicyPreset) => {
    if (isCloudWeb && preset === "local-only") return;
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
        { baseUrl, requirePersistence: !isCloudWeb },
      );
      if (!res.ok) {
        setSaveNotice({ key: "shell.modelPolicy.notice.saveFailed" });
        return;
      }
      setPolicy(res.policy);
      setSavedPreset(res.policy.preset);
      setByokApiKeyInput("");
      setClearByokKey(false);
      onPolicySaved?.(res.policy);
      setSaveNotice({
        key: res.persistedRemotely
          ? "shell.modelPolicy.notice.savedRemote"
          : "shell.modelPolicy.notice.savedLocal",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetLocal = async () => {
    const defaultPreset: ModelPolicyPreset = isCloudWeb ? "hybrid-cn" : "local-only";
    const fresh = createDefaultPolicyForPreset(defaultPreset);
    setPolicy(fresh);
    setByokApiKeyInput("");
    setClearByokKey(true);
    const res = await saveModelRoutingPolicy(
      {
        preset: defaultPreset,
        slots: fresh.slots,
        byok: { enabled: false, clearApiKey: true },
        budget: { limitTokens: null, autoDowngradeToLocal: !isCloudWeb },
        privacyLock: { lockLocalAttachments: !isCloudWeb, blockCloudForSensitiveDocs: !isCloudWeb },
        fallbackRules: {
          onLocalUnavailable: isCloudWeb ? "fallback-cloud" : "fail",
          onCloudUnavailable: isCloudWeb ? "fail" : "fallback-local",
          requireCloudAuthorization: true,
        },
      },
      { baseUrl, requirePersistence: !isCloudWeb },
    );
    if (!res.ok) {
      setSaveNotice({ key: "shell.modelPolicy.notice.saveFailed" });
      return;
    }
    setPolicy(res.policy);
    setSavedPreset(res.policy.preset);
    setClearByokKey(false);
    onPolicySaved?.(res.policy);
    setSaveNotice({
      key: isCloudWeb ? "shell.modelPolicy.notice.savedRemote" : "shell.modelPolicy.notice.resetLocal",
    });
  };

  const drawingRuntimeReady = getDrawingRuntimeReady(modelsStatus);
  const canInstallDrawingRuntime =
    !isCloudWeb && !modelsStatus?.isolated_mode && drawingRuntimeReady === false;

  const handleInstallDrawingRuntime = async () => {
    if (!canInstallDrawingRuntime || installingDrawingRuntime) return;
    setInstallingDrawingRuntime(true);
    setDrawingRuntimeError(null);
    try {
      const result = await installDrawingRuntime({ baseUrl });
      if (!result.ok) {
        setDrawingRuntimeError(result.error
          ? { key: "shell.modelPolicy.card.drawingRuntimeError", params: { error: result.error } }
          : { key: "shell.modelPolicy.card.drawingRuntimeFailed" });
      } else if (getDrawingRuntimeReady(await refreshModels()) !== true) {
        setDrawingRuntimeError({ key: "shell.modelPolicy.card.drawingRuntimeUnknown" });
      }
    } finally {
      setInstallingDrawingRuntime(false);
    }
  };

  const handlePullModel = async (modelId: string) => {
    setActionDiskWarning(null);
    setDeletedOverrides((prev) => {
      if (!prev[modelId]) return prev;
      const next = { ...prev };
      delete next[modelId];
      return next;
    });
    setModelNotice({
      key: "shell.modelPolicy.modelNotice.pulling",
      params: { model: modelId },
    });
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
    if (res.diskSpaceWarning) {
      setActionDiskWarning(res.diskSpaceWarning);
    }
    if (res.ok) {
      setModelNotice({
        key: "shell.modelPolicy.modelNotice.pullStarted",
        params: { model: modelId },
      });
      await refreshModels();
    } else {
      setPullProgress((prev) => ({
        ...prev,
        [modelId]: {
          model: modelId,
          status: "error",
          resumable: true,
          error: res.error ?? "CORE_UNAVAILABLE",
          ...(res.errorCode ? { errorCode: res.errorCode } : {}),
        },
      }));
      if (res.error) {
        setModelNotice({
          key: "shell.modelPolicy.modelNotice.pullFailed",
          params: { model: modelId, error: res.error },
        });
      } else {
        setModelNotice({
          key: "shell.modelPolicy.modelNotice.pullFailed",
          params: { model: modelId },
          fallbackKeyParam: {
            param: "error",
            key: "shell.modelPolicy.modelNotice.coreDisconnected",
          },
        });
      }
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
      setModelNotice({
        key: "shell.modelPolicy.modelNotice.paused",
        params: { model: modelId },
      });
    } else {
      setModelNotice({
        key: "shell.modelPolicy.modelNotice.pauseFailed",
        params: { model: modelId },
      });
    }
  };

  const handleCancelModel = async (modelId: string) => {
    const res = await cancelCoreModelPull(modelId, { baseUrl });
    if (res.ok) {
      setPullProgress((prev) => ({
        ...prev,
        [modelId]: {
          model: modelId,
          status: "cancelled",
          percent: 0,
          resumable: true,
        },
      }));
      setModelNotice({
        key: "shell.modelPolicy.modelNotice.cancelled",
        params: { model: modelId },
      });
      await refreshModels();
    } else {
      setModelNotice({
        key: "shell.modelPolicy.modelNotice.cancelFailed",
        params: { model: modelId, error: res.error ?? "CANCEL_FAILED" },
      });
    }
  };

  const handleDeleteModel = async (modelId: string) => {
    const res = await deleteCoreModel(modelId, { baseUrl });
    if (res.ok) {
      setDeletedOverrides((prev) => ({ ...prev, [modelId]: true }));
      setPullProgress((prev) => {
        const next = { ...prev };
        delete next[modelId];
        return next;
      });
      setModelNotice({
        key: "shell.modelPolicy.modelNotice.deleted",
        params: { model: modelId },
      });
      await refreshModels();
    } else {
      setModelNotice({
        key: "shell.modelPolicy.modelNotice.deleteFailed",
        params: { model: modelId, error: res.error ?? "DELETE_FAILED" },
      });
    }
  };

  const autoOllamaAttemptedRef = React.useRef(false);
  const [ollamaFailure, setOllamaFailure] = React.useState<"missing" | "failed" | null>(null);

  const handleStartOllama = React.useCallback(async (silent = false) => {
    setStartingOllama(true);
    setOllamaFailure(null);
    const base = baseUrl ? baseUrl.replace(/\/+$/, "") : "";
    try {
      const resp = await fetch(`${base}/_core/models/start-ollama`, {
        method: "POST",
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ollama_running?: boolean;
        errorCode?: string;
        error?: string;
      };
      if (data.errorCode === "OLLAMA_NOT_INSTALLED") {
        setOllamaFailure("missing");
        return;
      }
      if (!resp.ok) {
        setOllamaFailure("failed");
        setModelNotice({
          key: "shell.modelPolicy.modelNotice.ollamaFailedHttp",
          params: { status: resp.status },
        });
        return;
      }
      if (!data.ollama_running && data.error) {
        setOllamaFailure("failed");
        setModelNotice({
          key: "shell.modelPolicy.modelNotice.ollamaFailedDetail",
          params: { error: data.error },
        });
      } else if (!silent) {
        setModelNotice({ key: "shell.modelPolicy.modelNotice.ollamaTriggered" });
      }
      await refreshModels();
    } catch (err) {
      setOllamaFailure("failed");
      if (err instanceof Error && err.message) {
        setModelNotice({
          key: "shell.modelPolicy.modelNotice.ollamaUnreachable",
          params: { error: err.message },
        });
      } else {
        setModelNotice({
          key: "shell.modelPolicy.modelNotice.ollamaUnreachable",
          fallbackKeyParam: {
            param: "error",
            key: "shell.modelPolicy.modelNotice.coreUnreachable",
          },
        });
      }
    } finally {
      setStartingOllama(false);
    }
  }, [baseUrl, refreshModels]);

  React.useEffect(() => {
    if (
      activeTab === "models" &&
      modelsStatus !== null &&
      !modelsStatus.ollama_running &&
      !autoOllamaAttemptedRef.current
    ) {
      autoOllamaAttemptedRef.current = true;
      void handleStartOllama(true);
    }
  }, [activeTab, modelsStatus, handleStartOllama]);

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
    ].filter((id) => !deletedOverrides[id]);
    if (modelsStatus?.voice?.ttsReady && !deletedOverrides["qwen3-tts-q5-k"]) {
      list.push("qwen3-tts-q5-k");
    }
    return Array.from(new Set(list));
  }, [deletedOverrides, modelsStatus, pullProgress]);

  const activeDiskWarning = React.useMemo<DiskSpaceWarning | null>(() => {
    if (actionDiskWarning) return actionDiskWarning;
    const topWarning = parseDiskSpaceWarning(modelsStatus);
    if (topWarning) return topWarning;
    for (const entry of modelsStatus?.catalog ?? []) {
      const w = parseDiskSpaceWarning(entry);
      if (w) return w;
    }
    for (const pull of Object.values(pullProgress)) {
      const w = parseDiskSpaceWarning(pull);
      if (w) return w;
    }
    return null;
  }, [actionDiskWarning, modelsStatus, pullProgress]);

  const recommendedSet = React.useMemo(
    () => new Set((modelsStatus?.hardware?.recommended_models ?? []).map((m) => m.id)),
    [modelsStatus],
  );

  const visibleCatalog = React.useMemo(
    () => {
      if (catalogCategory !== "all") return MULTIMODAL_MODEL_CATALOG.filter((m) => m.category === catalogCategory);
      if (!priorityIds?.length) return MULTIMODAL_MODEL_CATALOG;
      // Keep the initial order stable while downloads complete under the user's pointer.
      return [...MULTIMODAL_MODEL_CATALOG].sort((a, b) =>
        Number(priorityIds.includes(b.id)) - Number(priorityIds.includes(a.id)));
    },
    [catalogCategory, priorityIds],
  );

  const budgetLimit = policy.budget.limitTokens;
  const budgetUsed = policy.budget.usedTokens;
  const budgetPercent =
    budgetLimit && budgetLimit > 0
      ? Math.min(100, Math.round((budgetUsed / budgetLimit) * 100))
      : 0;
  const budgetExceeded = budgetLimit !== null && budgetUsed >= budgetLimit;

  const saveFailed = saveNotice?.key === "shell.modelPolicy.notice.saveFailed";
  const renderedSaveNotice = renderLocalizedNotice(saveNotice, t);
  const renderedModelNotice = renderLocalizedNotice(modelNotice, t);

  return (
    <div data-testid="model-policy-panel" className="flex flex-col gap-4 text-foreground">
      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/95 px-1 pb-3 pt-1 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={activeTab === "policy" ? "primary" : "outline"}
            data-testid="policy-tab-routing"
            onClick={() => setActiveTab("policy")}
          >
            <SlidersHorizontal aria-hidden className="mr-1.5 h-3.5 w-3.5" />
            {t("shell.modelPolicy.tabRouting")}
          </Button>
          {!isCloudWeb && (
            <Button
              type="button"
              size="sm"
              variant={activeTab === "models" ? "primary" : "outline"}
              data-testid="policy-tab-models"
              onClick={() => setActiveTab("models")}
            >
              <Download aria-hidden className="mr-1.5 h-3.5 w-3.5" />
              {t("shell.modelPolicy.tabModels")}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-11 text-muted-foreground">
          {loadingPolicy ? (
            <span>{t("shell.modelPolicy.syncing")}</span>
          ) : (
            <span>{t(savedPreset === policy.preset ? "shell.modelPolicy.currentPreset" : "shell.modelPolicy.pendingPreset", { preset: t(PRESET_TITLE_KEYS[policy.preset]) })}</span>
          )}
          {renderedSaveNotice && (
            <span
              data-testid="policy-save-status-top"
              role={saveFailed ? "alert" : "status"}
              className={saveFailed ? "text-11 text-destructive" : "rounded-full border border-success-tint-foreground/20 bg-success-tint px-2 py-0.5 text-10 font-medium text-success-tint-foreground"}
            >
              {renderedSaveNotice}
            </span>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={loadingPolicy || saving}
            onClick={() => {
              void refreshPolicy();
              if (!isCloudWeb) {
                void refreshModels();
              }
            }}
          >
            <RefreshCw aria-hidden className="mr-1 h-3 w-3" />
            {t("shell.modelPolicy.refresh")}
          </Button>
          {activeTab === "policy" && (
            <Button
              type="button"
              size="xs"
              variant="primary"
              data-testid="policy-save-btn-top"
              disabled={loadingPolicy || saving}
              onClick={() => void handleSavePolicy()}
            >
              {saving ? t("shell.modelPolicy.saving") : t("shell.modelPolicy.save")}
            </Button>
          )}
        </div>
      </div>

      {activeTab === "policy" ? (
        <fieldset disabled={loadingPolicy || saving} className="min-w-0 space-y-5">
          {/* Local-first capability summary (desktop client only) */}
          {!isCloudWeb && (
          <div
            data-testid="policy-local-first-summary"
            className="flex flex-col gap-2 rounded-card border border-border bg-muted/40 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-12 font-semibold text-foreground">
                <ShieldCheck aria-hidden className="h-3.5 w-3.5 text-success" />
                {t("shell.modelPolicy.localFirst.heading")}
              </span>
              <span className="rounded-full border border-success-tint-foreground/20 bg-success-tint px-2 py-0.5 text-10 font-medium text-success-tint-foreground">
                {t("shell.modelPolicy.localFirst.badge")}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground">
                <Mic aria-hidden className="h-3 w-3 text-primary" />
                {t("shell.modelPolicy.localFirst.asr")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground">
                <Sparkles aria-hidden className="h-3 w-3 text-primary" />
                {t("shell.modelPolicy.localFirst.title")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground">
                <Volume2 aria-hidden className="h-3 w-3 text-primary" />
                {t("shell.modelPolicy.localFirst.tts")}
              </span>
            </div>
            <p className="text-11 text-muted-foreground">
              {t("shell.modelPolicy.localFirst.chatHint")}
            </p>
          </div>
          )}

          {/* 1. Strategy Presets (B/C/D on Browser, A/B/C/D on Desktop) */}
          <section aria-label={t("shell.modelPolicy.presetsAria")} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h3 className="text-13 font-semibold text-foreground">
                {isCloudWeb
                  ? locale === "en"
                    ? "Cloud Strategy Presets (B / C / D)"
                    : "云端策略预设（B / C / D）"
                  : t("shell.modelPolicy.presetsHeading")}
              </h3>
              <span className="text-11 text-muted-foreground">
                {isCloudWeb
                  ? locale === "en"
                    ? "Browser mode uses cloud/BYOK routing only (offline Strategy A requires Desktop)"
                    : "浏览端不支持离线本地模型，已隐藏策略 A · 默认 B · 云端均衡"
                  : t("shell.modelPolicy.presetsDefaultHint")}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {MODEL_POLICY_PRESETS.filter((preset) => !isCloudWeb || preset.id !== "local-only").map((preset) => {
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
                      <span className="text-13 font-semibold">
                        {t(PRESET_TITLE_KEYS[preset.id])}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-10 font-medium ${costBadgeClass(preset.defaultCostTier)}`}
                      >
                        {t(COST_TIER_KEYS[preset.defaultCostTier])}
                      </span>
                    </div>
                    <p className="text-11 text-muted-foreground">
                      {t(PRESET_SUBTITLE_KEYS[preset.id])}
                    </p>
                  </button>
                );
              })}
            </div>
            {!isCloudWeb && <DesktopCreditSource />}
            {!isSignedIn && (policy.preset === "hybrid-cn" || policy.preset === "hybrid-flagship") ? (
              <div
                data-testid="policy-cloud-auth-reminder"
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-destructive/25 bg-destructive/5 p-3 text-12"
              >
                <div className="flex min-w-0 items-start gap-2">
                  <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <p className="text-foreground">
                    {locale === "en"
                      ? `Plan ${policy.preset === "hybrid-flagship" ? "C" : "B"} connects to remote WorkspaceX cloud models. Sign in or register a free account on this device to activate cloud inference.`
                      : `套餐 ${policy.preset === "hybrid-flagship" ? "C" : "B"} 需要连接 WorkspaceX 远端云端服务，本机尚未登录。请先登录或免费注册账号后即可直接使用云端模型。`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href="/login"
                    data-testid="policy-cloud-auth-login-btn"
                    className="inline-flex items-center rounded-control bg-primary px-3 py-1 text-12 font-medium text-primary-foreground transition-colors duration-fast hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {locale === "en" ? "Sign In" : "立即登录"}
                  </Link>
                  <Link
                    href="/auth/register"
                    data-testid="policy-cloud-auth-register-btn"
                    className="inline-flex items-center rounded-control border border-border bg-card px-3 py-1 text-12 font-medium text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {locale === "en" ? "Register Free" : "免费注册"}
                  </Link>
                </div>
              </div>
            ) : null}
            {policy.preset === "custom" && !policy.byok.enabled && !policy.byok.apiKeyConfigured ? (
              <div
                data-testid="policy-byok-setup-hint"
                role="status"
                className="flex items-start gap-2 rounded-card border border-border bg-muted/40 p-2.5 text-11 text-muted-foreground"
              >
                <KeyRound aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>
                  {locale === "en"
                    ? "Plan D (Custom BYOK) selected: enable BYOK below and enter your OpenAI / Anthropic / DeepSeek / custom vLLM endpoint & API key, or mix individual capability slots freely."
                    : "已切换至套餐 D（自定义 BYOK / 私有网关）：请在下方开启 BYOK 并填入自有 API Key 或私有 vLLM 地址，也可单独按能力槽位自由混搭。"}
                </span>
              </div>
            ) : null}
          </section>

          {/* 2. 6 Capability Slots */}
          <section aria-label={t("shell.modelPolicy.slotsAria")} className="space-y-2">
            <h3 className="text-13 font-semibold text-foreground">
              {t("shell.modelPolicy.slotsHeading")}
            </h3>
            <div className="space-y-2">
              {SLOT_IDS.map((slotId) => {
                const slot = policy.slots[slotId];
                const slotLabel = t(SLOT_LABEL_KEYS[slotId]);
                const slotDesc = t(SLOT_DESC_KEYS[slotId]);
                const badge =
                  locale === "en"
                    ? t(COST_TIER_KEYS[slot.costTier])
                    : (slot.costBadge ?? t(COST_TIER_KEYS[slot.costTier]));
                const testSuffix = slotTestIdSuffix(slotId);
                const rawSuggestions = SLOT_MODEL_SUGGESTIONS[slotId];
                const suggestions = isCloudWeb
                  ? rawSuggestions.filter((m) => !LOCAL_ONLY_MODEL_IDS.has(m))
                  : rawSuggestions;
                const effectiveTarget =
                  isCloudWeb && slot.target === "local" ? "cloud" : slot.target;
                const effectiveModelId =
                  isCloudWeb && LOCAL_ONLY_MODEL_IDS.has(slot.modelId)
                    ? (suggestions[0] ?? slot.modelId)
                    : slot.modelId;
                return (
                  <div
                    key={slotId}
                    data-testid={`policy-slot-${testSuffix}`}
                    className="flex flex-col gap-2 rounded-card border border-border bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-12 font-semibold text-foreground">{slotLabel}</span>
                        <span className="text-10 text-muted-foreground">{slotId}</span>
                        <span
                          data-testid={`policy-slot-badge-${testSuffix}`}
                          className={`rounded-full border px-2 py-0.5 text-10 font-medium ${costBadgeClass(slot.costTier)}`}
                        >
                          {badge}
                        </span>
                      </div>
                      <p className="mt-0.5 text-11 text-muted-foreground">{slotDesc}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={t("shell.modelPolicy.targetAria", { label: slotLabel })}
                        data-testid={`policy-slot-target-${testSuffix}`}
                        value={effectiveTarget}
                        onChange={(e) =>
                          handleUpdateSlot(slotId, {
                            target: e.target.value as "local" | "cloud" | "private",
                          })
                        }
                        className="h-8 rounded-control border border-border bg-card px-2 text-12 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground"
                      >
                        {!isCloudWeb && (
                          <option value="local">{t("shell.modelPolicy.target.local")}</option>
                        )}
                        <option value="cloud">{t("shell.modelPolicy.target.cloud")}</option>
                        <option value="private">{t("shell.modelPolicy.target.private")}</option>
                      </select>

                      <select
                        aria-label={t("shell.modelPolicy.modelAria", { label: slotLabel })}
                        data-testid={`policy-slot-model-${testSuffix}`}
                        value={suggestions.includes(effectiveModelId) ? effectiveModelId : "__custom__"}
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
                        {!suggestions.includes(effectiveModelId) && (
                          <option value="__custom__">{effectiveModelId}</option>
                        )}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. Guardrails: BYOK, Monthly Budget, Privacy Lock & Fallback */}
          <section aria-label={t("shell.modelPolicy.guardrailsAria")} className="grid gap-3 sm:grid-cols-2">
            {/* BYOK Card */}
            <div className="space-y-2.5 rounded-card border border-border bg-card p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-12 font-semibold">
                  <KeyRound aria-hidden className="h-3.5 w-3.5 text-primary" />
                  {t("shell.modelPolicy.byok.heading")}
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
                  {t("shell.modelPolicy.byok.enable")}
                </label>
              </div>

              <div className="grid gap-2">
                <select
                  aria-label={t("shell.modelPolicy.byok.providerAria")}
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
                  <option value="openai">{t("shell.modelPolicy.byok.provider.openai")}</option>
                  <option value="qwen">{t("shell.modelPolicy.byok.provider.qwen")}</option>
                  <option value="deepseek">{t("shell.modelPolicy.byok.provider.deepseek")}</option>
                  <option value="anthropic">{t("shell.modelPolicy.byok.provider.anthropic")}</option>
                  <option value="gemini">{t("shell.modelPolicy.byok.provider.gemini")}</option>
                  <option value="custom">{t("shell.modelPolicy.byok.provider.custom")}</option>
                </select>

                <Input
                  aria-label={t("shell.modelPolicy.byok.endpointAria")}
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
                {policy.byok.enabled &&
                  Boolean(policy.byok.endpoint?.trim()) &&
                  !/^https?:\/\//i.test(policy.byok.endpoint?.trim() ?? "") && (
                    <p data-testid="byok-endpoint-warning" role="alert" className="text-11 text-destructive">
                      {locale === "en"
                        ? "Endpoint URL must start with https:// or http://"
                        : "私有网关地址须以 https:// 或 http:// 开头"}
                    </p>
                  )}

                <Input
                  aria-label={t("shell.modelPolicy.byok.modelAria")}
                  data-testid="byok-model-input"
                  placeholder={t("shell.modelPolicy.byok.modelPlaceholder")}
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
                    aria-label={t("shell.modelPolicy.byok.apiKeyAria")}
                    data-testid="byok-apikey-input"
                    placeholder={
                      policy.byok.apiKeyConfigured
                        ? t("shell.modelPolicy.byok.apiKeyConfiguredPlaceholder", {
                            masked: policy.byok.apiKeyMasked ?? "****",
                          })
                        : t("shell.modelPolicy.byok.apiKeyEmptyPlaceholder")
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
                      {t("shell.modelPolicy.byok.clear")}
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
                    {t("shell.modelPolicy.budget.heading")}
                  </span>
                  <span className="text-10 text-muted-foreground">
                    {t("shell.modelPolicy.budget.period", { month: policy.budget.resetMonth })}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    aria-label={t("shell.modelPolicy.budget.limitAria")}
                    data-testid="budget-limit-input"
                    placeholder={t("shell.modelPolicy.budget.limitPlaceholder")}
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
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {(
                    [
                      { id: "500k", label: "500K", value: 500_000 },
                      { id: "2m", label: "2M", value: 2_000_000 },
                      { id: "10m", label: "10M", value: 10_000_000 },
                      { id: "unlimited", label: locale === "en" ? "Unlimited" : "不限额", value: null },
                    ] as const
                  ).map((chip) => {
                    const active = policy.budget.limitTokens === chip.value;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        data-testid={`budget-preset-${chip.id}`}
                        onClick={() =>
                          setPolicy((prev) =>
                            applyPolicyUpdateLocally(prev, {
                              budget: { limitTokens: chip.value },
                            }),
                          )
                        }
                        className={`rounded-full border px-2 py-0.5 text-10 font-medium transition-colors duration-fast ${
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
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
                      {budgetExceeded
                        ? t("shell.modelPolicy.budget.usageExceeded", {
                            used: budgetUsed.toLocaleString(locale),
                            limit: budgetLimit.toLocaleString(locale),
                            percent: budgetPercent,
                          })
                        : t("shell.modelPolicy.budget.usage", {
                            used: budgetUsed.toLocaleString(locale),
                            limit: budgetLimit.toLocaleString(locale),
                            percent: budgetPercent,
                          })}
                    </p>
                  </div>
                )}
                {!isCloudWeb && (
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
                    {t("shell.modelPolicy.budget.autoDowngrade")}
                  </label>
                )}
              </div>

              <div className="space-y-1.5 border-t border-border pt-2">
                <span className="inline-flex items-center gap-1.5 text-12 font-semibold">
                  <Lock aria-hidden className="h-3.5 w-3.5 text-primary" />
                  {t("shell.modelPolicy.privacy.heading")}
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
                  {t("shell.modelPolicy.privacy.lockAttachments")}
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-11">
                  <input
                    type="checkbox"
                    data-testid="privacy-lock-sensitive-docs-toggle"
                    checked={policy.privacyLock.blockCloudForSensitiveDocs}
                    onChange={(e) =>
                      setPolicy((prev) =>
                        applyPolicyUpdateLocally(prev, {
                          privacyLock: { blockCloudForSensitiveDocs: e.target.checked },
                        }),
                      )
                    }
                  />
                  <span>
                    {locale === "en"
                      ? "Block cloud upload for sensitive documents (on-device PII scrub only)"
                      : "敏感文档禁止直传云端（仅允许端侧 PII 脱敏后晋升结论）"}
                  </span>
                </label>
                {!isCloudWeb && (
                  <p className="text-10 text-muted-foreground">
                    <Link
                      href="/brain?tab=edge"
                      data-testid="privacy-lock-kg-edge-link"
                      className="font-medium text-primary transition-colors duration-fast hover:underline"
                    >
                      {locale === "en"
                        ? "Open Edge Brain PII Sanitizer & Zero-Raw-Byte Org Promotion →"
                        : "打开端侧大脑 PII 脱敏与 0 原始字节组织晋升控制台 →"}
                    </Link>
                  </p>
                )}

                {!isCloudWeb && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <select
                      aria-label={t("shell.modelPolicy.fallback.localAria")}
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
                      <option value="fail">{t("shell.modelPolicy.fallback.localFail")}</option>
                      <option value="fallback-cloud">{t("shell.modelPolicy.fallback.localCloud")}</option>
                    </select>

                    <select
                      aria-label={t("shell.modelPolicy.fallback.cloudAria")}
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
                      <option value="fallback-local">{t("shell.modelPolicy.fallback.cloudLocal")}</option>
                      <option value="fail">{t("shell.modelPolicy.fallback.cloudFail")}</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </section>

          <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card/95 px-1 py-3 backdrop-blur-sm">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="policy-reset-local-btn"
              onClick={() => void handleResetLocal()}
            >
              {isCloudWeb
                ? (locale === "en" ? "Reset Cloud Default" : "恢复云端默认策略")
                : t("shell.modelPolicy.resetLocal")}
            </Button>
            <div className="flex items-center gap-2">
              {renderedSaveNotice && (
                <span data-testid="policy-save-status" role="status" className="text-11 text-muted-foreground">
                  {renderedSaveNotice}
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
                {saving ? t("shell.modelPolicy.saving") : t("shell.modelPolicy.save")}
              </Button>
            </div>
          </div>
        </fieldset>
      ) : (
        <div className="space-y-3" data-testid="multimodal-catalog-section">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-muted/40 px-3 py-2 text-12">
            <span data-testid="core-models-hardware-banner" className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Cpu aria-hidden className="h-4 w-4 text-primary" />
              {modelsStatus?.hardware
                ? t("shell.modelPolicy.hardware.detected", {
                    chip: modelsStatus.hardware.chip,
                    ram: modelsStatus.hardware.ram_gb,
                    tier: modelsStatus.hardware.tier,
                  })
                : t("shell.modelPolicy.hardware.disconnected")}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {!ollamaRunning && startingOllama && (
                <span
                  data-testid="models-ollama-auto-starting"
                  className="inline-flex items-center rounded-pill border border-border bg-card px-2.5 py-1 text-11 text-muted-foreground"
                >
                  {t("shell.modelPolicy.ollama.starting")}
                </span>
              )}
              {!ollamaRunning && !startingOllama && ollamaFailure && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="models-start-ollama-btn"
                  onClick={() => void handleStartOllama(false)}
                >
                  {t("shell.modelPolicy.ollama.start")}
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
                {t("shell.modelPolicy.refreshStatus")}
              </Button>
            </div>
          </div>

          {!ollamaRunning && ollamaFailure === "missing" && (
            <p role="alert" className="rounded-card border border-border bg-muted px-3 py-2 text-12 text-foreground">
              {t("shell.modelPolicy.ollama.install")}
            </p>
          )}

          {activeDiskWarning && (
            <div
              role="alert"
              data-testid="catalog-disk-space-warning"
              className="flex items-start gap-2 rounded-card border border-warning-tint-foreground/30 bg-warning-tint px-3 py-2 text-11 text-warning-tint-foreground"
            >
              <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {activeDiskWarning.availableLabel &&
                activeDiskWarning.requiredLabel &&
                activeDiskWarning.shortfallLabel
                  ? t("shell.modelPolicy.diskWarning.detailed", {
                      available: activeDiskWarning.availableLabel,
                      required: activeDiskWarning.requiredLabel,
                      shortfall: activeDiskWarning.shortfallLabel,
                    })
                  : t("shell.modelPolicy.diskWarning.generic")}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", key: "shell.modelPolicy.filter.all", icon: Sparkles },
                { id: "llm", key: "shell.modelPolicy.filter.llm", icon: Sparkles },
                { id: "embedding", key: "shell.modelPolicy.filter.embedding", icon: Cpu },
                { id: "stt", key: "shell.modelPolicy.filter.stt", icon: Mic },
                { id: "ocr", key: "shell.modelPolicy.filter.ocr", icon: Sparkles },
                { id: "vision", key: "shell.modelPolicy.filter.vision", icon: ImageIcon },
                { id: "tts", key: "shell.modelPolicy.filter.tts", icon: Volume2 },
                { id: "image", key: "shell.modelPolicy.filter.image", icon: ImageIcon },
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
                  {t(cat.key)}
                </Button>
              );
            })}
          </div>

          <div className="space-y-2">
            {(catalogCategory === "all" || catalogCategory === "stt") &&
              modelsStatus?.voice?.sttReady && modelsStatus.voice.sttEngine === "sensevoice-small-int8" && (
                <p role="status" className="flex items-center gap-1.5 text-12 text-foreground">
                  <CheckCircle2 aria-hidden className="h-3.5 w-3.5 text-primary" />
                  {t("shell.modelPolicy.senseVoiceReady")}
                </p>
              )}
            {visibleCatalog.map((item) => {
              const progress = pullProgress[item.id];
              const requiresDrawingRuntime = item.runtimeId === "stable-diffusion-cpp";
              // An old completed pull can outlive the model files on disk.
              const weightsOnDisk = requiresDrawingRuntime
                ? modelsStatus?.catalog?.find((entry) => entry.id === item.id)?.installed
                : undefined;
              const isInstalled = weightsOnDisk !== undefined ? weightsOnDisk && !deletedOverrides[item.id] :
                installedSet.some((m) => m === item.id || m.startsWith(item.id)) ||
                progress?.status === "installed" ||
                progress?.status === "completed";
              const runtimeMissing = requiresDrawingRuntime && drawingRuntimeReady !== true;
              const isRec = recommendedSet.has(item.id);
              const isDownloading = !isInstalled && progress?.status === "downloading";
              const isPaused = !isInstalled && progress?.status === "paused";
              const isCancelled = !isInstalled && progress?.status === "cancelled";
              const isError = !isInstalled && progress?.status === "error";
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
                      <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-10 text-muted-foreground">
                        {formatCatalogModelTierLabel(item, locale)}
                      </span>
                      {isRec && (
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-10 font-semibold text-primary">
                          {t("shell.modelPolicy.card.recommended")}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-11 text-muted-foreground">
                      {formatCatalogModelReason(item, locale)}
                    </p>
                    {requiresDrawingRuntime && modelsStatus && (!isInstalled || runtimeMissing) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-11 text-muted-foreground">
                        <span role="status">
                          {drawingRuntimeReady === true
                            ? t("shell.modelPolicy.card.drawingRuntimeReady")
                            : modelsStatus.isolated_mode
                              ? t("shell.modelPolicy.card.drawingRuntimeIsolated")
                              : drawingRuntimeReady === false
                                ? t("shell.modelPolicy.card.drawingRuntimeMissing")
                                : t("shell.modelPolicy.card.drawingRuntimeUnknown")}
                        </span>
                        {canInstallDrawingRuntime && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={installingDrawingRuntime}
                            onClick={() => void handleInstallDrawingRuntime()}
                          >
                            <Download aria-hidden className="mr-1 h-3 w-3" />
                            {installingDrawingRuntime
                              ? t("shell.modelPolicy.card.installingDrawingRuntime")
                              : t("shell.modelPolicy.card.installDrawingRuntime")}
                          </Button>
                        )}
                        {canInstallDrawingRuntime && drawingRuntimeError && (
                          <span role="alert" className="break-all text-destructive">
                            {renderLocalizedNotice(drawingRuntimeError, t)}
                          </span>
                        )}
                      </div>
                    )}
                    {(isDownloading || isPaused || isCancelled || isError) &&
                      typeof progressPercent === "number" && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className={isError ? "h-full bg-destructive" : "h-full bg-primary"}
                              style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
                            />
                          </div>
                          <span className="text-10 text-muted-foreground">
                            {progressPercent}%
                            {typeof speedBps === "number" && speedBps > 0 && isDownloading
                              ? ` · ${(speedBps / (1024 * 1024)).toFixed(1)} MB/s`
                              : ""}
                            {isPaused ? t("shell.modelPolicy.card.pausedSuffix") : ""}
                            {isCancelled ? t("shell.modelPolicy.card.cancelledSuffix") : ""}
                            {isError ? t("shell.modelPolicy.card.errorSuffix") : ""}
                          </span>
                        </div>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button size="xs" variant="outline" asChild>
                      <Link
                        href={`/model-labs/${encodeURIComponent(item.id.replace(/:/g, "-"))}`}
                        data-testid={`catalog-lab-link-${testSuffix}`}
                        prefetch={false}
                      >
                        {locale === "en" ? "Demo & Test" : "演示与测试"}
                      </Link>
                    </Button>
                    {isInstalled ? (
                      <>
                        {!runtimeMissing && <span className="inline-flex items-center gap-1 text-11 font-semibold text-primary">
                          <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
                          {t("shell.modelPolicy.card.ready")}
                        </span>}
                        {!runtimeMissing && <Button
                          type="button"
                          size="xs"
                          variant={isAssigned ? "primary" : "outline"}
                          onClick={() => {
                            handleUpdateSlot(item.slotId, { target: "local", modelId: item.id });
                            setModelNotice({
                              key: "shell.modelPolicy.modelNotice.slotAssigned",
                              params: { slot: item.slotId, model: item.id },
                            });
                          }}
                        >
                          {isAssigned
                            ? t("shell.modelPolicy.card.assignedSlot")
                            : t("shell.modelPolicy.card.setAsDefault")}
                        </Button>}
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-testid={`catalog-delete-${testSuffix}`}
                          onClick={() => void handleDeleteModel(item.id)}
                        >
                          <Trash2 aria-hidden className="mr-1 h-3 w-3" />
                          {t("shell.modelPolicy.card.delete")}
                        </Button>
                      </>
                    ) : isDownloading ? (
                      <>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          data-testid={`catalog-pause-${testSuffix}`}
                          onClick={() => void handlePauseModel(item.id)}
                        >
                          <Pause aria-hidden className="mr-1 h-3 w-3" />
                          {t("shell.modelPolicy.card.pause")}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-testid={`catalog-cancel-${testSuffix}`}
                          onClick={() => void handleCancelModel(item.id)}
                        >
                          <XCircle aria-hidden className="mr-1 h-3 w-3" />
                          {t("shell.modelPolicy.card.cancel")}
                        </Button>
                      </>
                    ) : isPaused ? (
                      <>
                        <Button
                          type="button"
                          size="xs"
                          variant="primary"
                          data-testid={`catalog-resume-${testSuffix}`}
                          onClick={() => void handlePullModel(item.id)}
                        >
                          <Play aria-hidden className="mr-1 h-3 w-3" />
                          {t("shell.modelPolicy.card.resume")}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-testid={`catalog-cancel-${testSuffix}`}
                          onClick={() => void handleCancelModel(item.id)}
                        >
                          <XCircle aria-hidden className="mr-1 h-3 w-3" />
                          {t("shell.modelPolicy.card.cancel")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="primary"
                        data-testid={`catalog-pull-${testSuffix}`}
                        onClick={() => void handlePullModel(item.id)}
                      >
                        <Download aria-hidden className="mr-1 h-3 w-3" />
                        {t("shell.modelPolicy.card.download")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {renderedModelNotice && (
            <p role="status" data-testid="catalog-notice" className="text-11 text-muted-foreground">
              {renderedModelNotice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
