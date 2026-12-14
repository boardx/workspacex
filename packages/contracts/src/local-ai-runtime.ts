/**
 * WorkspaceX Local AI Runtime 2.0 — Capability SDK & Model Manifest 单一事实源。
 *
 * - 架构边界（方案 B）：
 *   · 云端（apps/api）继续使用 PostgreSQL + pgvector；
 *   · 本地 Rust Runtime 2.0 使用 SQLite（元数据/清单/评测）+ LanceDB（本地多模态向量索引）。
 * - 安全红线：Local Only 模式下私密数据绝不因本地能力不足而静默上传云端。
 * - 许可红线：强制排除 LGPL 依赖。
 */
import { z } from "zod";

export const RuntimeSecurityMode = z.enum(["local-only", "hybrid-ai", "private-ai"]);
export type RuntimeSecurityModeValue = z.infer<typeof RuntimeSecurityMode>;

export const HardwareTier = z.enum(["lite-8gb", "standard-16gb", "pro-32gb", "studio-64gb"]);
export type HardwareTierValue = z.infer<typeof HardwareTier>;

export const CapabilityFamily = z.enum([
  "text",
  "embedding",
  "search",
  "audio",
  "document",
  "vision",
  "image",
  "forecast",
]);
export type CapabilityFamilyValue = z.infer<typeof CapabilityFamily>;

export const StandardCapabilityId = z.enum([
  "text.generate",
  "text.structure",
  "text.translate",
  "embedding.encode",
  "search.rerank",
  "audio.transcribe",
  "audio.diarize",
  "audio.synthesize",
  "document.ocr",
  "document.parse",
  "vision.analyze",
  "vision.segment",
  "vision.depth",
  "image.generate",
  "image.edit",
  "image.enhance",
  "forecast.predict",
]);
export type StandardCapabilityIdValue = z.infer<typeof StandardCapabilityId>;

export const InferenceBackendKind = z.enum([
  "mistral.rs",
  "candle",
  "ort",
  "ollama",
  "llama.cpp",
  "sherpa-onnx",
  "dedicated-adapter",
]);
export type InferenceBackendKindValue = z.infer<typeof InferenceBackendKind>;

export const ModelManifest = z.object({
  identity: z.object({
    id: z.string().min(2).max(128),
    displayName: z.string().min(1).max(128),
    version: z.string().min(1).max(64),
    source: z.string().min(1).max(256),
    quantization: z.string().min(1).max(64),
    sha256: z.string().regex(/^([a-f0-9]{64}|pending-verification)$/i),
    sizeMb: z.number().int().positive(),
  }),
  capabilities: z.array(StandardCapabilityId).min(1),
  backends: z.object({
    preferred: InferenceBackendKind,
    fallbacks: z.array(InferenceBackendKind),
    minRamGb: z.number().int().positive(),
    supportedTiers: z.array(HardwareTier).min(1),
  }),
  execution: z.object({
    memoryBudgetMb: z.number().int().positive(),
    loadPolicy: z.enum(["on-demand", "keep-warm", "exclusive-gpu"]),
    allowNetwork: z.boolean(),
  }),
  validation: z.object({
    license: z.string().min(1).max(64),
    lgplFree: z.literal(true),
    macosTested: z.boolean(),
    windowsTested: z.boolean(),
  }),
});
export type ModelManifestValue = z.infer<typeof ModelManifest>;

export const ModelManifestCatalog = z.object({
  schemaVersion: z.literal("2.0"),
  storageEngine: z.object({
    cloud: z.literal("postgresql+pgvector"),
    localMetadata: z.literal("sqlite"),
    localVector: z.literal("lancedb"),
  }),
  models: z.array(ModelManifest).min(1),
});
export type ModelManifestCatalogValue = z.infer<typeof ModelManifestCatalog>;

export const EvidenceProvenance = z.object({
  sourceId: z.string().min(1).optional(),
  timestamp: z.string().min(1),
  modelId: z.string().min(1),
  modelVersion: z.string().min(1),
  backend: InferenceBackendKind,
  securityMode: RuntimeSecurityMode,
});
export type EvidenceProvenanceValue = z.infer<typeof EvidenceProvenance>;

export const CapabilityInvokeRequest = z.object({
  capability: StandardCapabilityId,
  securityMode: RuntimeSecurityMode.default("local-only"),
  cloudAuthorized: z.boolean().default(false),
  preferredModelId: z.string().min(1).optional(),
  input: z.record(z.string(), z.unknown()),
});
export type CapabilityInvokeRequestValue = z.infer<typeof CapabilityInvokeRequest>;

export const CapabilityInvokeResponse = z.object({
  ok: z.boolean(),
  capability: StandardCapabilityId,
  output: z.record(z.string(), z.unknown()).optional(),
  provenance: EvidenceProvenance.optional(),
  latencyMs: z.number().nonnegative(),
  errorCode: z.string().optional(),
  errorMessage: z.string().optional(),
});
export type CapabilityInvokeResponseValue = z.infer<typeof CapabilityInvokeResponse>;

export function resolveHardwareTier(ramGb: number): HardwareTierValue {
  if (ramGb >= 64) return "studio-64gb";
  if (ramGb >= 32) return "pro-32gb";
  if (ramGb >= 16) return "standard-16gb";
  return "lite-8gb";
}

/**
 * 安全策略门禁：Local Only 模式下绝不允许静默回退到云端推理；
 * Hybrid AI 仅在显式获得用户 `cloudAuthorized` 时允许回退云端。
 */
export function isCloudFallbackAllowed(input: {
  readonly securityMode: RuntimeSecurityModeValue;
  readonly cloudAuthorized: boolean;
}): boolean {
  if (input.securityMode === "local-only") return false;
  if (input.securityMode === "hybrid-ai") return input.cloudAuthorized;
  return true;
}

/* ── Skill 离线能力声明与就绪度判定（RT2-201） ─────────────────────────── */

export const HARDWARE_TIER_RANK: Readonly<Record<HardwareTierValue, number>> = {
  "lite-8gb": 1,
  "standard-16gb": 2,
  "pro-32gb": 3,
  "studio-64gb": 4,
};

export function compareHardwareTier(a: HardwareTierValue, b: HardwareTierValue): number {
  return HARDWARE_TIER_RANK[a] - HARDWARE_TIER_RANK[b];
}

export const SkillRuntimeRequirements = z
  .object({
    requiredCapabilities: z.array(StandardCapabilityId).max(16).default([]),
    optionalCapabilities: z.array(StandardCapabilityId).max(16).default([]),
    minHardwareTier: HardwareTier.default("lite-8gb"),
    offlineSupported: z.boolean().default(false),
  })
  .strict();
export type SkillRuntimeRequirementsValue = z.infer<typeof SkillRuntimeRequirements>;

export const SkillOfflineReadinessStatus = z.enum([
  "ready",
  "missing_capabilities",
  "hardware_insufficient",
  "online_only",
]);
export type SkillOfflineReadinessStatusValue = z.infer<typeof SkillOfflineReadinessStatus>;

export interface SkillOfflineReadinessResult {
  readonly status: SkillOfflineReadinessStatusValue;
  readonly offlineSupported: boolean;
  readonly requiredTier: HardwareTierValue;
  readonly missingCapabilities: readonly StandardCapabilityIdValue[];
}

/**
 * 依据本机硬件档位与已就绪的本地能力清单，确定性评估一个 Skill 的离线可执行性。
 */
export function evaluateSkillOfflineReadiness(input: {
  readonly requirements?: SkillRuntimeRequirementsValue;
  readonly deviceTier: HardwareTierValue;
  readonly availableCapabilities: readonly StandardCapabilityIdValue[];
}): SkillOfflineReadinessResult {
  const req = input.requirements;
  if (!req || !req.offlineSupported) {
    return {
      status: "online_only",
      offlineSupported: false,
      requiredTier: req?.minHardwareTier ?? "lite-8gb",
      missingCapabilities: [],
    };
  }

  const available = new Set<StandardCapabilityIdValue>(input.availableCapabilities);
  const missingCapabilities = req.requiredCapabilities.filter(cap => !available.has(cap));

  if (compareHardwareTier(input.deviceTier, req.minHardwareTier) < 0) {
    return {
      status: "hardware_insufficient",
      offlineSupported: true,
      requiredTier: req.minHardwareTier,
      missingCapabilities,
    };
  }

  if (missingCapabilities.length > 0) {
    return {
      status: "missing_capabilities",
      offlineSupported: true,
      requiredTier: req.minHardwareTier,
      missingCapabilities,
    };
  }

  return {
    status: "ready",
    offlineSupported: true,
    requiredTier: req.minHardwareTier,
    missingCapabilities: [],
  };
}

/* ── MCP 分层外联安全策略（RT2-301） ───────────────────────────────────── */

export const McpEgressScope = z.enum(["local", "network"]);
export type McpEgressScopeValue = z.infer<typeof McpEgressScope>;

export type McpEgressPolicyDecision =
  | {
      readonly allowed: true;
      readonly effectiveScope: McpEgressScopeValue;
    }
  | {
      readonly allowed: false;
      readonly effectiveScope: McpEgressScopeValue;
      readonly reasonCode: "MCP_EGRESS_BLOCKED_IN_LOCAL_ONLY" | "MCP_EGRESS_REQUIRES_CLOUD_AUTH";
      readonly detail: string;
    };

/**
 * MCP 外联门禁（fail-closed：未显式标注 `egressScope` 时按 `"network"` 处理）：
 * - `"local"` 工具在所有安全模式下均可进入既有三层授权；
 * - `"network"` 工具在 `local-only` 模式下强制阻断；在 `hybrid-ai` 下需显式 `cloudAuthorized`。
 */
export function evaluateMcpEgressPolicy(input: {
  readonly egressScope?: McpEgressScopeValue;
  readonly securityMode: RuntimeSecurityModeValue;
  readonly cloudAuthorized: boolean;
}): McpEgressPolicyDecision {
  const effectiveScope: McpEgressScopeValue = input.egressScope ?? "network";
  if (effectiveScope === "local") {
    return { allowed: true, effectiveScope };
  }
  if (input.securityMode === "local-only") {
    return {
      allowed: false,
      effectiveScope,
      reasonCode: "MCP_EGRESS_BLOCKED_IN_LOCAL_ONLY",
      detail: "当前处于本地离线安全模式（local-only），已禁止调用外联型 MCP 工具",
    };
  }
  if (input.securityMode === "hybrid-ai" && !input.cloudAuthorized) {
    return {
      allowed: false,
      effectiveScope,
      reasonCode: "MCP_EGRESS_REQUIRES_CLOUD_AUTH",
      detail: "混合模式（hybrid-ai）下调用外联型 MCP 工具需要用户显式授权云端访问",
    };
  }
  return { allowed: true, effectiveScope };
}

/* ── Chat & Agent Harness 统一执行路由与计费模式（RT2-101） ────────────── */

import {
  MODEL_COST_TIER_BADGES,
  resolveSlotPolicy,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
} from "./runtime-execution";

export const ChatExecutionTarget = z.enum(["local-runtime", "cloud-api", "blocked"]);
export type ChatExecutionTargetValue = z.infer<typeof ChatExecutionTarget>;

export const ChatBillingMode = z.enum(["local-zero-credit", "cloud-credit"]);
export type ChatBillingModeValue = z.infer<typeof ChatBillingMode>;

export interface ChatExecutionRouteDecision {
  readonly target: ChatExecutionTargetValue;
  readonly billingMode: ChatBillingModeValue;
  readonly reasonCode:
    | "LOCAL_READY"
    | "CLOUD_FALLBACK_AUTHORIZED"
    | "CLOUD_PRIMARY"
    | "LOCAL_UNAVAILABLE_CLOUD_FORBIDDEN"
    | "CLOUD_AUTH_REQUIRED"
    | "SIGN_IN_REQUIRED";
}

export interface PolicyAwareChatRouteDecision extends ChatExecutionRouteDecision {
  readonly preset: ModelPolicyPreset;
  readonly slotId: ModelCapabilitySlotId;
  readonly costTier: ModelCostTier;
  readonly costBadge: string;
  readonly modelId: string;
  readonly budgetDowngraded: boolean;
  readonly privacyLocked: boolean;
}

export function resolvePolicyAwareChatRoute(input: {
  readonly policy: ModelRoutingPolicy;
  readonly slotId?: ModelCapabilitySlotId;
  readonly isLocalRuntimeHealthy: boolean;
  readonly hasLocalTextCapability: boolean;
  readonly hasAuthenticatedSession: boolean;
  readonly cloudAuthorized: boolean;
  readonly hasCloudEndpoint?: boolean;
  readonly hasLocalAttachment?: boolean;
  readonly sensitive?: boolean;
}): PolicyAwareChatRouteDecision {
  const slotId = input.slotId ?? "chat.fast";
  const localReady = input.isLocalRuntimeHealthy && input.hasLocalTextCapability;
  const resolution = resolveSlotPolicy({
    policy: input.policy,
    slotId,
    hasLocalAttachment: input.hasLocalAttachment,
    sensitive: input.sensitive,
    cloudAuthorized: input.cloudAuthorized,
    hasCloudEndpoint: input.hasCloudEndpoint ?? (input.hasAuthenticatedSession || input.policy.byok.enabled),
    isLocalAvailable: localReady,
  });

  if (resolution.target === "local") {
    if (!resolution.allowed) {
      return {
        target: "blocked",
        billingMode: "local-zero-credit",
        reasonCode: "LOCAL_UNAVAILABLE_CLOUD_FORBIDDEN",
        preset: resolution.preset,
        slotId,
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        modelId: resolution.modelId,
        budgetDowngraded: resolution.budgetDowngraded,
        privacyLocked: resolution.privacyLocked,
      };
    }
    return {
      target: "local-runtime",
      billingMode: "local-zero-credit",
      reasonCode: "LOCAL_READY",
      preset: resolution.preset,
      slotId,
      costTier: "free",
      costBadge: MODEL_COST_TIER_BADGES.free,
      modelId: resolution.modelId,
      budgetDowngraded: resolution.budgetDowngraded,
      privacyLocked: resolution.privacyLocked,
    };
  }

  if (!resolution.allowed) {
    return {
      target: "blocked",
      billingMode: "cloud-credit",
      reasonCode: !input.hasAuthenticatedSession && !input.policy.byok.enabled ? "SIGN_IN_REQUIRED" : "CLOUD_AUTH_REQUIRED",
      preset: resolution.preset,
      slotId,
      costTier: resolution.costTier,
      costBadge: resolution.costBadge,
      modelId: resolution.modelId,
      budgetDowngraded: resolution.budgetDowngraded,
      privacyLocked: resolution.privacyLocked,
    };
  }

  if (!input.hasAuthenticatedSession && !resolution.useByok) {
    if (localReady) {
      return {
        target: "local-runtime",
        billingMode: "local-zero-credit",
        reasonCode: "LOCAL_READY",
        preset: resolution.preset,
        slotId,
        costTier: "free",
        costBadge: MODEL_COST_TIER_BADGES.free,
        modelId: input.policy.slots["chat.fast"].modelId,
        budgetDowngraded: false,
        privacyLocked: resolution.privacyLocked,
      };
    }
    return {
      target: "blocked",
      billingMode: "cloud-credit",
      reasonCode: "SIGN_IN_REQUIRED",
      preset: resolution.preset,
      slotId,
      costTier: resolution.costTier,
      costBadge: resolution.costBadge,
      modelId: resolution.modelId,
      budgetDowngraded: resolution.budgetDowngraded,
      privacyLocked: resolution.privacyLocked,
    };
  }

  return {
    target: "cloud-api",
    billingMode: "cloud-credit",
    reasonCode: resolution.reason === "PRIVATE_AI_DIRECT" ? "CLOUD_PRIMARY" : "CLOUD_FALLBACK_AUTHORIZED",
    preset: resolution.preset,
    slotId,
    costTier: resolution.costTier,
    costBadge: resolution.costBadge,
    modelId: resolution.modelId,
    budgetDowngraded: resolution.budgetDowngraded,
    privacyLocked: resolution.privacyLocked,
  };
}

/**
 * 统一判定 Chat / Agent 推理应走本地 Runtime 2.0 还是云端 API：
 * - `local-only`：本地就绪 → `local-runtime`（零积分）；本地不可用 → `blocked`（绝不静默上云）。
 * - `hybrid-ai`：优先本地就绪 → `local-runtime`；本地不可用时仅在 `cloudAuthorized && hasAuthenticatedSession` 下走 `cloud-api`。
 * - `private-ai`：已登录且允许云端 → `cloud-api`（优先企业私有云，或本地就绪时按需切换）；未登录但本地就绪 → `local-runtime`。
 */
export function resolveChatExecutionRoute(input: {
  readonly securityMode: RuntimeSecurityModeValue;
  readonly isLocalRuntimeHealthy: boolean;
  readonly hasLocalTextCapability: boolean;
  readonly hasAuthenticatedSession: boolean;
  readonly cloudAuthorized: boolean;
  readonly preferCloud?: boolean;
}): ChatExecutionRouteDecision {
  const localReady = input.isLocalRuntimeHealthy && input.hasLocalTextCapability;

  if (input.securityMode === "local-only") {
    if (localReady) {
      return {
        target: "local-runtime",
        billingMode: "local-zero-credit",
        reasonCode: "LOCAL_READY",
      };
    }
    return {
      target: "blocked",
      billingMode: "local-zero-credit",
      reasonCode: "LOCAL_UNAVAILABLE_CLOUD_FORBIDDEN",
    };
  }

  if (input.securityMode === "hybrid-ai") {
    if (localReady && !input.preferCloud) {
      return {
        target: "local-runtime",
        billingMode: "local-zero-credit",
        reasonCode: "LOCAL_READY",
      };
    }
    if (!input.cloudAuthorized) {
      return localReady
        ? {
            target: "local-runtime",
            billingMode: "local-zero-credit",
            reasonCode: "LOCAL_READY",
          }
        : {
            target: "blocked",
            billingMode: "local-zero-credit",
            reasonCode: "CLOUD_AUTH_REQUIRED",
          };
    }
    if (!input.hasAuthenticatedSession) {
      return {
        target: "blocked",
        billingMode: "cloud-credit",
        reasonCode: "SIGN_IN_REQUIRED",
      };
    }
    return {
      target: "cloud-api",
      billingMode: "cloud-credit",
      reasonCode: "CLOUD_FALLBACK_AUTHORIZED",
    };
  }

  // private-ai
  if (input.hasAuthenticatedSession && (input.preferCloud !== false || !localReady)) {
    return {
      target: "cloud-api",
      billingMode: "cloud-credit",
      reasonCode: "CLOUD_PRIMARY",
    };
  }
  if (localReady) {
    return {
      target: "local-runtime",
      billingMode: "local-zero-credit",
      reasonCode: "LOCAL_READY",
    };
  }
  return {
    target: "blocked",
    billingMode: "cloud-credit",
    reasonCode: "SIGN_IN_REQUIRED",
  };
}

/* ── 本地零积分推理回执（RT2-103） ─────────────────────────────────────── */

export const LocalInferenceUsageReceipt = z
  .object({
    runId: z.string().min(1).max(128),
    capability: StandardCapabilityId,
    modelId: z.string().min(1).max(128),
    backend: InferenceBackendKind,
    securityMode: RuntimeSecurityMode,
    billingMode: z.literal("local-zero-credit"),
    cloudCreditDelta: z.literal(0),
    inputTokens: z.number().int().nonnegative().default(0),
    outputTokens: z.number().int().nonnegative().default(0),
    latencyMs: z.number().nonnegative(),
    recordedAt: z.string().datetime(),
  })
  .strict();
export type LocalInferenceUsageReceiptValue = z.infer<typeof LocalInferenceUsageReceipt>;

export function buildLocalZeroCreditReceipt(input: {
  readonly runId: string;
  readonly capability: StandardCapabilityIdValue;
  readonly modelId: string;
  readonly backend: InferenceBackendKindValue;
  readonly securityMode: RuntimeSecurityModeValue;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly latencyMs: number;
  readonly recordedAt?: string;
}): LocalInferenceUsageReceiptValue {
  return LocalInferenceUsageReceipt.parse({
    runId: input.runId,
    capability: input.capability,
    modelId: input.modelId,
    backend: input.backend,
    securityMode: input.securityMode,
    billingMode: "local-zero-credit",
    cloudCreditDelta: 0,
    inputTokens: input.inputTokens ?? 0,
    outputTokens: input.outputTokens ?? 0,
    latencyMs: input.latencyMs,
    recordedAt: input.recordedAt ?? new Date().toISOString(),
  });
}
