/**
 * WorkspaceX Local AI Runtime 2.0 — Unified Execution Layer Contract.
 *
 * Single source of truth for local, hybrid, private, and cloud capability
 * invocation schemas and deterministic egress policy evaluation shared
 * across Desktop (Rust workspacex-core) and Browser (apps/web).
 */
import { z } from "zod";

export const ExecutionModeSchema = z.enum([
  "local-only",
  "hybrid-ai",
  "private-ai",
  "cloud-only",
]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const ExecutionTargetSchema = z.enum(["local", "cloud", "private"]);
export type ExecutionTarget = z.infer<typeof ExecutionTargetSchema>;

export const ModelPolicyPresetSchema = z.enum([
  "local-only",
  "hybrid-cn",
  "hybrid-flagship",
  "custom",
]);
export type ModelPolicyPreset = z.infer<typeof ModelPolicyPresetSchema>;

export const ModelCapabilitySlotIdSchema = z.enum([
  "chat.fast",
  "chat.reasoning",
  "audio.asr",
  "embedding",
  "vision.ocr",
  "image.generate",
]);
export type ModelCapabilitySlotId = z.infer<typeof ModelCapabilitySlotIdSchema>;

export const ModelCostTierSchema = z.enum(["free", "standard", "flagship"]);
export type ModelCostTier = z.infer<typeof ModelCostTierSchema>;

export const MODEL_COST_TIER_BADGES: Readonly<Record<ModelCostTier, string>> = {
  free: "本机免费",
  standard: "标准计费 1x-2x",
  flagship: "旗舰计费 8x-15x",
};

export interface ModelPolicyPresetMeta {
  readonly id: ModelPolicyPreset;
  readonly code: "A" | "B" | "C" | "D";
  readonly title: string;
  readonly subtitle: string;
  readonly defaultCostTier: ModelCostTier;
  readonly recommended?: boolean;
}

export const MODEL_POLICY_PRESETS: readonly ModelPolicyPresetMeta[] = [
  {
    id: "local-only",
    code: "A",
    title: "A · 纯本地零成本",
    subtitle: "100% 本地 Ollama / SenseVoice / Qwen3-TTS / Embedding，0 Token 消耗、零外发",
    defaultCostTier: "free",
  },
  {
    id: "hybrid-cn",
    code: "B",
    title: "B · 国内均衡优选",
    subtitle: "轻量/语音/向量走本机免费，复杂推理与 Agent/Skills 走 Qwen4-Max / DeepSeek-V4-Pro（1x–2x）",
    defaultCostTier: "standard",
    recommended: true,
  },
  {
    id: "hybrid-flagship",
    code: "C",
    title: "C · 全球旗舰智能",
    subtitle: "轻量/语音/向量走本机免费，旗舰推理走 Claude 5.5 / GPT-6.3 / Gemini 4（8x–15x）或 BYOK",
    defaultCostTier: "flagship",
  },
  {
    id: "custom",
    code: "D",
    title: "D · 专家自定义",
    subtitle: "按 6 个能力槽位独立配置路由目标、回退规则、BYOK 与隐私锁",
    defaultCostTier: "standard",
  },
];

export const MODEL_CAPABILITY_SLOT_META: Readonly<
  Record<
    ModelCapabilitySlotId,
    {
      readonly id: ModelCapabilitySlotId;
      readonly label: string;
      readonly description: string;
      readonly defaultLocalModel: string;
    }
  >
> = {
  "chat.fast": {
    id: "chat.fast",
    label: "快速对话",
    description: "日常问答、即时改写与轻量推理",
    defaultLocalModel: "qwen3.5:4b",
  },
  "chat.reasoning": {
    id: "chat.reasoning",
    label: "深度推理与 Agent/Skills",
    description: "多步规划、复杂工具编排与代码分析",
    defaultLocalModel: "qwen3.5:9b",
  },
  "audio.asr": {
    id: "audio.asr",
    label: "语音转写与合成 (STT/TTS)",
    description: "SenseVoice-Small INT8 本地转写与 Qwen3-TTS 语音合成",
    defaultLocalModel: "sensevoice-small-int8",
  },
  embedding: {
    id: "embedding",
    label: "知识库向量检索",
    description: "本地知识图谱、文档切片与语义索引",
    defaultLocalModel: "qwen3-embedding:0.6b",
  },
  "vision.ocr": {
    id: "vision.ocr",
    label: "视觉理解与文档 OCR",
    description: "白板截图、PDF 版面解析与多模态识别",
    defaultLocalModel: "qwen3.5:4b",
  },
  "image.generate": {
    id: "image.generate",
    label: "图像生成与原型草图",
    description: "FLUX.2 Klein 4B 本机出图与云端创意生图",
    defaultLocalModel: "flux2-klein-4b",
  },
};

export const ModelSlotConfigSchema = z.object({
  slotId: ModelCapabilitySlotIdSchema,
  target: ExecutionTargetSchema,
  modelId: z.string().min(1),
  costTier: ModelCostTierSchema,
  costBadge: z.string().min(1).optional(),
  fallbackToLocal: z.boolean().default(true),
  fallbackToCloud: z.boolean().default(false),
  ttsModel: z.string().min(1).optional(),
});
export type ModelSlotConfig = z.infer<typeof ModelSlotConfigSchema>;

export const ByokPolicyViewSchema = z.object({
  enabled: z.boolean().default(false),
  provider: z.string().min(1).default("openai"),
  endpoint: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  apiKeyConfigured: z.boolean().default(false),
  apiKeyMasked: z.string().nullable().default(null),
});
export type ByokPolicyView = z.infer<typeof ByokPolicyViewSchema>;

export const ByokPolicyUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  provider: z.string().min(1).optional(),
  endpoint: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
});
export type ByokPolicyUpdate = z.infer<typeof ByokPolicyUpdateSchema>;

export const MonthlyTokenBudgetSchema = z.object({
  limitTokens: z.number().int().nonnegative().nullable().default(null),
  usedTokens: z.number().int().nonnegative().default(0),
  resetMonth: z.string().regex(/^\d{4}-\d{2}$/),
  autoDowngradeToLocal: z.boolean().default(true),
});
export type MonthlyTokenBudget = z.infer<typeof MonthlyTokenBudgetSchema>;

export const PrivacyLockConfigSchema = z.object({
  lockLocalAttachments: z.boolean().default(true),
  blockCloudForSensitiveDocs: z.boolean().default(true),
});
export type PrivacyLockConfig = z.infer<typeof PrivacyLockConfigSchema>;

export const FallbackRulesConfigSchema = z.object({
  onLocalUnavailable: z.enum(["fail", "fallback-cloud"]).default("fail"),
  onCloudUnavailable: z.enum(["fail", "fallback-local"]).default("fallback-local"),
  requireCloudAuthorization: z.boolean().default(true),
});
export type FallbackRulesConfig = z.infer<typeof FallbackRulesConfigSchema>;

export const ModelPolicySlotsMapSchema = z.object({
  "chat.fast": ModelSlotConfigSchema,
  "chat.reasoning": ModelSlotConfigSchema,
  "audio.asr": ModelSlotConfigSchema,
  embedding: ModelSlotConfigSchema,
  "vision.ocr": ModelSlotConfigSchema,
  "image.generate": ModelSlotConfigSchema,
});
export type ModelPolicySlotsMap = z.infer<typeof ModelPolicySlotsMapSchema>;

export const ModelRoutingPolicySchema = z.object({
  version: z.literal(1).default(1),
  preset: ModelPolicyPresetSchema.default("local-only"),
  slots: ModelPolicySlotsMapSchema,
  byok: ByokPolicyViewSchema,
  budget: MonthlyTokenBudgetSchema,
  privacyLock: PrivacyLockConfigSchema,
  fallbackRules: FallbackRulesConfigSchema,
  updatedAt: z.string().min(1),
});
export type ModelRoutingPolicy = z.infer<typeof ModelRoutingPolicySchema>;

export const ModelRoutingPolicyUpdateSchema = z.object({
  preset: ModelPolicyPresetSchema.optional(),
  slots: ModelPolicySlotsMapSchema.partial().optional(),
  byok: ByokPolicyUpdateSchema.optional(),
  budget: MonthlyTokenBudgetSchema.partial().optional(),
  privacyLock: PrivacyLockConfigSchema.partial().optional(),
  fallbackRules: FallbackRulesConfigSchema.partial().optional(),
});
export type ModelRoutingPolicyUpdate = z.infer<typeof ModelRoutingPolicyUpdateSchema>;

export const UnifiedCapabilityInvokeRequestSchema = z
  .object({
    capability: z.string().min(1),
    executionMode: ExecutionModeSchema.default("local-only"),
    cloudAuthorized: z.boolean().default(false),
    preferredModelId: z.string().min(1).optional(),
    cloudEndpoint: z.string().min(1).optional(),
    cloudModel: z.string().min(1).optional(),
    slotId: ModelCapabilitySlotIdSchema.optional(),
    hasLocalAttachment: z.boolean().optional(),
    sensitive: z.boolean().optional(),
    input: z.record(z.unknown()).default({}),
    traceId: z.string().min(1).optional(),
  })
  .strict();
export type UnifiedCapabilityInvokeRequest = z.infer<
  typeof UnifiedCapabilityInvokeRequestSchema
>;
export type UnifiedCapabilityInvokeRequestInput = z.input<
  typeof UnifiedCapabilityInvokeRequestSchema
>;

export const ExecutionProvenanceSchema = z
  .object({
    timestamp: z.string().min(1),
    executionMode: ExecutionModeSchema,
    actualTarget: ExecutionTargetSchema,
    fallbackTriggered: z.boolean(),
    cloudAuthorized: z.boolean(),
    modelId: z.string().min(1),
    modelVersion: z.string().min(1),
    backend: z.string().min(1),
    policyPreset: ModelPolicyPresetSchema.optional(),
    slotId: ModelCapabilitySlotIdSchema.optional(),
    costTier: ModelCostTierSchema.optional(),
    budgetDowngraded: z.boolean().optional(),
    privacyLocked: z.boolean().optional(),
  })
  .strict();
export type ExecutionProvenance = z.infer<typeof ExecutionProvenanceSchema>;

export const UnifiedCapabilityInvokeResponseSchema = z
  .object({
    ok: z.boolean(),
    capability: z.string().min(1),
    output: z.record(z.unknown()).optional(),
    provenance: ExecutionProvenanceSchema.optional(),
    memory: z.record(z.unknown()).optional(),
    latencyMs: z.number().nonnegative(),
    errorCode: z.string().min(1).optional(),
    errorMessage: z.string().optional(),
  })
  .strict();
export type UnifiedCapabilityInvokeResponse = z.infer<
  typeof UnifiedCapabilityInvokeResponseSchema
>;

export type ExecutionPolicyReason =
  | "LOCAL_ONLY_ZERO_EGRESS"
  | "HYBRID_LOCAL_FIRST_WITH_FALLBACK"
  | "CLOUD_AUTHORIZATION_REQUIRED"
  | "CLOUD_ENDPOINT_UNCONFIGURED"
  | "PRIVATE_AI_DIRECT"
  | "CLOUD_ONLY_DIRECT"
  | "PRIVACY_LOCK_FORCED_LOCAL"
  | "PRIVACY_LOCK_CLOUD_BLOCKED"
  | "BUDGET_EXHAUSTED_DOWNGRADED_TO_LOCAL"
  | "MONTHLY_BUDGET_EXCEEDED";

export interface SlotPolicyResolution {
  readonly preset: ModelPolicyPreset;
  readonly slotId: ModelCapabilitySlotId;
  readonly target: ExecutionTarget;
  readonly executionMode: ExecutionMode;
  readonly modelId: string;
  readonly ttsModel?: string;
  readonly costTier: ModelCostTier;
  readonly costBadge: string;
  readonly allowCloudEgress: boolean;
  readonly allowed: boolean;
  readonly budgetDowngraded: boolean;
  readonly privacyLocked: boolean;
  readonly useByok: boolean;
  readonly reason: ExecutionPolicyReason;
  readonly errorCode?: string;
}

export function currentMonthKey(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function maskApiKey(rawKey?: string | null): string | null {
  const trimmed = rawKey?.trim() ?? "";
  if (!trimmed) return null;
  if (trimmed.length <= 6) return "****";
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
}

export function createDefaultSlotsForPreset(
  preset: ModelPolicyPreset,
): ModelPolicySlotsMap {
  if (preset === "local-only") {
    return {
      "chat.fast": {
        slotId: "chat.fast",
        target: "local",
        modelId: "qwen3.5:4b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "chat.reasoning": {
        slotId: "chat.reasoning",
        target: "local",
        modelId: "qwen3.5:9b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "audio.asr": {
        slotId: "audio.asr",
        target: "local",
        modelId: "sensevoice-small-int8",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
        ttsModel: "qwen3-tts-q5-k",
      },
      embedding: {
        slotId: "embedding",
        target: "local",
        modelId: "qwen3-embedding:0.6b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "vision.ocr": {
        slotId: "vision.ocr",
        target: "local",
        modelId: "qwen3.5:4b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "image.generate": {
        slotId: "image.generate",
        target: "local",
        modelId: "flux2-klein-4b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
    };
  }

  if (preset === "hybrid-cn") {
    return {
      "chat.fast": {
        slotId: "chat.fast",
        target: "local",
        modelId: "qwen3.5:4b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: true,
      },
      "chat.reasoning": {
        slotId: "chat.reasoning",
        target: "cloud",
        modelId: "qwen4-max",
        costTier: "standard",
        costBadge: MODEL_COST_TIER_BADGES.standard,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "audio.asr": {
        slotId: "audio.asr",
        target: "local",
        modelId: "sensevoice-small-int8",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
        ttsModel: "qwen3-tts-q5-k",
      },
      embedding: {
        slotId: "embedding",
        target: "local",
        modelId: "qwen3-embedding:0.6b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "vision.ocr": {
        slotId: "vision.ocr",
        target: "cloud",
        modelId: "qwen3-omni-flash",
        costTier: "standard",
        costBadge: MODEL_COST_TIER_BADGES.standard,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "image.generate": {
        slotId: "image.generate",
        target: "cloud",
        modelId: "qwen-image-3.0-pro",
        costTier: "standard",
        costBadge: MODEL_COST_TIER_BADGES.standard,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
    };
  }

  if (preset === "hybrid-flagship") {
    return {
      "chat.fast": {
        slotId: "chat.fast",
        target: "local",
        modelId: "qwen3.5:4b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: true,
      },
      "chat.reasoning": {
        slotId: "chat.reasoning",
        target: "cloud",
        modelId: "claude-opus-5-5",
        costTier: "flagship",
        costBadge: MODEL_COST_TIER_BADGES.flagship,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "audio.asr": {
        slotId: "audio.asr",
        target: "local",
        modelId: "sensevoice-small-int8",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
        ttsModel: "qwen3-tts-q5-k",
      },
      embedding: {
        slotId: "embedding",
        target: "local",
        modelId: "qwen3-embedding:0.6b",
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "vision.ocr": {
        slotId: "vision.ocr",
        target: "cloud",
        modelId: "gpt-6.1-terra",
        costTier: "flagship",
        costBadge: MODEL_COST_TIER_BADGES.flagship,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "image.generate": {
        slotId: "image.generate",
        target: "cloud",
        modelId: "gpt-image-2.6",
        costTier: "flagship",
        costBadge: MODEL_COST_TIER_BADGES.flagship,
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
    };
  }

  // custom starts from hybrid-cn defaults so every slot is populated
  return createDefaultSlotsForPreset("hybrid-cn");
}

export function createDefaultPolicyForPreset(
  preset: ModelPolicyPreset = "local-only",
  now: Date = new Date(),
): ModelRoutingPolicy {
  return {
    version: 1,
    preset,
    slots: createDefaultSlotsForPreset(preset),
    byok: {
      enabled: false,
      provider: "openai",
      endpoint: null,
      model: null,
      apiKeyConfigured: false,
      apiKeyMasked: null,
    },
    budget: {
      limitTokens: preset === "local-only" ? null : 2_000_000,
      usedTokens: 0,
      resetMonth: currentMonthKey(now),
      autoDowngradeToLocal: true,
    },
    privacyLock: {
      lockLocalAttachments: true,
      blockCloudForSensitiveDocs: true,
    },
    fallbackRules: {
      onLocalUnavailable: preset === "local-only" ? "fail" : "fallback-cloud",
      onCloudUnavailable: "fallback-local",
      requireCloudAuthorization: true,
    },
    updatedAt: now.toISOString(),
  };
}

export function resolvePolicyCapabilitySlot(
  capability: string,
  hintSlotId?: ModelCapabilitySlotId,
): ModelCapabilitySlotId {
  if (hintSlotId) return hintSlotId;
  const normalized = capability.trim().toLowerCase();
  if (normalized === "chat.reasoning" || normalized === "text.structure" || normalized === "forecast.predict") {
    return "chat.reasoning";
  }
  if (normalized === "chat.fast" || normalized === "text.generate" || normalized === "text.translate") {
    return "chat.fast";
  }
  if (
    normalized === "audio.asr" ||
    normalized === "audio.transcribe" ||
    normalized === "audio.diarize" ||
    normalized === "audio.synthesize"
  ) {
    return "audio.asr";
  }
  if (normalized === "embedding" || normalized === "embedding.encode" || normalized === "search.rerank") {
    return "embedding";
  }
  if (
    normalized === "vision.ocr" ||
    normalized === "document.ocr" ||
    normalized === "document.parse" ||
    normalized === "vision.analyze"
  ) {
    return "vision.ocr";
  }
  if (normalized === "image.generate" || normalized === "image.edit" || normalized === "image.enhance") {
    return "image.generate";
  }
  return "chat.fast";
}

export function resolveSlotPolicy(input: {
  readonly policy: ModelRoutingPolicy;
  readonly slotId: ModelCapabilitySlotId;
  readonly hasLocalAttachment?: boolean;
  readonly sensitive?: boolean;
  readonly cloudAuthorized?: boolean;
  readonly hasCloudEndpoint?: boolean;
  readonly isLocalAvailable?: boolean;
  readonly currentMonth?: string;
}): SlotPolicyResolution {
  const { policy, slotId } = input;
  const slot = policy.slots[slotId];
  const localMeta = MODEL_CAPABILITY_SLOT_META[slotId];
  const currentMonth = input.currentMonth ?? currentMonthKey();
  const effectiveUsedTokens =
    policy.budget.resetMonth === currentMonth ? policy.budget.usedTokens : 0;
  const isLocalAvailable = input.isLocalAvailable ?? true;
  const hasAttachment = Boolean(input.hasLocalAttachment);
  const isSensitive = Boolean(input.sensitive);
  const privacyTriggered =
    (hasAttachment && policy.privacyLock.lockLocalAttachments) ||
    (isSensitive && policy.privacyLock.blockCloudForSensitiveDocs);

  if (policy.preset === "local-only") {
    return {
      preset: policy.preset,
      slotId,
      target: "local",
      executionMode: "local-only",
      modelId: slot.target === "local" ? slot.modelId : localMeta.defaultLocalModel,
      ttsModel: slot.ttsModel,
      costTier: "free",
      costBadge: MODEL_COST_TIER_BADGES.free,
      allowCloudEgress: false,
      allowed: isLocalAvailable,
      budgetDowngraded: false,
      privacyLocked: privacyTriggered,
      useByok: false,
      reason: "LOCAL_ONLY_ZERO_EGRESS",
      errorCode: isLocalAvailable ? undefined : "LOCAL_RUNTIME_UNAVAILABLE",
    };
  }

  const wantsCloud = slot.target === "cloud" || slot.target === "private";

  // 1. Privacy lock forces local execution (or blocks cloud egress if local unavailable).
  if (wantsCloud && privacyTriggered) {
    return {
      preset: policy.preset,
      slotId,
      target: "local",
      executionMode: "local-only",
      modelId: localMeta.defaultLocalModel,
      ttsModel: slot.ttsModel,
      costTier: "free",
      costBadge: MODEL_COST_TIER_BADGES.free,
      allowCloudEgress: false,
      allowed: isLocalAvailable,
      budgetDowngraded: false,
      privacyLocked: true,
      useByok: false,
      reason: isLocalAvailable ? "PRIVACY_LOCK_FORCED_LOCAL" : "PRIVACY_LOCK_CLOUD_BLOCKED",
      errorCode: isLocalAvailable ? undefined : "PRIVACY_LOCK_CLOUD_BLOCKED",
    };
  }

  // 2. Monthly token budget exhaustion downgrades cloud-bound slots to local when enabled.
  const limit = policy.budget.limitTokens;
  const budgetExhausted = limit !== null && effectiveUsedTokens >= limit;
  if (wantsCloud && budgetExhausted) {
    if (policy.budget.autoDowngradeToLocal) {
      return {
        preset: policy.preset,
        slotId,
        target: "local",
        executionMode: "local-only",
        modelId: localMeta.defaultLocalModel,
        ttsModel: slot.ttsModel,
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        allowCloudEgress: false,
        allowed: isLocalAvailable,
        budgetDowngraded: true,
        privacyLocked: false,
        useByok: false,
        reason: "BUDGET_EXHAUSTED_DOWNGRADED_TO_LOCAL",
        errorCode: isLocalAvailable ? undefined : "LOCAL_RUNTIME_UNAVAILABLE",
      };
    }
    return {
      preset: policy.preset,
      slotId,
      target: slot.target,
      executionMode: slot.target === "private" ? "private-ai" : "cloud-only",
      modelId: slot.modelId,
      ttsModel: slot.ttsModel,
      costTier: slot.costTier,
      costBadge: slot.costBadge ?? MODEL_COST_TIER_BADGES[slot.costTier],
      allowCloudEgress: false,
      allowed: false,
      budgetDowngraded: false,
      privacyLocked: false,
      useByok: false,
      reason: "MONTHLY_BUDGET_EXCEEDED",
      errorCode: "MONTHLY_BUDGET_EXCEEDED",
    };
  }

  // 3. Slot configured as local.
  if (!wantsCloud) {
    const canFallbackCloud =
      !isLocalAvailable &&
      policy.fallbackRules.onLocalUnavailable === "fallback-cloud" &&
      slot.fallbackToCloud &&
      !privacyTriggered &&
      !budgetExhausted &&
      (!policy.fallbackRules.requireCloudAuthorization || Boolean(input.cloudAuthorized || policy.byok.enabled)) &&
      Boolean(input.hasCloudEndpoint || (policy.byok.enabled && policy.byok.endpoint));

    if (canFallbackCloud) {
      const useByok = policy.byok.enabled && Boolean(policy.byok.endpoint);
      const fallbackTier: ModelCostTier = policy.preset === "hybrid-flagship" ? "flagship" : "standard";
      return {
        preset: policy.preset,
        slotId,
        target: "cloud",
        executionMode: "hybrid-ai",
        modelId: (useByok ? policy.byok.model : null) ?? slot.modelId,
        ttsModel: slot.ttsModel,
        costTier: fallbackTier,
        costBadge: MODEL_COST_TIER_BADGES[fallbackTier],
        allowCloudEgress: true,
        allowed: true,
        budgetDowngraded: false,
        privacyLocked: false,
        useByok,
        reason: "HYBRID_LOCAL_FIRST_WITH_FALLBACK",
      };
    }

    return {
      preset: policy.preset,
      slotId,
      target: "local",
      executionMode: "hybrid-ai",
      modelId: slot.modelId,
      ttsModel: slot.ttsModel,
      costTier: "free",
      costBadge: MODEL_COST_TIER_BADGES.free,
      allowCloudEgress: false,
      allowed: isLocalAvailable,
      budgetDowngraded: false,
      privacyLocked: privacyTriggered,
      useByok: false,
      reason: "LOCAL_ONLY_ZERO_EGRESS",
      errorCode: isLocalAvailable ? undefined : "LOCAL_RUNTIME_UNAVAILABLE",
    };
  }

  // 4. Slot configured for cloud / private.
  const useByok = policy.byok.enabled && (policy.byok.apiKeyConfigured || Boolean(policy.byok.endpoint));
  const cloudAuthorized = Boolean(input.cloudAuthorized || useByok || !policy.fallbackRules.requireCloudAuthorization);
  const hasEndpoint = Boolean(input.hasCloudEndpoint || (policy.byok.enabled && policy.byok.endpoint));

  if (!cloudAuthorized || !hasEndpoint) {
    if (slot.fallbackToLocal && policy.fallbackRules.onCloudUnavailable === "fallback-local" && isLocalAvailable) {
      return {
        preset: policy.preset,
        slotId,
        target: "local",
        executionMode: "hybrid-ai",
        modelId: localMeta.defaultLocalModel,
        ttsModel: slot.ttsModel,
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        allowCloudEgress: false,
        allowed: true,
        budgetDowngraded: false,
        privacyLocked: false,
        useByok: false,
        reason: !cloudAuthorized ? "CLOUD_AUTHORIZATION_REQUIRED" : "CLOUD_ENDPOINT_UNCONFIGURED",
      };
    }
    return {
      preset: policy.preset,
      slotId,
      target: slot.target,
      executionMode: slot.target === "private" ? "private-ai" : "cloud-only",
      modelId: slot.modelId,
      ttsModel: slot.ttsModel,
      costTier: slot.costTier,
      costBadge: slot.costBadge ?? MODEL_COST_TIER_BADGES[slot.costTier],
      allowCloudEgress: false,
      allowed: false,
      budgetDowngraded: false,
      privacyLocked: false,
      useByok: false,
      reason: !cloudAuthorized ? "CLOUD_AUTHORIZATION_REQUIRED" : "CLOUD_ENDPOINT_UNCONFIGURED",
      errorCode: !cloudAuthorized ? "CLOUD_AUTHORIZATION_REQUIRED" : "CLOUD_ENDPOINT_UNCONFIGURED",
    };
  }

  return {
    preset: policy.preset,
    slotId,
    target: slot.target,
    executionMode: slot.target === "private" ? "private-ai" : "hybrid-ai",
    modelId: (useByok && policy.byok.model ? policy.byok.model : null) ?? slot.modelId,
    ttsModel: slot.ttsModel,
    costTier: slot.costTier,
    costBadge: slot.costBadge ?? MODEL_COST_TIER_BADGES[slot.costTier],
    allowCloudEgress: true,
    allowed: true,
    budgetDowngraded: false,
    privacyLocked: false,
    useByok,
    reason: slot.target === "private" ? "PRIVATE_AI_DIRECT" : "CLOUD_ONLY_DIRECT",
  };
}

export interface ExecutionPolicyDecision {
  readonly mode: ExecutionMode;
  readonly primaryTarget: ExecutionTarget | null;
  readonly fallbackTarget: ExecutionTarget | null;
  readonly allowLocal: boolean;
  readonly allowCloudEgress: boolean;
  readonly allowed: boolean;
  readonly reason: ExecutionPolicyReason;
}

/**
 * Pure, deterministic policy evaluator for unified AI execution routing.
 *
 * Guarantees:
 * - `local-only` NEVER permits cloud egress even if `cloudAuthorized === true`.
 * - `hybrid-ai` tries local first; cloud fallback is permitted ONLY when
 *   `cloudAuthorized === true && hasCloudEndpoint === true`.
 * - `private-ai` routes directly to the configured private organization server.
 * - `cloud-only` routes directly to cloud only when authorized and configured.
 */
export function evaluateExecutionPolicy(
  mode: ExecutionMode,
  cloudAuthorized: boolean,
  hasCloudEndpoint: boolean,
): ExecutionPolicyDecision {
  switch (mode) {
    case "local-only":
      return {
        mode,
        primaryTarget: "local",
        fallbackTarget: null,
        allowLocal: true,
        allowCloudEgress: false,
        allowed: true,
        reason: "LOCAL_ONLY_ZERO_EGRESS",
      };

    case "hybrid-ai":
      if (!cloudAuthorized) {
        return {
          mode,
          primaryTarget: "local",
          fallbackTarget: null,
          allowLocal: true,
          allowCloudEgress: false,
          allowed: true,
          reason: "CLOUD_AUTHORIZATION_REQUIRED",
        };
      }
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: "local",
          fallbackTarget: null,
          allowLocal: true,
          allowCloudEgress: false,
          allowed: true,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "local",
        fallbackTarget: "cloud",
        allowLocal: true,
        allowCloudEgress: true,
        allowed: true,
        reason: "HYBRID_LOCAL_FIRST_WITH_FALLBACK",
      };

    case "private-ai":
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "private",
        fallbackTarget: null,
        allowLocal: false,
        allowCloudEgress: true,
        allowed: true,
        reason: "PRIVATE_AI_DIRECT",
      };

    case "cloud-only":
      if (!cloudAuthorized) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_AUTHORIZATION_REQUIRED",
        };
      }
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "cloud",
        fallbackTarget: null,
        allowLocal: false,
        allowCloudEgress: true,
        allowed: true,
        reason: "CLOUD_ONLY_DIRECT",
      };
  }
}
