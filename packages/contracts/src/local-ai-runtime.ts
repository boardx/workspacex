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
