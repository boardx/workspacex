"use client";

/**
 * Model Configuration & Routing Policy Client + v0.3.22 8-Model Multimodal Catalog.
 *
 * Policy schemas and slot resolution build on `@repo/contracts/runtime-execution`
 * (ADR-020), with local `chat.reasoning` fallback updated to `qwen3.5:4b` (matching
 * `v0.3.22` / `RC-02` where `qwen3.5:9b` is no longer in the default local manifest)
 * while keeping all Dec 2026 cloud model IDs (`qwen4-max`, `claude-opus-5-5`, etc.) intact.
 *
 * Desktop lifecycle controller, disk-space preflight parser, and policy action guards
 * live in `./desktop-model-lifecycle.ts` (keeping both modules well below 2,000 lines)
 * and are 100% re-exported here.
 *
 * Security invariant:
 * - Plaintext BYOK `apiKey` is NEVER stored in `localStorage` or echoed in GET responses.
 * - Default policy when unauthenticated / offline is `local-only` (zero cloud egress).
 */
import {
  MODEL_CAPABILITY_SLOT_META as CONTRACT_MODEL_CAPABILITY_SLOT_META,
  MODEL_COST_TIER_BADGES,
  MODEL_POLICY_PRESETS,
  ModelCapabilitySlotIdSchema,
  ModelCostTierSchema,
  ModelPolicyPresetSchema,
  ModelRoutingPolicySchema,
  ModelRoutingPolicyUpdateSchema,
  createDefaultPolicyForPreset as contractCreateDefaultPolicyForPreset,
  createDefaultSlotsForPreset as contractCreateDefaultSlotsForPreset,
  currentMonthKey,
  maskApiKey,
  resolvePolicyCapabilitySlot,
  resolveSlotPolicy as contractResolveSlotPolicy,
  type ExecutionTarget,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelPolicyPreset,
  type ModelPolicySlotsMap,
  type ModelRoutingPolicy,
  type ModelRoutingPolicyUpdate,
  type ModelSlotConfig,
  type SlotPolicyResolution,
} from "@repo/contracts/runtime-execution";
import {
  AIDT_PRESET_POLICY_LABELS,
  createModelLifecycleController,
  evaluateAidtCloudSelection,
  evaluateModelActionPolicyGuard,
  parseDiskSpaceWarning,
  type AidtCloudAuditFlags,
  type AidtCloudAuthorizationBinding,
  type AidtCloudPolicyDecision,
  type AidtCloudPolicyDecisionReason,
  type AidtCloudPolicyRequest,
  type AidtCloudSelectionMode,
  type AidtCloudVisibilityBadge,
  type AidtPresetPolicyLabel,
  type CloudModelSelectionGuardRequest,
  type DiskSpaceWarning,
  type DiskSpaceWarningInput,
  type LocalModelActionGuardRequest,
  type LocalModelLifecycleAction,
  type ModelActionPolicyGuardDecision,
  type ModelActionPolicyGuardRequest,
  type ModelLifecycleController,
  type ModelLifecycleControllerDeps,
  type ModelLifecycleControllerError,
  type ModelLifecycleControllerState,
  type ModelLifecyclePhase,
} from "./desktop-model-lifecycle";

export const DEFAULT_LOCAL_REASONING_MODEL = "qwen3.5:4b";

export const MODEL_CAPABILITY_SLOT_META: typeof CONTRACT_MODEL_CAPABILITY_SLOT_META = {
  ...CONTRACT_MODEL_CAPABILITY_SLOT_META,
  "chat.reasoning": {
    ...CONTRACT_MODEL_CAPABILITY_SLOT_META["chat.reasoning"],
    defaultLocalModel: DEFAULT_LOCAL_REASONING_MODEL,
  },
};

export function createDefaultSlotsForPreset(
  preset: ModelPolicyPreset,
): ModelPolicySlotsMap {
  const base = contractCreateDefaultSlotsForPreset(preset);
  const reasoning = base["chat.reasoning"];
  if (reasoning.target === "local" && reasoning.modelId === "qwen3.5:9b") {
    return {
      ...base,
      "chat.reasoning": {
        ...reasoning,
        modelId: DEFAULT_LOCAL_REASONING_MODEL,
      },
    };
  }
  return base;
}

export function createDefaultPolicyForPreset(
  preset: ModelPolicyPreset = "local-only",
  now: Date = new Date(),
): ModelRoutingPolicy {
  const base = contractCreateDefaultPolicyForPreset(preset, now);
  return {
    ...base,
    slots: createDefaultSlotsForPreset(preset),
  };
}

export function resolveSlotPolicy(
  input: Parameters<typeof contractResolveSlotPolicy>[0],
): SlotPolicyResolution {
  const resolved = contractResolveSlotPolicy(input);
  const configuredReasoning = input.policy.slots["chat.reasoning"];
  const userExplicitlyConfigured9b =
    configuredReasoning.target === "local" &&
    configuredReasoning.modelId === "qwen3.5:9b";
  if (
    resolved.slotId === "chat.reasoning" &&
    resolved.target === "local" &&
    resolved.modelId === "qwen3.5:9b" &&
    !userExplicitlyConfigured9b
  ) {
    return {
      ...resolved,
      modelId: DEFAULT_LOCAL_REASONING_MODEL,
    };
  }
  return resolved;
}

export {
  AIDT_PRESET_POLICY_LABELS,
  MODEL_COST_TIER_BADGES,
  MODEL_POLICY_PRESETS,
  ModelCapabilitySlotIdSchema,
  ModelCostTierSchema,
  ModelPolicyPresetSchema,
  ModelRoutingPolicySchema,
  ModelRoutingPolicyUpdateSchema,
  createModelLifecycleController,
  currentMonthKey,
  evaluateAidtCloudSelection,
  evaluateModelActionPolicyGuard,
  maskApiKey,
  parseDiskSpaceWarning,
  resolvePolicyCapabilitySlot,
  type AidtCloudAuditFlags,
  type AidtCloudAuthorizationBinding,
  type AidtCloudPolicyDecision,
  type AidtCloudPolicyDecisionReason,
  type AidtCloudPolicyRequest,
  type AidtCloudSelectionMode,
  type AidtCloudVisibilityBadge,
  type AidtPresetPolicyLabel,
  type CloudModelSelectionGuardRequest,
  type DiskSpaceWarning,
  type DiskSpaceWarningInput,
  type ExecutionTarget,
  type LocalModelActionGuardRequest,
  type LocalModelLifecycleAction,
  type ModelActionPolicyGuardDecision,
  type ModelActionPolicyGuardRequest,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelLifecycleController,
  type ModelLifecycleControllerDeps,
  type ModelLifecycleControllerError,
  type ModelLifecycleControllerState,
  type ModelLifecyclePhase,
  type ModelPolicyPreset,
  type ModelPolicySlotsMap,
  type ModelRoutingPolicy,
  type ModelRoutingPolicyUpdate,
  type ModelSlotConfig,
  type SlotPolicyResolution,
};

export const MODEL_POLICY_STORAGE_KEY = "wsx.modelRoutingPolicy.v1";
export const MODEL_POLICY_CHANGED_EVENT = "wsx:model-policy-changed";

export type MultimodalCategory =
  | "llm"
  | "embedding"
  | "stt"
  | "tts"
  | "ocr"
  | "vision"
  | "image"
  | "runtime";

export const MULTIMODAL_CATEGORIES: ReadonlySet<MultimodalCategory> = new Set([
  "llm",
  "embedding",
  "stt",
  "tts",
  "ocr",
  "vision",
  "image",
  "runtime",
]);

export type ModelDownloadErrorCode =
  | "INSUFFICIENT_DISK_SPACE"
  | "SHA256_MISMATCH"
  | "INVALID_CONTENT_RANGE"
  | "SIZE_MISMATCH"
  | "MISSING_TRUSTED_SHA256"
  | "INVALID_SHA256_FORMAT"
  | "MODEL_NOT_FOUND"
  | "INVALID_MODEL_ID"
  | "INVALID_RECEIPT"
  | "ISOLATED_MODE_BLOCKED"
  | "TASK_STOP_TIMEOUT"
  | "CLEANUP_FAILED"
  | "OLLAMA_DELETE_UNSUPPORTED"
  | "NETWORK_ERROR"
  | "UNKNOWN_ERROR";

const MODEL_DOWNLOAD_ERROR_CODES: ReadonlySet<ModelDownloadErrorCode> = new Set([
  "INSUFFICIENT_DISK_SPACE",
  "SHA256_MISMATCH",
  "INVALID_CONTENT_RANGE",
  "SIZE_MISMATCH",
  "MISSING_TRUSTED_SHA256",
  "INVALID_SHA256_FORMAT",
  "MODEL_NOT_FOUND",
  "INVALID_MODEL_ID",
  "INVALID_RECEIPT",
  "ISOLATED_MODE_BLOCKED",
  "TASK_STOP_TIMEOUT",
  "CLEANUP_FAILED",
  "OLLAMA_DELETE_UNSUPPORTED",
  "NETWORK_ERROR",
  "UNKNOWN_ERROR",
]);

const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;

export function normalizeValidSha256(value: unknown): string | undefined {
  if (typeof value !== "string" || !SHA256_HEX_RE.test(value)) return undefined;
  return value.toLowerCase();
}

function parseSha256Metadata(value: unknown): {
  readonly sha256?: string;
  readonly sha256Invalid?: boolean;
} {
  if (value === undefined || value === null) return {};
  const normalized = normalizeValidSha256(value);
  return normalized !== undefined ? { sha256: normalized } : { sha256Invalid: true };
}

function normalizeRuntimeId(camel: unknown, snake: unknown): string | undefined {
  const raw = camel ?? snake;
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : undefined;
}

export function normalizeModelDownloadErrorCode(
  code: unknown,
): ModelDownloadErrorCode | undefined {
  if (typeof code !== "string") return undefined;
  const normalized = code.trim().toUpperCase() as ModelDownloadErrorCode;
  return MODEL_DOWNLOAD_ERROR_CODES.has(normalized) ? normalized : undefined;
}

function normalizeMultimodalCategory(
  category: unknown,
): MultimodalCategory | undefined {
  if (typeof category !== "string") return undefined;
  const normalized = category.trim().toLowerCase() as MultimodalCategory;
  return MULTIMODAL_CATEGORIES.has(normalized) ? normalized : undefined;
}

export function toFiniteNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value === 0 ? 0 : value;
}

export function isValidCoreModelId(modelId: unknown): modelId is string {
  if (typeof modelId !== "string") return false;
  const trimmed = modelId.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.startsWith("/") || trimmed.includes("\\")) return false;
  if (trimmed.includes("..")) return false;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false;
  return true;
}

export interface MultimodalCatalogModel {
  readonly id: string;
  readonly displayName: string;
  readonly category: MultimodalCategory;
  readonly slotId: ModelCapabilitySlotId;
  readonly sizeLabel: string;
  readonly installTier: "default" | "recommended" | "optional";
  readonly installTierLabel: string;
  readonly installTierLabelEn: string;
  readonly resumable: boolean;
  readonly sourceKind: "ollama" | "huggingface";
  readonly repo?: string;
  readonly reasonZh: string;
  readonly reasonEn: string;
  readonly appleSiliconOnly?: boolean;
  readonly sha256?: string;
  readonly runtimeId?: string;
}

export const LOCAL_ONLY_MODEL_IDS: ReadonlySet<string> = new Set([
  "qwen3.5:4b",
  "qwen3-asr-0.6b-int8",
  "qwen3-embedding:0.6b",
  "pp-ocrv5-mobile",
  "flux2-klein-4b",
]);

export const MULTIMODAL_MODEL_CATALOG: readonly MultimodalCatalogModel[] = [
  {
    id: "qwen3.5:4b",
    displayName: "Qwen3.5 4B Q4",
    category: "llm",
    slotId: "chat.fast",
    sizeLabel: "3.39 GB",
    installTier: "default",
    installTierLabel: "基础包（提示安装）",
    installTierLabelEn: "Base Pack (Prompted)",
    resumable: true,
    sourceKind: "ollama",
    reasonZh: "基础包，沿用 Ollama 实测构建。兼容的视觉构建也可用于读图（安装包不内置）",
    reasonEn: "Base pack via Ollama for chat, notes & vision (prompted on first use)",
    runtimeId: "ollama",
  },
  {
    id: "qwen3-embedding:0.6b",
    displayName: "Qwen3-Embedding 0.6B Q8",
    category: "embedding",
    slotId: "embedding",
    sizeLabel: "639.15 MB",
    installTier: "default",
    installTierLabel: "基础包（提示安装）",
    installTierLabelEn: "Base Pack (Prompted)",
    resumable: true,
    sourceKind: "ollama",
    reasonZh: "基础包，语义与关键词联合召回（安装包不内置）",
    reasonEn: "Base pack: bilingual semantic + keyword retrieval",
    runtimeId: "ollama",
  },
  {
    id: "qwen3-asr-0.6b-int8",
    displayName: "Qwen3-ASR 0.6B INT8",
    category: "stt",
    slotId: "audio.asr",
    sizeLabel: "969.98 MB",
    installTier: "recommended",
    installTierLabel: "中文增强",
    installTierLabelEn: "Bilingual Speech Pack",
    resumable: true,
    sourceKind: "huggingface",
    repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
    reasonZh: "中文增强，sherpa-onnx 压缩包。复转结果与原音可对照",
    reasonEn: "Bilingual enhancement: offline sherpa-onnx post-recording transcription",
    runtimeId: "sherpa-onnx",
  },
  {
    id: "pp-ocrv5-mobile",
    displayName: "PP-OCRv5 mobile",
    category: "ocr",
    slotId: "vision.ocr",
    sizeLabel: "21.58 MB",
    installTier: "recommended",
    installTierLabel: "中文增强",
    installTierLabelEn: "Document OCR Pack",
    resumable: true,
    sourceKind: "huggingface",
    repo: "PaddlePaddle/PP-OCRv5_mobile_det_onnx",
    reasonZh: "中文增强，包含检测、识别及配置。保留页码和文字位置",
    reasonEn: "Multilingual OCR: scan & sticky-note detection with layout coordinates",
    runtimeId: "onnxruntime",
  },
  {
    id: "u2netp",
    displayName: "U²-NetP",
    category: "vision",
    slotId: "vision.ocr",
    sizeLabel: "4.58 MB",
    installTier: "recommended",
    installTierLabel: "图像增强",
    installTierLabelEn: "Vision Enhancement",
    resumable: true,
    sourceKind: "huggingface",
    repo: "BritishWerewolf/U-2-Netp",
    reasonZh: "ONNX Runtime，一键去背景，保留原图和可撤销掩膜",
    reasonEn: "One-click background removal with reversible mask (ONNX Runtime)",
    runtimeId: "onnxruntime",
  },
  {
    id: "flux2-klein-4b",
    displayName: "FLUX.2 Klein 4B Q4",
    category: "image",
    slotId: "image.generate",
    sizeLabel: "5.06 GB",
    installTier: "optional",
    installTierLabel: "按设备选装",
    installTierLabelEn: "Optional by Device",
    resumable: true,
    sourceKind: "huggingface",
    repo: "unsloth/FLUX.2-klein-4B-GGUF",
    reasonZh: "按设备选装，手绘分镜及参考图修改（含扩散模型、文本编码器和解码器）",
    reasonEn: "Optional by device: storyboard & reference image editing",
    runtimeId: "stable-diffusion-cpp",
  },
  {
    id: "qwen3-tts-0.6b-customvoice",
    displayName: "Qwen3-TTS 0.6B CustomVoice",
    category: "tts",
    slotId: "audio.asr",
    sizeLabel: "880.69 MB",
    installTier: "optional",
    installTierLabel: "按需下载",
    installTierLabelEn: "On-Demand Download",
    resumable: true,
    sourceKind: "huggingface",
    repo: "sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF",
    reasonZh: "按需下载，中文朗读与原型配音（含主模型和语音 tokenizer）",
    reasonEn: "On-demand: natural voiceover & prototype narration",
    runtimeId: "qwen3-tts-cpp",
  },
  {
    id: "depth-anything-v2-small",
    displayName: "Depth Anything V2 Small",
    category: "vision",
    slotId: "vision.ocr",
    sizeLabel: "99.06 MB",
    installTier: "optional",
    installTierLabel: "按需下载",
    installTierLabelEn: "On-Demand Download",
    resumable: true,
    sourceKind: "huggingface",
    repo: "onnx-community/depth-anything-v2-small",
    reasonZh: "按需下载，单图空间分层草图，推断相对深度并由用户调整",
    reasonEn: "On-demand: single-image relative depth spatial layering",
    runtimeId: "onnxruntime",
  },
];

export function formatCatalogModelReason(
  model: MultimodalCatalogModel,
  locale: "zh-CN" | "en",
): string {
  return locale === "en" ? model.reasonEn : model.reasonZh;
}

export function formatCatalogModelTierLabel(
  model: MultimodalCatalogModel,
  locale: "zh-CN" | "en",
): string {
  return locale === "en" ? model.installTierLabelEn : model.installTierLabel;
}

export interface CoreHardwareRecommendation {
  readonly id: string;
  readonly role?: string;
  readonly size?: string;
  readonly reason_zh?: string;
  readonly reason_en?: string;
}

export interface CoreModelsStatusCatalogEntry {
  readonly id: string;
  readonly percent?: number;
  readonly installed?: boolean;
  readonly ready?: boolean;
  readonly runtimeReady?: boolean;
  readonly runtime_ready?: boolean;
  readonly status?: string;
  readonly category?: MultimodalCategory;
  readonly runtimeId?: string;
  readonly runtime_id?: string;
  readonly sha256?: string;
  readonly sha256Invalid?: boolean;
  readonly availableDiskBytes?: number;
  readonly requiredDiskBytes?: number;
  readonly available_disk_bytes?: number;
  readonly required_disk_bytes?: number;
  readonly errorCode?: ModelDownloadErrorCode;
  readonly error_code?: ModelDownloadErrorCode;
}

export interface CoreModelsStatusPayload {
  readonly ok?: boolean;
  readonly isolated_mode?: boolean;
  readonly sdCliReady?: boolean;
  readonly sd_cli_ready?: boolean;
  readonly ollama_running?: boolean;
  readonly models?: readonly string[];
  readonly installed?: readonly string[];
  readonly catalog?: ReadonlyArray<CoreModelsStatusCatalogEntry>;
  readonly pulls?: Record<string, CoreModelPullProgress>;
  readonly availableDiskBytes?: number;
  readonly requiredDiskBytes?: number;
  readonly available_disk_bytes?: number;
  readonly required_disk_bytes?: number;
  readonly errorCode?: ModelDownloadErrorCode;
  readonly error_code?: ModelDownloadErrorCode;
  readonly sha256?: string;
  readonly sha256Invalid?: boolean;
  readonly category?: MultimodalCategory;
  readonly runtimeId?: string;
  readonly runtime_id?: string;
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
  readonly status:
    | "idle"
    | "downloading"
    | "paused"
    | "cancelled"
    | "completed"
    | "installed"
    | "error";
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
  readonly errorCode?: ModelDownloadErrorCode;
  readonly error_code?: ModelDownloadErrorCode;
  readonly availableDiskBytes?: number;
  readonly requiredDiskBytes?: number;
  readonly available_disk_bytes?: number;
  readonly required_disk_bytes?: number;
  readonly sha256?: string;
  readonly sha256Invalid?: boolean;
  readonly category?: MultimodalCategory;
  readonly runtimeId?: string;
  readonly runtime_id?: string;
}

export function normalizeCorePullProgress(
  raw: Partial<CoreModelPullProgress> & { readonly model?: string },
  fallbackModel?: string,
): CoreModelPullProgress {
  const completedBytes = raw.downloaded_bytes ?? raw.completedBytes;
  const totalBytes = raw.total_bytes ?? raw.totalBytes;
  const speedBps = raw.speed_bps ?? raw.speedBps;
  const availableDiskBytes = toFiniteNonNegativeNumber(
    raw.availableDiskBytes ?? raw.available_disk_bytes,
  );
  const requiredDiskBytes = toFiniteNonNegativeNumber(
    raw.requiredDiskBytes ?? raw.required_disk_bytes,
  );
  const errorCode = normalizeModelDownloadErrorCode(raw.errorCode ?? raw.error_code);
  const sha256Meta = parseSha256Metadata(raw.sha256);
  const category = normalizeMultimodalCategory(raw.category);
  const runtimeId = normalizeRuntimeId(raw.runtimeId, raw.runtime_id);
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
    ...(errorCode !== undefined ? { errorCode } : {}),
    ...(availableDiskBytes !== undefined ? { availableDiskBytes } : {}),
    ...(requiredDiskBytes !== undefined ? { requiredDiskBytes } : {}),
    ...sha256Meta,
    ...(category !== undefined ? { category } : {}),
    ...(runtimeId !== undefined ? { runtimeId } : {}),
  };
}

export function normalizeCoreModelsStatus(
  raw: CoreModelsStatusPayload,
): CoreModelsStatusPayload {
  const {
    availableDiskBytes: rawAvailableDiskBytes,
    requiredDiskBytes: rawRequiredDiskBytes,
    errorCode: rawErrorCode,
    sha256: rawSha256,
    sha256Invalid: _rawSha256Invalid,
    category: rawCategory,
    runtimeId: rawRuntimeIdCamel,
    ...restRaw
  } = raw;

  const availableDiskBytes = toFiniteNonNegativeNumber(
    rawAvailableDiskBytes ?? raw.available_disk_bytes,
  );
  const requiredDiskBytes = toFiniteNonNegativeNumber(
    rawRequiredDiskBytes ?? raw.required_disk_bytes,
  );
  const errorCode = normalizeModelDownloadErrorCode(rawErrorCode ?? raw.error_code);
  const sha256Meta = parseSha256Metadata(rawSha256);
  const category = normalizeMultimodalCategory(rawCategory);
  const runtimeId = normalizeRuntimeId(rawRuntimeIdCamel, raw.runtime_id);

  const catalog = Array.isArray(raw.catalog)
    ? raw.catalog.map((entry) => {
        const {
          availableDiskBytes: entryRawAvailable,
          requiredDiskBytes: entryRawRequired,
          errorCode: entryRawErrorCode,
          sha256: entryRawSha256,
          sha256Invalid: _entryRawSha256Invalid,
          category: entryRawCategory,
          runtimeId: entryRawRuntimeIdCamel,
          ...restEntry
        } = entry;

        const entryAvailable = toFiniteNonNegativeNumber(
          entryRawAvailable ?? entry.available_disk_bytes,
        );
        const entryRequired = toFiniteNonNegativeNumber(
          entryRawRequired ?? entry.required_disk_bytes,
        );
        const entryErrorCode = normalizeModelDownloadErrorCode(
          entryRawErrorCode ?? entry.error_code,
        );
        const entryCategory = normalizeMultimodalCategory(entryRawCategory);
        const entryRuntimeId = normalizeRuntimeId(
          entryRawRuntimeIdCamel,
          entry.runtime_id,
        );
        const entrySha256Meta = parseSha256Metadata(entryRawSha256);
        return {
          ...restEntry,
          ...(entryCategory !== undefined ? { category: entryCategory } : {}),
          ...(entryRuntimeId !== undefined ? { runtimeId: entryRuntimeId } : {}),
          ...entrySha256Meta,
          ...(entryAvailable !== undefined ? { availableDiskBytes: entryAvailable } : {}),
          ...(entryRequired !== undefined ? { requiredDiskBytes: entryRequired } : {}),
          ...(entryErrorCode !== undefined ? { errorCode: entryErrorCode } : {}),
        };
      })
    : raw.catalog;

  const pulls =
    raw.pulls && typeof raw.pulls === "object"
      ? Object.fromEntries(
          Object.entries(raw.pulls).map(([key, val]) => [
            key,
            normalizeCorePullProgress(val ?? {}, key),
          ]),
        )
      : raw.pulls;

  return {
    ...restRaw,
    ...(catalog !== undefined ? { catalog } : {}),
    ...(pulls !== undefined ? { pulls } : {}),
    ...(availableDiskBytes !== undefined ? { availableDiskBytes } : {}),
    ...(requiredDiskBytes !== undefined ? { requiredDiskBytes } : {}),
    ...(errorCode !== undefined ? { errorCode } : {}),
    ...sha256Meta,
    ...(category !== undefined ? { category } : {}),
    ...(runtimeId !== undefined ? { runtimeId } : {}),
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

export function isCloudWebRuntime(): boolean {
  if (typeof document !== "undefined") {
    const edition = document.documentElement?.dataset?.edition;
    if (edition === "cloud") return true;
    if (edition === "local") return false;
  }
  if (typeof window !== "undefined") {
    const w = window as unknown as { __TAURI__?: unknown; workspaceXDesktop?: unknown };
    if (Boolean(w.__TAURI__) || Boolean(w.workspaceXDesktop)) {
      return false;
    }
    const host = window.location?.hostname ?? "";
    if (host && host !== "localhost" && host !== "127.0.0.1" && host !== "::1") {
      return true;
    }
  }
  return false;
}

export function normalizePolicyForEdition(
  policy: ModelRoutingPolicy,
  forceCloud = isCloudWebRuntime(),
): ModelRoutingPolicy {
  if (!forceCloud) return policy;
  const cloudPreset = createDefaultPolicyForPreset("hybrid-cn");
  const base = policy.preset === "local-only" ? cloudPreset : policy;
  const nextSlots: ModelPolicySlotsMap = { ...base.slots };
  for (const key of Object.keys(nextSlots) as ModelCapabilitySlotId[]) {
    const slot = nextSlots[key];
    if (slot.target === "local") {
      const cloudDefault = cloudPreset.slots[key];
      nextSlots[key] = {
        ...slot,
        target: "cloud",
        modelId: cloudDefault.target === "cloud" ? cloudDefault.modelId : slot.modelId,
      };
    }
  }
  return {
    ...base,
    slots: nextSlots,
    fallbackRules: {
      ...base.fallbackRules,
      onCloudUnavailable: "fail",
    },
  };
}

export function readCachedModelRoutingPolicy(storage?: Storage): ModelRoutingPolicy {
  const store = resolveStorage(storage);
  const defaultPreset: ModelPolicyPreset = isCloudWebRuntime() ? "hybrid-cn" : "local-only";
  if (!store) return normalizePolicyForEdition(createDefaultPolicyForPreset(defaultPreset));
  try {
    const raw = store.getItem(MODEL_POLICY_STORAGE_KEY);
    if (!raw) return normalizePolicyForEdition(createDefaultPolicyForPreset(defaultPreset));
    const parsed = ModelRoutingPolicySchema.safeParse(JSON.parse(raw));
    const resolved = parsed.success ? parsed.data : createDefaultPolicyForPreset(defaultPreset);
    return normalizePolicyForEdition(resolved);
  } catch {
    return normalizePolicyForEdition(createDefaultPolicyForPreset(defaultPreset));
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
    "chat.reasoning": {
      ...baseSlots["chat.reasoning"],
      ...(update.slots?.["chat.reasoning"] ?? {}),
    },
    "audio.asr": { ...baseSlots["audio.asr"], ...(update.slots?.["audio.asr"] ?? {}) },
    embedding: { ...baseSlots.embedding, ...(update.slots?.embedding ?? {}) },
    "vision.ocr": { ...baseSlots["vision.ocr"], ...(update.slots?.["vision.ocr"] ?? {}) },
    "image.generate": {
      ...baseSlots["image.generate"],
      ...(update.slots?.["image.generate"] ?? {}),
    },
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
  options: PolicyTransportOptions & { readonly requirePersistence?: boolean } = {},
): Promise<{
  readonly ok: boolean;
  readonly policy: ModelRoutingPolicy;
  readonly persistedRemotely: boolean;
  readonly error?: string;
}> {
  const current = readCachedModelRoutingPolicy(options.storage);
  // Desktop subscribers route requests immediately on a cache update. Only
  // environments without a required core may publish an unconfirmed policy.
  const fallback = options.requirePersistence ? current : applyPolicyUpdateLocally(current, update);
  if (!options.requirePersistence) writeCachedModelRoutingPolicy(fallback, options.storage);
  const unconfirmed = (error = options.requirePersistence ? "POLICY_SAVE_FAILED" : undefined) => ({
    ok: !options.requirePersistence,
    policy: fallback,
    persistedRemotely: false,
    ...(error ? { error } : {}),
  });

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return unconfirmed();

  const base = resolveBaseUrl(options.baseUrl);
  try {
    const resp = await fetchFn(`${base}/v1/runtime/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    });
    if (!resp.ok) return unconfirmed(`HTTP_${resp.status}`);
    const json = (await resp.json()) as { ok?: boolean; policy?: unknown };
    const parsed = ModelRoutingPolicySchema.safeParse(json?.policy);
    if (options.requirePersistence && (
      json?.ok !== true || !parsed.success ||
      (update.preset !== undefined && parsed.data.preset !== update.preset)
    )) {
      return unconfirmed("POLICY_NOT_CONFIRMED");
    }
    if (parsed.success) {
      writeCachedModelRoutingPolicy(parsed.data, options.storage);
      return { ok: true, policy: parsed.data, persistedRemotely: true };
    }
    return { ok: true, policy: fallback, persistedRemotely: true };
  } catch {
    return unconfirmed();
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
    const raw = (await resp.json()) as CoreModelsStatusPayload;
    return normalizeCoreModelsStatus(raw);
  } catch {
    return null;
  }
}

export function getDrawingRuntimeReady(status: CoreModelsStatusPayload | null): boolean | undefined {
  const flux = status?.catalog?.find((entry) => entry.id === "flux2-klein-4b");
  return flux?.runtimeReady ?? flux?.runtime_ready ?? status?.sdCliReady ?? status?.sd_cli_ready;
}

export async function installDrawingRuntime(
  options: PolicyTransportOptions = {},
): Promise<{ ok: true } | { ok: false; error?: string }> {
  if (isCloudWebRuntime()) return { ok: false };
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  try {
    const resp = await fetchFn(`${resolveBaseUrl(options.baseUrl)}/_core/models/runtime/sd-cli/install`, {
      method: "POST",
    });
    const body = await readJsonObjectBody(resp);
    if (resp.ok && body?.ok === true && (body.runtimeReady ?? body.runtime_ready) === true) {
      return { ok: true };
    }
    return { ok: false, error: typeof body?.error === "string" ? body.error : undefined };
  } catch {
    return { ok: false };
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
      pulls?:
        | Record<string, Partial<CoreModelPullProgress>>
        | Array<Partial<CoreModelPullProgress>>;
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

export interface CoreModelPullActionResult {
  readonly ok: boolean;
  readonly status?: number;
  readonly errorCode?: ModelDownloadErrorCode;
  readonly error?: string;
  readonly availableDiskBytes?: number;
  readonly requiredDiskBytes?: number;
  readonly diskSpaceWarning?: DiskSpaceWarning | null;
}

async function readJsonObjectBody(
  resp: Response,
): Promise<Record<string, unknown> | null> {
  try {
    const text = await resp.text();
    if (!text) return null;
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function inferErrorCodeFromHttpStatus(status: number): ModelDownloadErrorCode {
  if (status === 400) return "INVALID_MODEL_ID";
  if (status === 403) return "ISOLATED_MODE_BLOCKED";
  if (status === 404) return "MODEL_NOT_FOUND";
  if (status === 501) return "OLLAMA_DELETE_UNSUPPORTED";
  if (status === 507) return "INSUFFICIENT_DISK_SPACE";
  return "UNKNOWN_ERROR";
}

function extractNormalizedDiskAndErrorFields(
  payload: Record<string, unknown> | null,
  fallbackCode: ModelDownloadErrorCode,
  fallbackError: string,
): {
  readonly errorCode: ModelDownloadErrorCode;
  readonly error: string;
  readonly availableDiskBytes?: number;
  readonly requiredDiskBytes?: number;
  readonly diskSpaceWarning?: DiskSpaceWarning;
} {
  const errorCode =
    normalizeModelDownloadErrorCode(payload?.errorCode ?? payload?.error_code) ??
    fallbackCode;
  const availableDiskBytes = toFiniteNonNegativeNumber(
    payload?.availableDiskBytes ?? payload?.available_disk_bytes,
  );
  const requiredDiskBytes = toFiniteNonNegativeNumber(
    payload?.requiredDiskBytes ?? payload?.required_disk_bytes,
  );
  const error =
    typeof payload?.error === "string" && payload.error.trim().length > 0
      ? payload.error.trim()
      : typeof payload?.message === "string" && payload.message.trim().length > 0
        ? payload.message.trim()
        : fallbackError;
  const diskSpaceWarning = parseDiskSpaceWarning({
    errorCode,
    availableDiskBytes,
    requiredDiskBytes,
    error,
    message: typeof payload?.message === "string" ? payload.message : undefined,
  });

  return {
    errorCode,
    error,
    ...(availableDiskBytes !== undefined ? { availableDiskBytes } : {}),
    ...(requiredDiskBytes !== undefined ? { requiredDiskBytes } : {}),
    ...(diskSpaceWarning ? { diskSpaceWarning } : {}),
  };
}

async function postCorePullControl(
  kind: "pull" | "pause",
  endpointPath: "/_core/models/pull" | "/_core/models/pull/pause",
  modelId: string,
  buildBody: (trimmedModelId: string) => Record<string, unknown>,
  options: PolicyTransportOptions = {},
): Promise<CoreModelPullActionResult> {
  if (!isValidCoreModelId(modelId)) {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_MODEL_ID",
      error: "Invalid modelId",
    };
  }
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return {
      ok: false,
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: "FETCH_UNAVAILABLE",
    };
  }
  const base = resolveBaseUrl(options.baseUrl);
  const trimmedModelId = modelId.trim();
  try {
    const resp = await fetchFn(`${base}${endpointPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildBody(trimmedModelId)),
    });
    const payload = await readJsonObjectBody(resp);
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        ...extractNormalizedDiskAndErrorFields(
          payload,
          inferErrorCodeFromHttpStatus(resp.status),
          `HTTP_${resp.status}`,
        ),
      };
    }
    if (payload?.ok === false) {
      return {
        ok: false,
        status: resp.status,
        ...extractNormalizedDiskAndErrorFields(
          payload,
          "UNKNOWN_ERROR",
          `Core rejected ${kind} action`,
        ),
      };
    }
    const availableDiskBytes = toFiniteNonNegativeNumber(
      payload?.availableDiskBytes ?? payload?.available_disk_bytes,
    );
    const requiredDiskBytes = toFiniteNonNegativeNumber(
      payload?.requiredDiskBytes ?? payload?.required_disk_bytes,
    );
    const diskSpaceWarning = parseDiskSpaceWarning({
      availableDiskBytes,
      requiredDiskBytes,
      message: typeof payload?.message === "string" ? payload.message : undefined,
    });
    return {
      ok: true,
      status: resp.status,
      ...(availableDiskBytes !== undefined ? { availableDiskBytes } : {}),
      ...(requiredDiskBytes !== undefined ? { requiredDiskBytes } : {}),
      ...(diskSpaceWarning ? { diskSpaceWarning } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: err instanceof Error ? err.message : "CORE_UNAVAILABLE",
    };
  }
}

export async function pullCoreModel(
  modelId: string,
  options: PolicyTransportOptions = {},
): Promise<CoreModelPullActionResult> {
  return postCorePullControl(
    "pull",
    "/_core/models/pull",
    modelId,
    (id) => ({ model: id, resumable: true }),
    options,
  );
}

export async function pauseCoreModelPull(
  modelId: string,
  options: PolicyTransportOptions = {},
): Promise<CoreModelPullActionResult> {
  return postCorePullControl(
    "pause",
    "/_core/models/pull/pause",
    modelId,
    (id) => ({ model: id }),
    options,
  );
}

export interface CoreModelActionOptions extends PolicyTransportOptions {
  readonly signal?: AbortSignal;
}

export type CoreModelActionReceiptStatus = "cancelled" | "not_running" | "deleted";

export interface CoreModelActionReceipt {
  readonly modelId: string;
  readonly status: CoreModelActionReceiptStatus;
  readonly removedPartFiles?: number;
  readonly removedBytes?: number;
}

export interface CoreModelActionResult {
  readonly ok: boolean;
  readonly status: number;
  readonly receipt?: CoreModelActionReceipt;
  readonly errorCode?: ModelDownloadErrorCode;
  readonly error?: string;
  readonly availableDiskBytes?: number;
  readonly requiredDiskBytes?: number;
  readonly diskSpaceWarning?: DiskSpaceWarning | null;
}

function validateCoreModelActionReceipt(
  kind: "cancel" | "delete",
  expectedModelId: string,
  payload: Record<string, unknown>,
):
  | { readonly ok: true; readonly receipt: CoreModelActionReceipt }
  | { readonly ok: false; readonly error: string } {
  if (payload.ok !== true) {
    return {
      ok: false,
      error: `Invalid ${kind} receipt: expected ok === true`,
    };
  }

  const rawModelId = payload.modelId ?? payload.model_id ?? payload.model;
  const receiptModelId =
    typeof rawModelId === "string" && rawModelId.trim().length > 0
      ? rawModelId.trim()
      : null;

  if (!receiptModelId) {
    return {
      ok: false,
      error: `Invalid ${kind} receipt: missing modelId`,
    };
  }

  if (receiptModelId !== expectedModelId) {
    return {
      ok: false,
      error: `Invalid ${kind} receipt: modelId mismatch (expected "${expectedModelId}", got "${receiptModelId}")`,
    };
  }

  const rawStatus =
    typeof payload.status === "string" && payload.status.trim().length > 0
      ? payload.status.trim().toLowerCase()
      : undefined;
  const removedPartFiles = toFiniteNonNegativeNumber(
    payload.removedPartFiles ?? payload.removed_part_files,
  );
  const removedBytes = toFiniteNonNegativeNumber(
    payload.removedBytes ?? payload.removed_bytes,
  );

  if (kind === "cancel") {
    let status: CoreModelActionReceiptStatus | null = null;
    if (rawStatus === "cancelled" || rawStatus === "not_running") {
      status = rawStatus;
    } else if (rawStatus === undefined && payload.cancelled === true) {
      status = "cancelled";
    }
    if (!status) {
      return {
        ok: false,
        error:
          'Invalid cancel receipt: expected status in ["cancelled", "not_running"] or cancelled === true',
      };
    }
    return {
      ok: true,
      receipt: {
        modelId: receiptModelId,
        status,
        ...(removedPartFiles !== undefined ? { removedPartFiles } : {}),
        ...(removedBytes !== undefined ? { removedBytes } : {}),
      },
    };
  }

  let status: CoreModelActionReceiptStatus | null = null;
  if (rawStatus === "deleted") {
    status = "deleted";
  } else if (rawStatus === undefined && payload.deleted === true) {
    status = "deleted";
  }
  if (!status) {
    return {
      ok: false,
      error: 'Invalid delete receipt: expected status === "deleted" or deleted === true',
    };
  }

  return {
    ok: true,
    receipt: {
      modelId: receiptModelId,
      status,
      ...(removedPartFiles !== undefined ? { removedPartFiles } : {}),
      ...(removedBytes !== undefined ? { removedBytes } : {}),
    },
  };
}

async function postCoreModelAction(
  kind: "cancel" | "delete",
  endpointPath: "/_core/models/pull/cancel" | "/_core/models/delete",
  modelId: string,
  options: CoreModelActionOptions = {},
): Promise<CoreModelActionResult> {
  if (!isValidCoreModelId(modelId)) {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_MODEL_ID",
      error: "Invalid modelId",
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return {
      ok: false,
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: "FETCH_UNAVAILABLE",
    };
  }

  const base = resolveBaseUrl(options.baseUrl);
  const trimmedModelId = modelId.trim();
  try {
    const resp = await fetchFn(`${base}${endpointPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelId: trimmedModelId }),
      ...(options.signal ? { signal: options.signal } : {}),
    });

    const payload = await readJsonObjectBody(resp);

    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        ...extractNormalizedDiskAndErrorFields(
          payload,
          inferErrorCodeFromHttpStatus(resp.status),
          `HTTP_${resp.status}`,
        ),
      };
    }

    if (resp.status !== 200 || !payload) {
      return {
        ok: false,
        status: resp.status,
        errorCode: "INVALID_RECEIPT",
        error:
          resp.status !== 200
            ? `Invalid ${kind} receipt: expected HTTP 200, got HTTP ${resp.status}`
            : `Invalid ${kind} receipt: expected JSON object body`,
      };
    }

    if (payload.ok === false) {
      return {
        ok: false,
        status: resp.status,
        ...extractNormalizedDiskAndErrorFields(
          payload,
          "UNKNOWN_ERROR",
          `Core rejected ${kind} action`,
        ),
      };
    }

    const availableDiskBytes = toFiniteNonNegativeNumber(
      payload.availableDiskBytes ?? payload.available_disk_bytes,
    );
    const requiredDiskBytes = toFiniteNonNegativeNumber(
      payload.requiredDiskBytes ?? payload.required_disk_bytes,
    );

    const validated = validateCoreModelActionReceipt(kind, trimmedModelId, payload);
    if (!validated.ok) {
      return {
        ok: false,
        status: resp.status,
        errorCode: "INVALID_RECEIPT",
        error: validated.error,
        ...(availableDiskBytes !== undefined ? { availableDiskBytes } : {}),
        ...(requiredDiskBytes !== undefined ? { requiredDiskBytes } : {}),
      };
    }

    return {
      ok: true,
      status: resp.status,
      receipt: validated.receipt,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: err instanceof Error ? err.message : "CORE_UNAVAILABLE",
    };
  }
}

export async function cancelCoreModelPull(
  modelId: string,
  options: CoreModelActionOptions = {},
): Promise<CoreModelActionResult> {
  return postCoreModelAction("cancel", "/_core/models/pull/cancel", modelId, options);
}

export async function deleteCoreModel(
  modelId: string,
  options: CoreModelActionOptions = {},
): Promise<CoreModelActionResult> {
  return postCoreModelAction("delete", "/_core/models/delete", modelId, options);
}
