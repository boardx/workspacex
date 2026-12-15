"use client";

/**
 * Model Configuration & Routing Policy Client + AIDT Multimodal Catalog.
 *
 * Single source of truth for policy schemas and slot resolution comes from
 * `@repo/contracts/runtime-execution` (ADR-020).
 *
 * Security invariant:
 * - Plaintext BYOK `apiKey` is NEVER stored in `localStorage` or echoed in GET responses.
 * - Default policy when unauthenticated / offline is `local-only` (zero cloud egress).
 */
import {
  MODEL_CAPABILITY_SLOT_META,
  MODEL_COST_TIER_BADGES,
  MODEL_POLICY_PRESETS,
  ModelCapabilitySlotIdSchema,
  ModelCostTierSchema,
  ModelPolicyPresetSchema,
  ModelRoutingPolicySchema,
  ModelRoutingPolicyUpdateSchema,
  createDefaultPolicyForPreset,
  createDefaultSlotsForPreset,
  currentMonthKey,
  maskApiKey,
  resolvePolicyCapabilitySlot,
  resolveSlotPolicy,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
  type ModelRoutingPolicyUpdate,
  type ModelSlotConfig,
  type SlotPolicyResolution,
} from "@repo/contracts/runtime-execution";

export {
  MODEL_CAPABILITY_SLOT_META,
  MODEL_COST_TIER_BADGES,
  MODEL_POLICY_PRESETS,
  ModelCapabilitySlotIdSchema,
  ModelCostTierSchema,
  ModelPolicyPresetSchema,
  ModelRoutingPolicySchema,
  ModelRoutingPolicyUpdateSchema,
  createDefaultPolicyForPreset,
  createDefaultSlotsForPreset,
  currentMonthKey,
  maskApiKey,
  resolvePolicyCapabilitySlot,
  resolveSlotPolicy,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
  type ModelRoutingPolicyUpdate,
  type SlotPolicyResolution,
};

export const MODEL_POLICY_STORAGE_KEY = "wsx.modelRoutingPolicy.v1";
export const MODEL_POLICY_CHANGED_EVENT = "wsx:model-policy-changed";

export type MultimodalCategory = "llm" | "embedding" | "stt" | "tts" | "ocr" | "vision" | "image";

export interface MultimodalCatalogModel {
  readonly id: string;
  readonly displayName: string;
  readonly category: MultimodalCategory;
  readonly slotId: ModelCapabilitySlotId;
  readonly sizeLabel: string;
  readonly installTier: "default" | "recommended" | "optional";
  readonly installTierLabel: string;
  readonly resumable: boolean;
  readonly sourceKind: "ollama" | "huggingface";
  readonly reasonZh: string;
  readonly reasonEn: string;
  readonly appleSiliconOnly?: boolean;
}

export const MULTIMODAL_MODEL_CATALOG: readonly MultimodalCatalogModel[] = [
  {
    id: "qwen3.5:4b",
    displayName: "Qwen3.5 4B Q4",
    category: "llm",
    slotId: "chat.fast",
    sizeLabel: "3.39 GB",
    installTier: "default",
    installTierLabel: "基础包（提示安装）",
    resumable: true,
    sourceKind: "ollama",
    reasonZh: "基础包，沿用 Ollama 实测构建。兼容的视觉构建也可用于读图（安装包不内置）",
    reasonEn: "Base pack via Ollama for chat, notes & vision (prompted on first use)",
  },
  {
    id: "qwen3-embedding:0.6b",
    displayName: "Qwen3-Embedding 0.6B Q8",
    category: "embedding",
    slotId: "embedding",
    sizeLabel: "639.15 MB",
    installTier: "default",
    installTierLabel: "基础包（提示安装）",
    resumable: true,
    sourceKind: "ollama",
    reasonZh: "基础包，语义与关键词联合召回（安装包不内置）",
    reasonEn: "Base pack: bilingual semantic + keyword retrieval",
  },
  {
    id: "qwen3-asr-0.6b-int8",
    displayName: "Qwen3-ASR 0.6B INT8",
    category: "stt",
    slotId: "audio.asr",
    sizeLabel: "878.70 MB",
    installTier: "recommended",
    installTierLabel: "中文增强",
    resumable: true,
    sourceKind: "huggingface",
    reasonZh: "中文增强，sherpa-onnx 压缩包。复转结果与原音可对照",
    reasonEn: "Chinese enhancement: offline sherpa-onnx post-recording transcription",
  },
  {
    id: "pp-ocrv5-mobile",
    displayName: "PP-OCRv5 mobile",
    category: "ocr",
    slotId: "vision.ocr",
    sizeLabel: "21.75 MB",
    installTier: "recommended",
    installTierLabel: "中文增强",
    resumable: true,
    sourceKind: "huggingface",
    reasonZh: "中文增强，包含检测、识别及配置。保留页码和文字位置",
    reasonEn: "Chinese enhancement: scan & sticky-note OCR with layout coordinates",
  },
  {
    id: "u2netp",
    displayName: "U²-NetP",
    category: "vision",
    slotId: "vision.ocr",
    sizeLabel: "4.57 MB",
    installTier: "recommended",
    installTierLabel: "图像增强",
    resumable: true,
    sourceKind: "huggingface",
    reasonZh: "ONNX Runtime，一键去背景，保留原图和可撤销掩膜",
    reasonEn: "One-click background removal with reversible mask (ONNX Runtime)",
  },
  {
    id: "flux2-klein-4b",
    displayName: "FLUX.2 Klein 4B Q4",
    category: "image",
    slotId: "image.generate",
    sizeLabel: "5.21 GB",
    installTier: "optional",
    installTierLabel: "按设备选装",
    resumable: true,
    sourceKind: "huggingface",
    reasonZh: "按设备选装，手绘分镜及参考图修改（含扩散模型、文本编码器和解码器）",
    reasonEn: "Optional by device: storyboard & reference image editing",
  },
  {
    id: "qwen3-tts-0.6b-customvoice",
    displayName: "Qwen3-TTS 0.6B CustomVoice",
    category: "tts",
    slotId: "audio.asr",
    sizeLabel: "2.49 GB",
    installTier: "optional",
    installTierLabel: "按需下载",
    resumable: true,
    sourceKind: "huggingface",
    reasonZh: "按需下载，中文朗读与原型配音（含主模型和语音 tokenizer）",
    reasonEn: "On-demand: Chinese voiceover & prototype narration",
  },
  {
    id: "depth-anything-v2-small",
    displayName: "Depth Anything V2 Small",
    category: "vision",
    slotId: "vision.ocr",
    sizeLabel: "99.17 MB",
    installTier: "optional",
    installTierLabel: "按需下载",
    resumable: true,
    sourceKind: "huggingface",
    reasonZh: "按需下载，单图空间分层草图，推断相对深度并由用户调整",
    reasonEn: "On-demand: single-image relative depth spatial layering",
  },
];

export interface CoreHardwareRecommendation {
  readonly id: string;
  readonly role?: string;
  readonly size?: string;
  readonly reason_zh?: string;
  readonly reason_en?: string;
}

export interface CoreModelsStatusPayload {
  readonly ok?: boolean;
  readonly ollama_running?: boolean;
  readonly models?: readonly string[];
  readonly installed?: readonly string[];
  readonly catalog?: ReadonlyArray<{
    readonly id: string;
    readonly installed?: boolean;
    readonly ready?: boolean;
    readonly status?: string;
  }>;
  readonly pulls?: Record<string, CoreModelPullProgress>;
  readonly voice?: {
    readonly sttReady?: boolean;
    readonly ttsReady?: boolean;
    readonly sttEngine?: string | null;
    readonly ttsEngine?: string | null;
  };
  readonly hardware?: {
    readonly chip: string;
    readonly ram_gb: number;
    readonly tier: string;
    readonly recommended_models?: readonly CoreHardwareRecommendation[];
  };
}

export interface CoreModelPullProgress {
  readonly model: string;
  readonly status: "idle" | "downloading" | "paused" | "completed" | "installed" | "error";
  readonly completedBytes?: number;
  readonly totalBytes?: number;
  readonly speedBps?: number;
  readonly downloaded_bytes?: number;
  readonly total_bytes?: number;
  readonly speed_bps?: number;
  readonly percent?: number;
  readonly resumable?: boolean;
  readonly message?: string;
  readonly error?: string | null;
}

export function normalizeCorePullProgress(
  raw: Partial<CoreModelPullProgress> & { readonly model?: string },
  fallbackModel?: string,
): CoreModelPullProgress {
  const completedBytes = raw.downloaded_bytes ?? raw.completedBytes;
  const totalBytes = raw.total_bytes ?? raw.totalBytes;
  const speedBps = raw.speed_bps ?? raw.speedBps;
  const computedPercent =
    typeof raw.percent === "number"
      ? raw.percent
      : typeof completedBytes === "number" && typeof totalBytes === "number" && totalBytes > 0
        ? Math.min(100, Math.round((completedBytes / totalBytes) * 100))
        : undefined;
  return {
    model: raw.model ?? fallbackModel ?? "",
    status: raw.status ?? "idle",
    completedBytes,
    totalBytes,
    speedBps,
    downloaded_bytes: completedBytes,
    total_bytes: totalBytes,
    speed_bps: speedBps,
    percent: computedPercent,
    resumable: raw.resumable,
    message: raw.message,
    error: raw.error ?? null,
  };
}

export interface PolicyTransportOptions {
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly storage?: Storage;
}

function resolveBaseUrl(baseUrl?: string): string {
  return baseUrl ? baseUrl.replace(/\/+$/, "") : "";
}

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readCachedModelRoutingPolicy(storage?: Storage): ModelRoutingPolicy {
  const store = resolveStorage(storage);
  if (!store) return createDefaultPolicyForPreset("local-only");
  try {
    const raw = store.getItem(MODEL_POLICY_STORAGE_KEY);
    if (!raw) return createDefaultPolicyForPreset("local-only");
    const parsed = ModelRoutingPolicySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : createDefaultPolicyForPreset("local-only");
  } catch {
    return createDefaultPolicyForPreset("local-only");
  }
}

export function writeCachedModelRoutingPolicy(
  policy: ModelRoutingPolicy,
  storage?: Storage,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    // Strip any stray key defensively — never store plaintext apiKey.
    const sanitized: ModelRoutingPolicy = {
      ...policy,
      byok: {
        enabled: policy.byok.enabled,
        provider: policy.byok.provider,
        endpoint: policy.byok.endpoint ?? null,
        model: policy.byok.model ?? null,
        apiKeyConfigured: policy.byok.apiKeyConfigured,
        apiKeyMasked: policy.byok.apiKeyMasked ?? null,
      },
    };
    store.setItem(MODEL_POLICY_STORAGE_KEY, JSON.stringify(sanitized));
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent(MODEL_POLICY_CHANGED_EVENT, { detail: sanitized }),
      );
    }
  } catch {
    /* ignore storage quota failures */
  }
}

export function subscribeModelPolicyChange(
  listener: (policy: ModelRoutingPolicy) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<ModelRoutingPolicy>).detail;
    if (detail) {
      listener(detail);
      return;
    }
    listener(readCachedModelRoutingPolicy());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === MODEL_POLICY_STORAGE_KEY) {
      listener(readCachedModelRoutingPolicy());
    }
  };
  window.addEventListener(MODEL_POLICY_CHANGED_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(MODEL_POLICY_CHANGED_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

export function applyPolicyUpdateLocally(
  current: ModelRoutingPolicy,
  update: ModelRoutingPolicyUpdate,
): ModelRoutingPolicy {
  const nextPreset = update.preset ?? current.preset;
  const presetChanged = update.preset !== undefined && update.preset !== current.preset;
  const baseSlots = presetChanged
    ? createDefaultSlotsForPreset(nextPreset)
    : current.slots;

  const mergedSlots: Record<ModelCapabilitySlotId, ModelSlotConfig> = {
    "chat.fast": { ...baseSlots["chat.fast"], ...(update.slots?.["chat.fast"] ?? {}) },
    "chat.reasoning": { ...baseSlots["chat.reasoning"], ...(update.slots?.["chat.reasoning"] ?? {}) },
    "audio.asr": { ...baseSlots["audio.asr"], ...(update.slots?.["audio.asr"] ?? {}) },
    embedding: { ...baseSlots.embedding, ...(update.slots?.embedding ?? {}) },
    "vision.ocr": { ...baseSlots["vision.ocr"], ...(update.slots?.["vision.ocr"] ?? {}) },
    "image.generate": { ...baseSlots["image.generate"], ...(update.slots?.["image.generate"] ?? {}) },
  };

  for (const key of ModelCapabilitySlotIdSchema.options) {
    const slot = mergedSlots[key];
    if (nextPreset === "local-only") {
      mergedSlots[key] = {
        ...slot,
        target: "local",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToCloud: false,
      };
    } else {
      mergedSlots[key] = {
        ...slot,
        costBadge: MODEL_COST_TIER_BADGES[slot.costTier],
      };
    }
  }

  const clearKey = Boolean(update.byok?.clearApiKey);
  const newRawKey = update.byok?.apiKey?.trim();
  const apiKeyConfigured = clearKey
    ? false
    : newRawKey
      ? true
      : current.byok.apiKeyConfigured;
  const apiKeyMasked = clearKey
    ? null
    : newRawKey
      ? maskApiKey(newRawKey)
      : current.byok.apiKeyMasked;

  const currentMonth = currentMonthKey();
  const rolledUsed =
    current.budget.resetMonth === currentMonth ? current.budget.usedTokens : 0;

  return {
    version: 1,
    preset: nextPreset,
    slots: mergedSlots,
    byok: {
      enabled: update.byok?.enabled ?? current.byok.enabled,
      provider: update.byok?.provider ?? current.byok.provider,
      endpoint:
        update.byok?.endpoint !== undefined ? update.byok.endpoint : current.byok.endpoint,
      model: update.byok?.model !== undefined ? update.byok.model : current.byok.model,
      apiKeyConfigured,
      apiKeyMasked,
    },
    budget: {
      limitTokens:
        update.budget?.limitTokens !== undefined
          ? update.budget.limitTokens
          : presetChanged && nextPreset === "local-only"
            ? null
            : presetChanged && current.budget.limitTokens === null
              ? 2_000_000
              : current.budget.limitTokens,
      usedTokens: update.budget?.usedTokens ?? rolledUsed,
      resetMonth: update.budget?.resetMonth ?? currentMonth,
      autoDowngradeToLocal:
        update.budget?.autoDowngradeToLocal ?? current.budget.autoDowngradeToLocal,
    },
    privacyLock: {
      lockLocalAttachments:
        update.privacyLock?.lockLocalAttachments ?? current.privacyLock.lockLocalAttachments,
      blockCloudForSensitiveDocs:
        update.privacyLock?.blockCloudForSensitiveDocs ??
        current.privacyLock.blockCloudForSensitiveDocs,
    },
    fallbackRules: {
      onLocalUnavailable:
        nextPreset === "local-only"
          ? "fail"
          : (update.fallbackRules?.onLocalUnavailable ??
              current.fallbackRules.onLocalUnavailable),
      onCloudUnavailable:
        update.fallbackRules?.onCloudUnavailable ?? current.fallbackRules.onCloudUnavailable,
      requireCloudAuthorization:
        update.fallbackRules?.requireCloudAuthorization ??
        current.fallbackRules.requireCloudAuthorization,
    },
    updatedAt: new Date().toISOString(),
  };
}

export async function loadModelRoutingPolicy(
  options: PolicyTransportOptions = {},
): Promise<ModelRoutingPolicy> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const cached = readCachedModelRoutingPolicy(options.storage);
  if (typeof fetchFn !== "function") return cached;

  const base = resolveBaseUrl(options.baseUrl);
  try {
    const resp = await fetchFn(`${base}/v1/runtime/policy`, { method: "GET" });
    if (!resp.ok) return cached;
    const json = (await resp.json()) as { ok?: boolean; policy?: unknown };
    const parsed = ModelRoutingPolicySchema.safeParse(json?.policy);
    if (parsed.success) {
      writeCachedModelRoutingPolicy(parsed.data, options.storage);
      return parsed.data;
    }
    return cached;
  } catch {
    return cached;
  }
}

export async function saveModelRoutingPolicy(
  update: ModelRoutingPolicyUpdate,
  options: PolicyTransportOptions = {},
): Promise<{
  readonly ok: boolean;
  readonly policy: ModelRoutingPolicy;
  readonly persistedRemotely: boolean;
  readonly error?: string;
}> {
  const current = readCachedModelRoutingPolicy(options.storage);
  const optimistic = applyPolicyUpdateLocally(current, update);
  writeCachedModelRoutingPolicy(optimistic, options.storage);

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { ok: true, policy: optimistic, persistedRemotely: false };
  }

  const base = resolveBaseUrl(options.baseUrl);
  try {
    const resp = await fetchFn(`${base}/v1/runtime/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    });
    if (!resp.ok) {
      return {
        ok: true,
        policy: optimistic,
        persistedRemotely: false,
        error: `HTTP_${resp.status}`,
      };
    }
    const json = (await resp.json()) as { ok?: boolean; policy?: unknown };
    const parsed = ModelRoutingPolicySchema.safeParse(json?.policy);
    if (parsed.success) {
      writeCachedModelRoutingPolicy(parsed.data, options.storage);
      return { ok: true, policy: parsed.data, persistedRemotely: true };
    }
    return { ok: true, policy: optimistic, persistedRemotely: true };
  } catch {
    return { ok: true, policy: optimistic, persistedRemotely: false };
  }
}

export async function fetchCoreModelsStatus(
  options: PolicyTransportOptions = {},
): Promise<CoreModelsStatusPayload | null> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return null;
  const base = resolveBaseUrl(options.baseUrl);
  try {
    const resp = await fetchFn(`${base}/_core/models/status`, { method: "GET" });
    if (!resp.ok) return null;
    return (await resp.json()) as CoreModelsStatusPayload;
  } catch {
    return null;
  }
}

export async function fetchCorePullStatus(
  options: PolicyTransportOptions = {},
): Promise<Record<string, CoreModelPullProgress>> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return {};
  const base = resolveBaseUrl(options.baseUrl);
  try {
    const resp = await fetchFn(`${base}/_core/models/pull/status`, { method: "GET" });
    if (!resp.ok) return {};
    const json = (await resp.json()) as {
      pulls?: Record<string, Partial<CoreModelPullProgress>> | Array<Partial<CoreModelPullProgress>>;
      items?: Array<Partial<CoreModelPullProgress>>;
    };
    if (Array.isArray(json.pulls)) {
      return Object.fromEntries(
        json.pulls
          .map((p) => normalizeCorePullProgress(p))
          .filter((p) => p.model.length > 0)
          .map((p) => [p.model, p]),
      );
    }
    if (Array.isArray(json.items)) {
      return Object.fromEntries(
        json.items
          .map((p) => normalizeCorePullProgress(p))
          .filter((p) => p.model.length > 0)
          .map((p) => [p.model, p]),
      );
    }
    if (json.pulls && typeof json.pulls === "object") {
      return Object.fromEntries(
        Object.entries(json.pulls).map(([key, val]) => [
          key,
          normalizeCorePullProgress(val ?? {}, key),
        ]),
      );
    }
    return {};
  } catch {
    return {};
  }
}

export async function pullCoreModel(
  modelId: string,
  options: PolicyTransportOptions = {},
): Promise<{ readonly ok: boolean; readonly error?: string }> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return { ok: false, error: "FETCH_UNAVAILABLE" };
  const base = resolveBaseUrl(options.baseUrl);
  try {
    const resp = await fetchFn(`${base}/_core/models/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: modelId, resumable: true }),
    });
    if (!resp.ok) return { ok: false, error: `HTTP_${resp.status}` };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "CORE_UNAVAILABLE",
    };
  }
}

export async function pauseCoreModelPull(
  modelId: string,
  options: PolicyTransportOptions = {},
): Promise<{ readonly ok: boolean }> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return { ok: false };
  const base = resolveBaseUrl(options.baseUrl);
  try {
    const resp = await fetchFn(`${base}/_core/models/pull/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: modelId }),
    });
    return { ok: resp.ok };
  } catch {
    return { ok: false };
  }
}
