/**
 * WorkspaceX Local AI Runtime 2.0 — Unified TypeScript Runtime Executor SDK.
 *
 * Single execution interface shared by Desktop clients (delegating to the local
 * Rust `workspacex-core` gateway `/v1/runtime/execute`) and Browser clients:
 * - Zero-egress `local-only` guarantees and nested attachment/sensitivity privacy locks
 * - v0.3.22 8-model local manifest defaults (`qwen3.5:4b` default local LLM)
 * - Verified Dec 2026 official cloud model IDs (`qwen4-max`, `claude-opus-5-5`,
 *   `gpt-6.3`, `gemini-4`, `deepseek-v4-pro`, `qwen3-omni-flash`, `qwen-image-3.0-pro`, `gpt-image-2.6`)
 * - Unified Desktop + Browser AI capability contract (`Skills`, `MCP`,
 *   `Digital Experts`, `AIDT`) under Presets A/B/C/D with zero silent cloud fallback.
 */

export type ExecutionMode = "local-only" | "hybrid-ai" | "private-ai" | "cloud-only";
export type ExecutionTarget = "local" | "cloud" | "private";
export type ModelPolicyPreset = "local-only" | "hybrid-cn" | "hybrid-flagship" | "custom";
export type ModelCapabilitySlotId = "chat.fast" | "chat.reasoning" | "audio.asr" | "embedding" | "vision.ocr" | "image.generate";
export type ModelCostTier = "free" | "standard" | "flagship";

export type UnifiedEntrySurface = "desktop" | "browser";
export type UnifiedAiFeature = "skill" | "mcp" | "digital-expert" | "aidt";
export type CloudSelectionMode = "explicit-user" | "silent-fallback";
export type CloudVisibilityBadge =
  | "local-default" | "explicit-cloud-authorized" | "explicit-cloud-overriding-preset-a"
  | "explicit-private-authorized" | "blocked-fail-closed";

export interface CloudAuditFlags {
  readonly overridesPresetALocalOnly: boolean; readonly overridesLocalSlot: boolean;
  readonly overridesPrivacyLock: boolean; readonly silentFallbackUsed: boolean;
}

export interface CloudAuthorizationBinding {
  readonly userId: string; readonly modelId: string; readonly provider: string; readonly endpoint?: string;
}

export interface UnifiedCloudSelectionContext {
  readonly selectionMode?: CloudSelectionMode;
  readonly requestedCloudModelId?: string; readonly requestedCloudProvider?: string; readonly requestedCloudEndpoint?: string;
  readonly allowedCloudModels?: readonly string[];
  readonly actorUserId?: string; readonly authorizationBinding?: CloudAuthorizationBinding;
  readonly verifiedByokKeyPresent?: boolean; readonly explicitUserCloudConsent?: boolean; readonly explicitPrivacyOverride?: boolean;
  readonly hasLocalAttachment?: boolean; readonly isSensitiveDoc?: boolean;
  readonly monthlyBudgetLimitUsd?: number | null; readonly monthlyBudgetRemainingUsd?: number; readonly estimatedRequestCostUsd?: number;
}

export interface ModelSlotConfig {
  readonly slotId: ModelCapabilitySlotId; readonly target: ExecutionTarget; readonly modelId: string;
  readonly costTier: ModelCostTier; readonly costBadge?: string;
  readonly fallbackToLocal: boolean; readonly fallbackToCloud: boolean; readonly ttsModel?: string;
}

export interface ModelRoutingPolicy {
  readonly version: 1;
  readonly preset: ModelPolicyPreset;
  readonly slots: Readonly<Record<ModelCapabilitySlotId, ModelSlotConfig>>;
  readonly byok: {
    readonly enabled: boolean; readonly provider: string; readonly endpoint?: string | null;
    readonly model?: string | null; readonly apiKeyConfigured: boolean; readonly apiKeyMasked: string | null;
  };
  readonly budget: {
    readonly limitTokens: number | null; readonly usedTokens: number; readonly resetMonth: string;
    readonly autoDowngradeToLocal: boolean; readonly monthlyLimitUsd?: number | null;
  };
  readonly privacyLock: { readonly lockLocalAttachments: boolean; readonly blockCloudForSensitiveDocs: boolean };
  readonly fallbackRules: {
    readonly onLocalUnavailable: "fail" | "fallback-cloud";
    readonly onCloudUnavailable: "fail" | "fallback-local";
    readonly requireCloudAuthorization: boolean;
  };
  readonly updatedAt: string;
}

export interface UnifiedCapabilityInvokeRequest {
  readonly capability: string; readonly executionMode?: ExecutionMode; readonly cloudAuthorized?: boolean;
  readonly preferredModelId?: string; readonly cloudEndpoint?: string; readonly cloudApiKey?: string; readonly cloudModel?: string;
  readonly slotId?: ModelCapabilitySlotId; readonly hasLocalAttachment?: boolean; readonly sensitive?: boolean;
  readonly input?: Record<string, unknown>; readonly traceId?: string; readonly cloudSelection?: UnifiedCloudSelectionContext;
}

export interface ExecutionProvenance {
  readonly timestamp: string; readonly executionMode: ExecutionMode; readonly actualTarget: ExecutionTarget;
  readonly fallbackTriggered: boolean; readonly cloudAuthorized: boolean;
  readonly modelId: string; readonly modelVersion: string; readonly backend: string;
  readonly policyPreset?: ModelPolicyPreset; readonly slotId?: ModelCapabilitySlotId;
  readonly costTier?: ModelCostTier; readonly budgetDowngraded?: boolean; readonly privacyLocked?: boolean;
}

export interface UnifiedCapabilityInvokeResponse {
  readonly ok: boolean; readonly capability: string; readonly output?: Record<string, unknown>;
  readonly provenance?: ExecutionProvenance; readonly memory?: Record<string, unknown>;
  readonly latencyMs: number; readonly errorCode?: string; readonly errorMessage?: string;
  readonly modeBadge?: CloudVisibilityBadge; readonly auditFlags?: CloudAuditFlags;
}

export type ExecutionPolicyReason =
  | "LOCAL_ONLY_ZERO_EGRESS" | "HYBRID_LOCAL_FIRST_WITH_FALLBACK" | "CLOUD_AUTHORIZATION_REQUIRED"
  | "CLOUD_ENDPOINT_UNCONFIGURED" | "PRIVATE_AI_DIRECT" | "CLOUD_ONLY_DIRECT";

export interface ExecutionPolicyDecision {
  readonly mode: ExecutionMode;
  readonly primaryTarget: ExecutionTarget | null;
  readonly fallbackTarget: ExecutionTarget | null;
  readonly allowLocal: boolean;
  readonly allowCloudEgress: boolean;
  readonly allowed: boolean;
  readonly reason: ExecutionPolicyReason;
}

function makeDecision(
  mode: ExecutionMode, primaryTarget: ExecutionTarget | null, fallbackTarget: ExecutionTarget | null,
  allowLocal: boolean, allowCloudEgress: boolean, allowed: boolean, reason: ExecutionPolicyReason,
): ExecutionPolicyDecision {
  return { mode, primaryTarget, fallbackTarget, allowLocal, allowCloudEgress, allowed, reason };
}

export function evaluateExecutionPolicy(
  mode: ExecutionMode,
  cloudAuthorized: boolean,
  hasCloudEndpoint: boolean,
): ExecutionPolicyDecision {
  switch (mode) {
    case "local-only":
      return makeDecision(mode, "local", null, true, false, true, "LOCAL_ONLY_ZERO_EGRESS");
    case "hybrid-ai":
      if (!cloudAuthorized) return makeDecision(mode, "local", null, true, false, true, "CLOUD_AUTHORIZATION_REQUIRED");
      if (!hasCloudEndpoint) return makeDecision(mode, "local", null, true, false, true, "CLOUD_ENDPOINT_UNCONFIGURED");
      return makeDecision(mode, "local", "cloud", true, true, true, "HYBRID_LOCAL_FIRST_WITH_FALLBACK");
    case "private-ai":
      if (!hasCloudEndpoint) return makeDecision(mode, null, null, false, false, false, "CLOUD_ENDPOINT_UNCONFIGURED");
      return makeDecision(mode, "private", null, false, true, true, "PRIVATE_AI_DIRECT");
    case "cloud-only":
      if (!cloudAuthorized) return makeDecision(mode, null, null, false, false, false, "CLOUD_AUTHORIZATION_REQUIRED");
      if (!hasCloudEndpoint) return makeDecision(mode, null, null, false, false, false, "CLOUD_ENDPOINT_UNCONFIGURED");
      return makeDecision(mode, "cloud", null, false, true, true, "CLOUD_ONLY_DIRECT");
  }
}

export const DEFAULT_LOCAL_LLM_MODEL = "qwen3.5:4b";
export const DEFAULT_CLOUD_MODEL = "gpt-4o-mini";

export const V0322_LOCAL_MODEL_IDS = [
  "qwen3.5:4b", "qwen3-embedding:0.6b", "qwen3-asr-0.6b-int8", "pp-ocrv5-mobile",
  "u2netp", "flux2-klein-4b", "qwen3-tts-0.6b-customvoice", "depth-anything-v2-small",
] as const;

export const DEC_2026_CLOUD_MODEL_IDS = [
  "qwen4-max", "qwen3-omni-flash", "qwen-image-3.0-pro", "qwen-max",
  "deepseek-v4-pro", "deepseek-v4", "claude-opus-5-5", "claude-sonnet-5-5",
  "gpt-6.3", "gpt-6.3-astra", "gpt-6.1-terra", "gpt-image-2.6",
  "gemini-4-pro", "gemini-4-flash", "gemini-4-carbon", "nano-banana-3",
  "text-embedding-v4", "text-embedding-3-large",
] as const;

export const LOCAL_SLOT_FALLBACK_MODELS: Readonly<Record<ModelCapabilitySlotId, string>> = {
  "chat.fast": DEFAULT_LOCAL_LLM_MODEL,
  "chat.reasoning": DEFAULT_LOCAL_LLM_MODEL,
  "audio.asr": "qwen3-asr-0.6b-int8",
  embedding: "qwen3-embedding:0.6b",
  "vision.ocr": DEFAULT_LOCAL_LLM_MODEL,
  "image.generate": "flux2-klein-4b",
};

const LOCAL_MODEL_PREFIXES = ["ollama:", "local:", "mlx:", "llama.cpp:", "gguf:"] as const;
const CLOUD_MODEL_PREFIXES = [
  "qwen4-", "qwen3.8-", "qwen3-omni-", "qwen-image-", "qwen-max-", "qwen-plus-",
  "qwen-turbo-", "qwen-vl-", "deepseek-v4", "nano-banana", "text-embedding-v",
  "text-embedding-3-", "claude-", "gpt-", "gemini-",
] as const;
const CLOUD_EXACT_IDS: ReadonlySet<string> = new Set([
  "qwen3.5-plus", "qwen3.5-max", "qwen3.5-turbo", "qwen3.5-flash",
  "qwen-max", "qwen-plus", "qwen-turbo", "deepseek-r1", "deepseek-chat", "deepseek-reasoner",
]);

export const KNOWN_LOCAL_MODEL_IDS: ReadonlySet<string> = new Set<string>([
  ...V0322_LOCAL_MODEL_IDS, "qwen3.5:2b", "qwen3.5:4b-mlx", "qwen3.5:9b",
  "sensevoice-small-int8", "qwen3-tts-q5-k", "forma-3d-engine",
]);

const COST_BADGES: Readonly<Record<ModelCostTier, string>> = {
  free: "本机免费", standard: "标准计费 1x-2x", flagship: "旗舰计费 8x-15x",
};

const NO_AUDIT_OVERRIDES: CloudAuditFlags = {
  overridesPresetALocalOnly: false, overridesLocalSlot: false, overridesPrivacyLock: false, silentFallbackUsed: false,
};

export function isCloudModelId(modelId: string): boolean {
  const lower = modelId.trim().toLowerCase();
  if (!lower || KNOWN_LOCAL_MODEL_IDS.has(lower)) return false;
  if (LOCAL_MODEL_PREFIXES.some((p) => lower.startsWith(p))) return false;
  return CLOUD_EXACT_IDS.has(lower) || CLOUD_MODEL_PREFIXES.some((p) => lower.startsWith(p));
}

export function isLocalOnlyModelId(modelId: string, policy?: ModelRoutingPolicy): boolean {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized) return false;
  if (LOCAL_MODEL_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  if (KNOWN_LOCAL_MODEL_IDS.has(normalized)) return true;
  if (policy) {
    for (const slot of Object.values(policy.slots)) {
      if (slot.target === "local" && slot.modelId.trim().toLowerCase() === normalized) return true;
      if (slot.ttsModel && slot.ttsModel.trim().toLowerCase() === normalized) return true;
    }
  }
  return false;
}

export function createDefaultPolicyForPreset(preset: ModelPolicyPreset = "local-only", now: Date = new Date()): ModelRoutingPolicy {
  const resetMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const slot = (
    slotId: ModelCapabilitySlotId, target: ExecutionTarget, modelId: string,
    costTier: ModelCostTier, fallbackToCloud = false, ttsModel?: string,
  ): ModelSlotConfig => ({
    slotId, target, modelId, costTier, costBadge: COST_BADGES[costTier],
    fallbackToLocal: true, fallbackToCloud, ...(ttsModel ? { ttsModel } : {}),
  });

  const effective = preset === "custom" ? "hybrid-cn" : preset;
  const asr = slot("audio.asr", "local", "qwen3-asr-0.6b-int8", "free", false, "qwen3-tts-0.6b-customvoice");
  const emb = slot("embedding", "local", "qwen3-embedding:0.6b", "free");
  const fast = slot("chat.fast", "local", DEFAULT_LOCAL_LLM_MODEL, "free", effective !== "local-only");
  const slots: Record<ModelCapabilitySlotId, ModelSlotConfig> =
    effective === "local-only"
      ? { "chat.fast": fast, "chat.reasoning": slot("chat.reasoning", "local", DEFAULT_LOCAL_LLM_MODEL, "free"), "audio.asr": asr, embedding: emb, "vision.ocr": slot("vision.ocr", "local", DEFAULT_LOCAL_LLM_MODEL, "free"), "image.generate": slot("image.generate", "local", "flux2-klein-4b", "free") }
      : effective === "hybrid-cn"
        ? { "chat.fast": fast, "chat.reasoning": slot("chat.reasoning", "cloud", "qwen4-max", "standard"), "audio.asr": asr, embedding: emb, "vision.ocr": slot("vision.ocr", "cloud", "qwen3-omni-flash", "standard"), "image.generate": slot("image.generate", "cloud", "qwen-image-3.0-pro", "standard") }
        : { "chat.fast": fast, "chat.reasoning": slot("chat.reasoning", "cloud", "claude-opus-5-5", "flagship"), "audio.asr": asr, embedding: emb, "vision.ocr": slot("vision.ocr", "cloud", "gpt-6.1-terra", "flagship"), "image.generate": slot("image.generate", "cloud", "gpt-image-2.6", "flagship") };

  return {
    version: 1, preset, slots,
    byok: { enabled: false, provider: "openai", endpoint: null, model: null, apiKeyConfigured: false, apiKeyMasked: null },
    budget: { limitTokens: preset === "local-only" ? null : 2_000_000, usedTokens: 0, resetMonth, autoDowngradeToLocal: true },
    privacyLock: { lockLocalAttachments: true, blockCloudForSensitiveDocs: true },
    fallbackRules: { onLocalUnavailable: preset === "local-only" ? "fail" : "fallback-cloud", onCloudUnavailable: "fallback-local", requireCloudAuthorization: true },
    updatedAt: now.toISOString(),
  };
}

const REASONING_EXACT: ReadonlySet<string> = new Set([
  "chat.reasoning", "agent.reason", "text.structure", "forecast.predict",
  "skill", "skills", "mcp", "digital-expert", "digital-experts", "aidt", "aidt-7step",
]);
const REASONING_PREFIXES = ["skill.", "skills.", "mcp.", "digital-expert.", "expert.", "aidt."] as const;
const ASR_EXACT: ReadonlySet<string> = new Set(["audio.asr", "audio.transcribe", "audio.synthesize", "audio.diarize", "audio.tts"]);
const EMBEDDING_EXACT: ReadonlySet<string> = new Set(["embedding", "embedding.encode", "search.rerank"]);
const VISION_EXACT: ReadonlySet<string> = new Set([
  "vision.ocr", "document.ocr", "document.parse", "vision.analyze",
  "vision.segment", "vision.depth", "vision.remove_bg", "image.remove_bg",
]);
const IMAGE_EXACT: ReadonlySet<string> = new Set(["image.generate", "image.edit", "image.enhance"]);

export function resolveCapabilitySlotId(capability: string, hint?: ModelCapabilitySlotId): ModelCapabilitySlotId {
  if (hint) return hint;
  const norm = capability.trim().toLowerCase();
  if (REASONING_EXACT.has(norm) || REASONING_PREFIXES.some((p) => norm.startsWith(p))) return "chat.reasoning";
  if (ASR_EXACT.has(norm)) return "audio.asr";
  if (EMBEDDING_EXACT.has(norm)) return "embedding";
  if (VISION_EXACT.has(norm)) return "vision.ocr";
  if (IMAGE_EXACT.has(norm)) return "image.generate";
  return "chat.fast";
}

export interface ExplicitCloudGateDecision {
  readonly allowed: boolean; readonly target: ExecutionTarget; readonly reasonCode: string;
  readonly modeBadge: CloudVisibilityBadge; readonly auditFlags: CloudAuditFlags; readonly effectiveModelId: string;
}

export function evaluateExplicitCloudSelection(
  policy: ModelRoutingPolicy,
  input: {
    readonly slotId: ModelCapabilitySlotId;
    readonly cloudAuthorized: boolean;
    readonly selection: UnifiedCloudSelectionContext;
  },
): ExplicitCloudGateDecision {
  const { slotId, cloudAuthorized, selection } = input;
  const slot = policy.slots[slotId];
  const localModelId = resolveLocalModelForSlot(policy, slotId);
  const isPresetA = policy.preset === "local-only";
  const isLocalSlot = !isPresetA && slot.target === "local";
  const fail = (reasonCode: string, modeBadge: CloudVisibilityBadge = "blocked-fail-closed"): ExplicitCloudGateDecision => ({
    allowed: false, target: "local", reasonCode, modeBadge, auditFlags: { ...NO_AUDIT_OVERRIDES }, effectiveModelId: localModelId,
  });

  if (selection.selectionMode === "silent-fallback") {
    return fail(isPresetA ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN" : "SILENT_FALLBACK_FORBIDDEN", "local-default");
  }
  if (policy.privacyLock.lockLocalAttachments && selection.hasLocalAttachment === undefined) {
    return fail("PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN");
  }
  if (policy.privacyLock.blockCloudForSensitiveDocs && selection.isSensitiveDoc === undefined) {
    return fail("PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN");
  }
  const privacyTriggered =
    (policy.privacyLock.lockLocalAttachments && selection.hasLocalAttachment === true) ||
    (policy.privacyLock.blockCloudForSensitiveDocs && selection.isSensitiveDoc === true);
  const privacyOverridden =
    privacyTriggered && selection.explicitPrivacyOverride === true && selection.explicitUserCloudConsent === true;
  if (privacyTriggered && !privacyOverridden) return fail("PRIVACY_LOCK_BLOCKED");
  if (selection.explicitUserCloudConsent !== true) {
    return fail(isPresetA ? "PRESET_A_EXPLICIT_CONSENT_REQUIRED" : isLocalSlot ? "LOCAL_SLOT_EXPLICIT_CONSENT_REQUIRED" : "EXPLICIT_CONSENT_REQUIRED");
  }
  const verifiedPolicyByok = policy.byok.enabled === true && policy.byok.apiKeyConfigured === true;
  const hasVerifiedByok = selection.verifiedByokKeyPresent === true || (selection.verifiedByokKeyPresent !== false && verifiedPolicyByok);
  if (!(cloudAuthorized === true || hasVerifiedByok)) return fail("CLOUD_AUTH_REQUIRED");

  const trimmedModelId = selection.requestedCloudModelId?.trim() ?? "";
  if (!trimmedModelId) return fail("EXPLICIT_CLOUD_MODEL_REQUIRED");
  if (isLocalOnlyModelId(trimmedModelId, policy)) return fail("LOCAL_MODEL_ID_REJECTED_FOR_CLOUD");
  if (selection.allowedCloudModels !== undefined && !selection.allowedCloudModels.includes(trimmedModelId)) {
    return fail("CLOUD_MODEL_NOT_IN_ALLOWLIST");
  }
  const binding = selection.authorizationBinding;
  if (!binding) return fail("AUTHORIZATION_BINDING_REQUIRED");
  const actorUserId = selection.actorUserId?.trim() ?? "";
  const provider = selection.requestedCloudProvider?.trim() ?? "";
  const endpoint = selection.requestedCloudEndpoint?.trim();
  const endpointMismatch = (binding.endpoint !== undefined || endpoint !== undefined) && binding.endpoint !== endpoint;
  if (!actorUserId || !provider || binding.userId !== actorUserId || binding.modelId !== trimmedModelId || binding.provider !== provider || endpointMismatch) {
    return fail("AUTHORIZATION_BINDING_MISMATCH");
  }
  const configuredLimitUsd = selection.monthlyBudgetLimitUsd !== undefined ? selection.monthlyBudgetLimitUsd : (policy.budget.monthlyLimitUsd ?? null);
  if (configuredLimitUsd !== null && selection.monthlyBudgetRemainingUsd === undefined) return fail("BUDGET_STATE_UNKNOWN");
  const est = selection.estimatedRequestCostUsd ?? 0;
  const usdExhausted =
    selection.monthlyBudgetRemainingUsd !== undefined &&
    (selection.monthlyBudgetRemainingUsd <= 0 || selection.monthlyBudgetRemainingUsd - est < 0);
  const effectiveUsed = policy.budget.resetMonth === currentUtcMonth() ? policy.budget.usedTokens : 0;
  const tokenExhausted = policy.budget.limitTokens !== null && effectiveUsed >= policy.budget.limitTokens;
  if (usdExhausted || tokenExhausted) return fail("MONTHLY_BUDGET_EXHAUSTED");

  if (isPresetA || isLocalSlot) {
    return {
      allowed: true,
      target: "cloud",
      reasonCode: isPresetA ? "LOCAL_ONLY_EXPLICIT_CLOUD_OVERRIDE_ALLOWED" : "LOCAL_SLOT_EXPLICIT_CLOUD_OVERRIDE_ALLOWED",
      modeBadge: isPresetA ? "explicit-cloud-overriding-preset-a" : "explicit-cloud-authorized",
      auditFlags: { overridesPresetALocalOnly: isPresetA, overridesLocalSlot: true, overridesPrivacyLock: privacyOverridden, silentFallbackUsed: false },
      effectiveModelId: trimmedModelId,
    };
  }
  const isPrivate = slot.target === "private";
  return {
    allowed: true,
    target: slot.target,
    reasonCode: isPrivate ? "EXPLICIT_PRIVATE_ALLOWED" : "EXPLICIT_CLOUD_ALLOWED",
    modeBadge: isPrivate ? "explicit-private-authorized" : "explicit-cloud-authorized",
    auditFlags: { overridesPresetALocalOnly: false, overridesLocalSlot: false, overridesPrivacyLock: privacyOverridden, silentFallbackUsed: false },
    effectiveModelId: trimmedModelId,
  };
}

export interface UnifiedDualEntryAccessDecision {
  readonly allowed: boolean; readonly entrySurface: UnifiedEntrySurface; readonly feature: UnifiedAiFeature;
  readonly requestedTarget: "local" | "cloud"; readonly effectiveTarget: ExecutionTarget | "blocked";
  readonly reason: string; readonly visibilityBadge: CloudVisibilityBadge;
  readonly silentCloudFallbackBlocked: boolean; readonly effectiveModelId?: string;
}

export function evaluateUnifiedCapabilityAccess(
  policy: ModelRoutingPolicy,
  input: {
    readonly entrySurface: UnifiedEntrySurface; readonly feature: UnifiedAiFeature;
    readonly executionTarget: "local" | "cloud"; readonly slotId?: ModelCapabilitySlotId;
    readonly localRuntimeReady?: boolean; readonly requiredModelInstalled?: boolean;
    readonly cloudAuthorized?: boolean; readonly cloudSelection?: UnifiedCloudSelectionContext;
  },
): UnifiedDualEntryAccessDecision {
  const slotId = resolveCapabilitySlotId(input.feature, input.slotId);
  const blocked = (reason: string, silentCloudFallbackBlocked: boolean): UnifiedDualEntryAccessDecision => ({
    allowed: false, entrySurface: input.entrySurface, feature: input.feature, requestedTarget: input.executionTarget,
    effectiveTarget: "blocked", reason, visibilityBadge: "blocked-fail-closed", silentCloudFallbackBlocked,
  });

  if (input.executionTarget === "local") {
    if (input.entrySurface === "browser") return blocked("BROWSER_LOCAL_EXECUTION_UNSUPPORTED", true);
    if (input.localRuntimeReady !== true) return blocked("LOCAL_RUNTIME_NOT_RUNNING", true);
    if (input.requiredModelInstalled !== true) return blocked("LOCAL_MODEL_NOT_INSTALLED", true);
    return {
      allowed: true, entrySurface: input.entrySurface, feature: input.feature, requestedTarget: "local",
      effectiveTarget: "local", reason: "LOCAL_EXECUTION_ALLOWED", visibilityBadge: "local-default",
      silentCloudFallbackBlocked: false, effectiveModelId: resolveLocalModelForSlot(policy, slotId),
    };
  }
  if (!input.cloudSelection) return blocked("CLOUD_REQUEST_REQUIRED", false);
  const decision = evaluateExplicitCloudSelection(policy, {
    slotId, cloudAuthorized: input.cloudAuthorized === true, selection: input.cloudSelection,
  });
  return {
    allowed: decision.allowed, entrySurface: input.entrySurface, feature: input.feature, requestedTarget: "cloud",
    effectiveTarget: decision.allowed ? decision.target : "blocked", reason: decision.reasonCode,
    visibilityBadge: decision.modeBadge,
    silentCloudFallbackBlocked: input.cloudSelection.selectionMode === "silent-fallback",
    effectiveModelId: decision.effectiveModelId,
  };
}

export interface UnifiedRuntimeExecutorOptions {
  readonly clientKind?: "desktop" | "browser"; readonly localGatewayUrl?: string;
  readonly cloudEndpoint?: string; readonly cloudApiKey?: string; readonly privateAiEndpoint?: string;
  readonly defaultExecutionMode?: ExecutionMode; readonly policy?: ModelRoutingPolicy;
  readonly strictZeroSilentFallback?: boolean; readonly fetchImpl?: typeof fetch;
}

function currentUtcMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}
function nowSeconds(): string { return String(Math.floor(Date.now() / 1000)); }
function trimUrl(url?: string): string | undefined {
  const trimmed = url?.trim().replace(/\/+$/, "");
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function resolveLocalModelForSlot(policy: ModelRoutingPolicy | undefined, slotId: ModelCapabilitySlotId): string {
  if (!policy) return LOCAL_SLOT_FALLBACK_MODELS[slotId];
  const slot = policy.slots[slotId];
  if (slot.target !== "local" || isCloudModelId(slot.modelId)) return LOCAL_SLOT_FALLBACK_MODELS[slotId];
  if (slotId === "chat.reasoning" && slot.modelId === "qwen3.5:9b" && policy.preset !== "custom") {
    return DEFAULT_LOCAL_LLM_MODEL;
  }
  return slot.modelId;
}

function sanitizeLocalPreferredModel(
  preferredModelId: string | undefined,
  policy: ModelRoutingPolicy | undefined,
  slotId: ModelCapabilitySlotId,
): string | undefined {
  if (preferredModelId && !isCloudModelId(preferredModelId)) return preferredModelId;
  return policy ? resolveLocalModelForSlot(policy, slotId) : preferredModelId ? LOCAL_SLOT_FALLBACK_MODELS[slotId] : undefined;
}

function presetDefaultCloudModel(preset: ModelPolicyPreset | undefined, slotId: ModelCapabilitySlotId): string | undefined {
  if (preset === "hybrid-cn" || preset === "custom") {
    if (slotId === "vision.ocr") return "qwen3-omni-flash";
    if (slotId === "image.generate") return "qwen-image-3.0-pro";
    if (slotId === "embedding") return "text-embedding-v4";
    return "qwen4-max";
  }
  if (preset === "hybrid-flagship") {
    if (slotId === "vision.ocr") return "gpt-6.1-terra";
    if (slotId === "image.generate") return "gpt-image-2.6";
    if (slotId === "embedding") return "text-embedding-3-large";
    return "claude-opus-5-5";
  }
  return undefined;
}

function makeProvenance(
  executionMode: ExecutionMode, actualTarget: ExecutionTarget, cloudAuthorized: boolean,
  modelId: string, modelVersion: string, backend: string,
  extra?: Partial<ExecutionProvenance>, fallbackTriggered = false,
): ExecutionProvenance {
  return { timestamp: nowSeconds(), executionMode, actualTarget, fallbackTriggered, cloudAuthorized, modelId, modelVersion, backend, ...extra };
}

function failResponse(
  capability: string, startedAt: number, errorCode: string, errorMessage: string,
  provenance: ExecutionProvenance, modeBadge?: CloudVisibilityBadge, auditFlags?: CloudAuditFlags,
): UnifiedCapabilityInvokeResponse {
  return {
    ok: false, capability, provenance, latencyMs: Date.now() - startedAt, errorCode, errorMessage,
    ...(modeBadge ? { modeBadge } : {}), ...(auditFlags ? { auditFlags } : {}),
  };
}

export class UnifiedRuntimeExecutor {
  private readonly clientKind: "desktop" | "browser";
  private readonly localGatewayUrl?: string;
  private readonly cloudEndpoint?: string;
  private readonly cloudApiKey?: string;
  private readonly privateAiEndpoint?: string;
  private readonly defaultExecutionMode: ExecutionMode;
  private readonly strictZeroSilentFallback: boolean;
  private policy?: ModelRoutingPolicy;
  private readonly fetchImpl: typeof fetch;

  constructor(options: UnifiedRuntimeExecutorOptions = {}) {
    this.localGatewayUrl = trimUrl(options.localGatewayUrl);
    this.cloudEndpoint = trimUrl(options.cloudEndpoint);
    this.cloudApiKey = options.cloudApiKey?.trim() || undefined;
    this.privateAiEndpoint = trimUrl(options.privateAiEndpoint);
    this.clientKind = options.clientKind ?? (this.localGatewayUrl ? "desktop" : "browser");
    this.defaultExecutionMode = options.defaultExecutionMode ?? "local-only";
    this.strictZeroSilentFallback = options.strictZeroSilentFallback !== false;
    this.policy = options.policy;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  setPolicy(policy: ModelRoutingPolicy | undefined): void {
    this.policy = policy;
  }

  getPolicy(): ModelRoutingPolicy | undefined {
    return this.policy;
  }

  async syncPolicyFromGateway(): Promise<ModelRoutingPolicy | null> {
    if (!this.localGatewayUrl) return null;
    try {
      const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/policy`, { method: "GET" });
      if (!resp.ok) return null;
      const body = (await resp.json()) as { ok?: boolean; policy?: ModelRoutingPolicy };
      if (body?.ok && body.policy) {
        this.policy = body.policy;
        return body.policy;
      }
      return null;
    } catch {
      return null;
    }
  }

  async execute(request: UnifiedCapabilityInvokeRequest): Promise<UnifiedCapabilityInvokeResponse> {
    const startedAt = Date.now();
    const slotId = resolveCapabilitySlotId(request.capability, request.slotId);
    const activePolicy = this.policy;
    const input = request.input ?? {};
    const nestedAttachment =
      input.hasLocalAttachment === true || (Array.isArray(input.attachments) && input.attachments.length > 0);
    const nestedSensitive = input.sensitive === true;
    const hasLocalAttachment = Boolean(request.hasLocalAttachment) || nestedAttachment;
    const sensitive = Boolean(request.sensitive) || nestedSensitive;

    if (request.cloudSelection || this.strictZeroSilentFallback) {
      return this.executeStrictContractPath({
        request, slotId, activePolicy, input, nestedAttachment, nestedSensitive, hasLocalAttachment, sensitive, startedAt,
      });
    }

    let executionMode: ExecutionMode = request.executionMode ?? this.defaultExecutionMode;
    const explicitRequestAuth =
      request.cloudAuthorized === true ||
      (request.cloudAuthorized !== false && Boolean(request.cloudApiKey?.trim()));
    let cloudAuthorized = explicitRequestAuth;
    let preferredModelId = request.preferredModelId;
    let cloudModel = request.cloudModel;
    const policyPreset = activePolicy?.preset;
    let costTier: ModelCostTier | undefined;
    let budgetDowngraded = false;
    let privacyLocked = false;
    let remoteEndpointFromPolicy: string | undefined;

    if (activePolicy) {
      const slot = activePolicy.slots[slotId];
      costTier = slot.costTier;
      const verifiedPolicyByok =
        activePolicy.byok.enabled === true && activePolicy.byok.apiKeyConfigured === true;
      remoteEndpointFromPolicy =
        activePolicy.byok.enabled && (activePolicy.byok.apiKeyConfigured || explicitRequestAuth)
          ? trimUrl(activePolicy.byok.endpoint ?? undefined)
          : undefined;
      const configured =
        slot.target === "private"
          ? this.privateAiEndpoint ?? remoteEndpointFromPolicy
          : remoteEndpointFromPolicy ?? this.cloudEndpoint;
      const override = trimUrl(request.cloudEndpoint);
      const endpoint = override ?? configured;
      const policyGrantApplies = !override || override === configured;
      const effectiveUsed = activePolicy.budget.resetMonth === currentUtcMonth() ? activePolicy.budget.usedTokens : 0;
      const budgetExhausted = activePolicy.budget.limitTokens !== null && effectiveUsed >= activePolicy.budget.limitTokens;
      const privacyTriggered =
        (hasLocalAttachment && activePolicy.privacyLock.lockLocalAttachments) ||
        (sensitive && activePolicy.privacyLock.blockCloudForSensitiveDocs);

      if (activePolicy.preset === "local-only" || request.executionMode === "local-only") {
        executionMode = "local-only";
        cloudAuthorized = false;
        costTier = "free";
        privacyLocked = privacyTriggered;
        preferredModelId = sanitizeLocalPreferredModel(preferredModelId, activePolicy, slotId);
      } else if (privacyTriggered) {
        executionMode = "local-only";
        cloudAuthorized = false;
        costTier = "free";
        privacyLocked = true;
        preferredModelId = resolveLocalModelForSlot(activePolicy, slotId);
      } else if ((slot.target === "cloud" || slot.target === "private") && budgetExhausted) {
        if (activePolicy.budget.autoDowngradeToLocal) {
          executionMode = "local-only";
          cloudAuthorized = false;
          costTier = "free";
          budgetDowngraded = true;
          preferredModelId = LOCAL_SLOT_FALLBACK_MODELS[slotId];
        } else {
          const blockedMode: ExecutionMode = slot.target === "private" ? "private-ai" : "cloud-only";
          return failResponse(
            request.capability,
            startedAt,
            "MONTHLY_BUDGET_EXCEEDED",
            "Monthly token budget exceeded and auto-downgrade is disabled",
            makeProvenance(blockedMode, slot.target, cloudAuthorized, slot.modelId, slot.target, "policy-guardrail", {
              policyPreset, slotId, costTier, budgetDowngraded: false, privacyLocked: false,
            }),
          );
        }
      } else if (slot.target === "local") {
        const canRetry =
          !budgetExhausted &&
          request.executionMode !== "private-ai" &&
          activePolicy.fallbackRules.onLocalUnavailable === "fallback-cloud" &&
          slot.fallbackToCloud;
        // B-02: Never grant implicit cloudAuthorized merely from requireCloudAuthorization === false
        // or an unverified BYOK endpoint without apiKeyConfigured === true.
        cloudAuthorized =
          canRetry &&
          Boolean(endpoint) &&
          (explicitRequestAuth ||
            (request.cloudAuthorized !== false && policyGrantApplies && verifiedPolicyByok));
        executionMode = cloudAuthorized ? "hybrid-ai" : "local-only";
        preferredModelId = sanitizeLocalPreferredModel(preferredModelId, activePolicy, slotId);
      } else {
        const mode = slot.target === "private" ? "private-ai" : "cloud-only";
        const compatible = !request.executionMode || request.executionMode === "hybrid-ai" || request.executionMode === mode;
        const policyAuthorized = request.cloudAuthorized !== false && verifiedPolicyByok;
        cloudAuthorized = compatible && (explicitRequestAuth || (policyGrantApplies && policyAuthorized));
        if (cloudAuthorized && endpoint) {
          executionMode = mode;
          cloudModel ??=
            (verifiedPolicyByok && activePolicy.byok.model) || slot.modelId;
        } else {
          if (!this.localGatewayUrl || !slot.fallbackToLocal || activePolicy.fallbackRules.onCloudUnavailable !== "fallback-local") {
            return {
              ok: false,
              capability: request.capability,
              latencyMs: Date.now() - startedAt,
              errorCode: cloudAuthorized ? "CLOUD_ENDPOINT_UNCONFIGURED" : "CLOUD_AUTHORIZATION_REQUIRED",
            };
          }
          executionMode = "local-only";
          cloudAuthorized = false;
          costTier = "free";
          preferredModelId = sanitizeLocalPreferredModel(preferredModelId, activePolicy, slotId);
        }
      }
    } else if (hasLocalAttachment || sensitive) {
      executionMode = "local-only";
      cloudAuthorized = false;
      privacyLocked = true;
      preferredModelId = sanitizeLocalPreferredModel(preferredModelId, undefined, slotId);
    } else if (executionMode === "local-only") {
      preferredModelId = sanitizeLocalPreferredModel(preferredModelId, undefined, slotId);
    }

    const remoteEndpoint =
      executionMode === "local-only"
        ? undefined
        : executionMode === "private-ai"
          ? trimUrl(request.cloudEndpoint) ?? this.privateAiEndpoint ?? remoteEndpointFromPolicy
          : trimUrl(request.cloudEndpoint) ?? remoteEndpointFromPolicy ?? this.cloudEndpoint;

    const policy = evaluateExecutionPolicy(executionMode, cloudAuthorized, Boolean(remoteEndpoint));
    const policyMeta =
      policyPreset || costTier || budgetDowngraded || privacyLocked
        ? {
            ...(policyPreset ? { policyPreset } : {}),
            slotId,
            ...(costTier ? { costTier } : {}),
            ...(budgetDowngraded ? { budgetDowngraded } : {}),
            ...(privacyLocked ? { privacyLocked } : {}),
          }
        : {};

    if (this.clientKind === "desktop" && this.localGatewayUrl) {
      if (!policy.allowed) {
        const target: ExecutionTarget = executionMode === "private-ai" ? "private" : "cloud";
        return failResponse(request.capability, startedAt, policy.reason, `Execution blocked by policy: ${policy.reason}`,
          makeProvenance(executionMode, target, cloudAuthorized, "none", "none", target === "private" ? "private-ai" : "cloud-openai-compat"));
      }
      const gatewayPayload: Record<string, unknown> = {
        capability: request.capability, executionMode,
        cloudAuthorized: executionMode === "local-only" ? false : cloudAuthorized,
        preferredModelId, cloudModel, slotId, hasLocalAttachment, sensitive, traceId: request.traceId, input,
        ...(policy.allowCloudEgress && remoteEndpoint ? { cloudEndpoint: remoteEndpoint } : {}),
      };
      try {
        const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/execute`, {
          method: "POST", redirect: "error", headers: { "Content-Type": "application/json" }, body: JSON.stringify(gatewayPayload),
        });
        const parsed = await this.readGatewayResponse(resp, request.capability, startedAt);
        return Object.keys(policyMeta).length > 0 && parsed.provenance
          ? { ...parsed, provenance: { ...policyMeta, ...parsed.provenance } } : parsed;
      } catch (err) {
        return failResponse(request.capability, startedAt, "LOCAL_RUNTIME_UNAVAILABLE",
          `Local gateway unreachable: ${err instanceof Error ? err.message : String(err)}`,
          makeProvenance(executionMode, "local", cloudAuthorized, "none", "none", "local-gateway", policyMeta));
      }
    }

    const localOnlyReq: UnifiedCapabilityInvokeRequest = {
      ...request, executionMode: "local-only", cloudAuthorized: false, cloudEndpoint: undefined,
      preferredModelId, slotId, hasLocalAttachment, sensitive, input,
    };

    if (executionMode === "local-only") {
      if (this.localGatewayUrl) {
        const localAttempt = await this.tryLocalGateway(localOnlyReq, startedAt);
        if (localAttempt) {
          return Object.keys(policyMeta).length > 0 && localAttempt.provenance
            ? { ...localAttempt, provenance: { ...policyMeta, ...localAttempt.provenance } }
            : localAttempt;
        }
      }
      const code = privacyLocked ? "PRIVACY_LOCK_CLOUD_BLOCKED" : cloudAuthorized ? "LOCAL_ONLY_CLOUD_BLOCKED" : "LOCAL_RUNTIME_UNAVAILABLE";
      const msg = privacyLocked
        ? "Local attachment privacy lock blocked cloud fallback and local runtime is unavailable"
        : "Local runtime is unavailable and local-only mode strictly forbids cloud egress";
      return failResponse(request.capability, startedAt, code, msg,
        makeProvenance("local-only", "local", cloudAuthorized, "none", "none", "local-gateway", policyMeta));
    }

    if (executionMode === "hybrid-ai") {
      if (this.localGatewayUrl) {
        const localAttempt = await this.tryLocalGateway(localOnlyReq, startedAt);
        if (localAttempt && !localAttempt.ok && localAttempt.errorCode !== "LOCAL_RUNTIME_UNAVAILABLE") return localAttempt;
        if (localAttempt?.ok) {
          return {
            ...localAttempt,
            provenance: localAttempt.provenance
              ? { ...policyMeta, ...localAttempt.provenance, executionMode: "hybrid-ai", cloudAuthorized }
              : undefined,
          };
        }
      }
      if (this.policy !== activePolicy) {
        return { ok: false, capability: request.capability, errorCode: "POLICY_CHANGED", latencyMs: Date.now() - startedAt };
      }
      if (!policy.allowCloudEgress || !remoteEndpoint) {
        return failResponse(request.capability, startedAt, policy.reason,
          `Local runtime unavailable and hybrid fallback denied: ${policy.reason}`,
          makeProvenance("hybrid-ai", "local", cloudAuthorized, "none", "none", "local-gateway", policyMeta));
      }
      const remoteRes = await this.invokeRemoteOpenAiCompat({
        endpoint: remoteEndpoint,
        request: { ...request, executionMode, cloudAuthorized, preferredModelId, cloudModel, input },
        slotId, policyPreset, actualTarget: "cloud", backend: "cloud-openai-compat", fallbackTriggered: true, startedAt,
      });
      return Object.keys(policyMeta).length > 0 && remoteRes.provenance
        ? { ...remoteRes, provenance: { ...policyMeta, ...remoteRes.provenance } }
        : remoteRes;
    }

    const target: ExecutionTarget = executionMode === "private-ai" ? "private" : "cloud";
    const backend = target === "private" ? "private-ai" : "cloud-openai-compat";
    if (!policy.allowed || !remoteEndpoint) {
      return failResponse(request.capability, startedAt, policy.reason, `Execution blocked by policy: ${policy.reason}`,
        makeProvenance(executionMode, target, cloudAuthorized, "none", "none", backend, policyMeta));
    }
    const directRes = await this.invokeRemoteOpenAiCompat({
      endpoint: remoteEndpoint,
      request: { ...request, executionMode, cloudAuthorized, preferredModelId, cloudModel, input },
      slotId, policyPreset, actualTarget: target, backend, fallbackTriggered: false, startedAt,
    });
    return Object.keys(policyMeta).length > 0 && directRes.provenance
      ? { ...directRes, provenance: { ...policyMeta, ...directRes.provenance } }
      : directRes;
  }

  private async executeStrictContractPath(params: {
    readonly request: UnifiedCapabilityInvokeRequest; readonly slotId: ModelCapabilitySlotId;
    readonly activePolicy: ModelRoutingPolicy | undefined; readonly input: Record<string, unknown>;
    readonly nestedAttachment: boolean; readonly nestedSensitive: boolean;
    readonly hasLocalAttachment: boolean; readonly sensitive: boolean; readonly startedAt: number;
  }): Promise<UnifiedCapabilityInvokeResponse> {
    const { request, slotId, activePolicy, input, nestedAttachment, nestedSensitive, hasLocalAttachment, sensitive, startedAt } = params;
    const effectivePolicy = activePolicy ?? createDefaultPolicyForPreset("local-only");
    const policyPreset = effectivePolicy.preset;
    const selection = request.cloudSelection;
    const policyEndpoint =
      effectivePolicy.byok.enabled && effectivePolicy.byok.apiKeyConfigured
        ? trimUrl(effectivePolicy.byok.endpoint ?? undefined)
        : undefined;
    const detectedAttachment =
      request.hasLocalAttachment === true || nestedAttachment ? true : (selection?.hasLocalAttachment ?? request.hasLocalAttachment);
    const detectedSensitive =
      request.sensitive === true || nestedSensitive ? true : (selection?.isSensitiveDoc ?? request.sensitive);
    const explicitRequestAuth =
      request.cloudAuthorized === true ||
      (request.cloudAuthorized !== false && Boolean(request.cloudApiKey?.trim()));

    if (selection) {
      const decision = evaluateExplicitCloudSelection(effectivePolicy, {
        slotId,
        cloudAuthorized: explicitRequestAuth,
        selection: {
          ...selection,
          requestedCloudModelId: selection.requestedCloudModelId ?? request.cloudModel,
          requestedCloudEndpoint: selection.requestedCloudEndpoint ?? request.cloudEndpoint,
          hasLocalAttachment: detectedAttachment,
          isSensitiveDoc: detectedSensitive,
        },
      });
      if (!decision.allowed) {
        return failResponse(
          request.capability, startedAt, decision.reasonCode, `Cloud selection blocked by policy: ${decision.reasonCode}`,
          makeProvenance(request.executionMode ?? "local-only", "local", false, decision.effectiveModelId, "none", "policy-guardrail", {
            policyPreset, slotId, costTier: "free", privacyLocked: decision.reasonCode.startsWith("PRIVACY_LOCK"),
          }),
          decision.modeBadge, decision.auditFlags,
        );
      }

      const remoteTarget: ExecutionTarget = decision.target === "private" ? "private" : "cloud";
      const remoteMode: ExecutionMode = remoteTarget === "private" ? "private-ai" : "cloud-only";
      const backend = remoteTarget === "private" ? "private-ai" : "cloud-openai-compat";
      const reqOverride = trimUrl(selection.requestedCloudEndpoint) ?? trimUrl(request.cloudEndpoint);
      const remoteEndpoint = remoteTarget === "private"
        ? reqOverride ?? this.privateAiEndpoint ?? policyEndpoint
        : reqOverride ?? policyEndpoint ?? this.cloudEndpoint;

      if (!remoteEndpoint) {
        return failResponse(
          request.capability, startedAt, "CLOUD_ENDPOINT_UNCONFIGURED",
          "Explicit cloud selection approved but no remote endpoint is configured",
          makeProvenance(remoteMode, remoteTarget, true, decision.effectiveModelId, remoteTarget, backend, { policyPreset, slotId }),
          "blocked-fail-closed", decision.auditFlags,
        );
      }
      const slotTier = effectivePolicy.slots[slotId].costTier;
      const effectiveTier: ModelCostTier =
        slotTier === "free" ? (policyPreset === "hybrid-flagship" ? "flagship" : "standard") : slotTier;
      const remoteRes = await this.invokeRemoteOpenAiCompat({
        endpoint: remoteEndpoint,
        request: { ...request, executionMode: remoteMode, cloudAuthorized: true, cloudModel: decision.effectiveModelId, input },
        slotId, policyPreset, actualTarget: remoteTarget, backend, fallbackTriggered: false, startedAt,
      });
      return {
        ...remoteRes,
        provenance: remoteRes.provenance ? { ...remoteRes.provenance, policyPreset, slotId, costTier: effectiveTier } : undefined,
        modeBadge: decision.modeBadge, auditFlags: decision.auditFlags,
      };
    }

    const privacyTriggered = activePolicy
      ? (hasLocalAttachment && activePolicy.privacyLock.lockLocalAttachments) ||
        (sensitive && activePolicy.privacyLock.blockCloudForSensitiveDocs)
      : hasLocalAttachment || sensitive;

    if (!activePolicy && !privacyTriggered && (request.executionMode === "private-ai" || request.executionMode === "cloud-only")) {
      const target: ExecutionTarget = request.executionMode === "private-ai" ? "private" : "cloud";
      const backend = target === "private" ? "private-ai" : "cloud-openai-compat";
      const remoteEndpoint = target === "private"
        ? trimUrl(request.cloudEndpoint) ?? this.privateAiEndpoint
        : trimUrl(request.cloudEndpoint) ?? this.cloudEndpoint;
      const evalDecision = evaluateExecutionPolicy(request.executionMode, explicitRequestAuth, Boolean(remoteEndpoint));
      if (!evalDecision.allowed || !remoteEndpoint) {
        return failResponse(
          request.capability, startedAt, evalDecision.reason, `Execution blocked by policy: ${evalDecision.reason}`,
          makeProvenance(request.executionMode, target, explicitRequestAuth, "none", "none", backend),
        );
      }
      return this.invokeRemoteOpenAiCompat({
        endpoint: remoteEndpoint,
        request: { ...request, executionMode: request.executionMode, cloudAuthorized: explicitRequestAuth, input },
        slotId, policyPreset: undefined, actualTarget: target, backend, fallbackTriggered: false, startedAt,
      });
    }

    const slot = activePolicy?.slots[slotId];
    const effectiveUsed =
      activePolicy && activePolicy.budget.resetMonth === currentUtcMonth() ? activePolicy.budget.usedTokens : 0;
    const budgetExhausted =
      activePolicy !== undefined && activePolicy.budget.limitTokens !== null && effectiveUsed >= activePolicy.budget.limitTokens;
    const isRemoteSlot = slot !== undefined && (slot.target === "cloud" || slot.target === "private");
    if (
      activePolicy && !privacyTriggered && activePolicy.preset !== "local-only" &&
      request.executionMode !== "local-only" && isRemoteSlot && budgetExhausted && !activePolicy.budget.autoDowngradeToLocal
    ) {
      const blockedMode: ExecutionMode = slot.target === "private" ? "private-ai" : "cloud-only";
      return failResponse(
        request.capability, startedAt, "MONTHLY_BUDGET_EXCEEDED",
        "Monthly token budget exceeded and auto-downgrade is disabled",
        makeProvenance(blockedMode, slot.target, false, slot.modelId, slot.target, "policy-guardrail", {
          policyPreset, slotId, costTier: slot.costTier, budgetDowngraded: false, privacyLocked: false,
        }),
        "blocked-fail-closed", { ...NO_AUDIT_OVERRIDES },
      );
    }

    const budgetDowngraded = Boolean(
      activePolicy && !privacyTriggered && activePolicy.preset !== "local-only" &&
      request.executionMode !== "local-only" && isRemoteSlot && budgetExhausted && activePolicy.budget.autoDowngradeToLocal,
    );
    const localModel =
      (budgetDowngraded ? LOCAL_SLOT_FALLBACK_MODELS[slotId] : undefined) ??
      sanitizeLocalPreferredModel(request.preferredModelId, effectivePolicy, slotId) ??
      DEFAULT_LOCAL_LLM_MODEL;
    const localMeta: Partial<ExecutionProvenance> = {
      ...(activePolicy ? { policyPreset } : {}),
      slotId,
      costTier: "free",
      ...(budgetDowngraded ? { budgetDowngraded: true } : {}),
      ...(privacyTriggered ? { privacyLocked: true } : {}),
    };
    const localProv = makeProvenance("local-only", "local", false, localModel, "none", "local-gateway", localMeta);

    if (!activePolicy && request.executionMode === "local-only" && !this.localGatewayUrl) {
      const code = privacyTriggered
        ? "PRIVACY_LOCK_CLOUD_BLOCKED"
        : explicitRequestAuth ? "LOCAL_ONLY_CLOUD_BLOCKED" : "LOCAL_RUNTIME_UNAVAILABLE";
      return failResponse(
        request.capability, startedAt, code,
        "Local runtime is unavailable and local-only mode strictly forbids cloud egress",
        localProv, "blocked-fail-closed", { ...NO_AUDIT_OVERRIDES },
      );
    }

    if (this.clientKind === "browser" && !this.localGatewayUrl && !privacyTriggered) {
      const code = request.executionMode === "local-only"
        ? "BROWSER_LOCAL_EXECUTION_UNSUPPORTED"
        : policyPreset === "local-only" ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN" : "SILENT_FALLBACK_FORBIDDEN";
      return failResponse(
        request.capability, startedAt, code,
        "Browser local execution is unavailable and silent cloud fallback is strictly forbidden",
        localProv, request.executionMode === "local-only" ? "blocked-fail-closed" : "local-default", { ...NO_AUDIT_OVERRIDES },
      );
    }

    if (this.localGatewayUrl) {
      const localAttempt = await this.tryLocalGateway(
        {
          capability: request.capability, executionMode: "local-only", cloudAuthorized: false,
          preferredModelId: localModel, slotId, hasLocalAttachment, sensitive, traceId: request.traceId, input,
        },
        startedAt,
      );
      if (localAttempt && (localAttempt.ok || localAttempt.errorCode !== "LOCAL_RUNTIME_UNAVAILABLE")) {
        return {
          ...localAttempt,
          provenance: localAttempt.provenance ? { ...localMeta, ...localAttempt.provenance } : undefined,
          modeBadge: "local-default", auditFlags: { ...NO_AUDIT_OVERRIDES },
        };
      }
    }

    if (privacyTriggered) {
      return failResponse(
        request.capability, startedAt, "PRIVACY_LOCK_CLOUD_BLOCKED",
        "Local attachment privacy lock blocked cloud fallback and local runtime is unavailable",
        localProv, "blocked-fail-closed", { ...NO_AUDIT_OVERRIDES },
      );
    }

    const silentCode = policyPreset === "local-only" ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN" : "SILENT_FALLBACK_FORBIDDEN";
    return failResponse(
      request.capability, startedAt, silentCode,
      `Local runtime unavailable and silent cloud fallback is forbidden (${silentCode})`,
      localProv, "local-default", { ...NO_AUDIT_OVERRIDES },
    );
  }

  private async readGatewayResponse(resp: Response, capability: string, startedAt: number): Promise<UnifiedCapabilityInvokeResponse> {
    if (!resp.ok) {
      return {
        ok: false, capability, latencyMs: Date.now() - startedAt,
        errorCode: "LOCAL_BACKEND_ERROR", errorMessage: `Local gateway returned HTTP ${resp.status}`,
      };
    }
    const result = (await resp.json()) as UnifiedCapabilityInvokeResponse;
    if (
      typeof result?.ok !== "boolean" ||
      (!result.ok && result.capability !== capability) ||
      typeof result.capability !== "string" ||
      !result.capability ||
      (result.provenance && "simulated" in result.provenance && result.provenance.simulated === true) ||
      !Number.isFinite(result.latencyMs) ||
      result.latencyMs < 0
    ) {
      return { ok: false, capability, latencyMs: Date.now() - startedAt, errorCode: "LOCAL_GATEWAY_ERROR" };
    }
    return result;
  }

  private async tryLocalGateway(request: UnifiedCapabilityInvokeRequest, startedAt: number): Promise<UnifiedCapabilityInvokeResponse | null> {
    if (!this.localGatewayUrl) return null;
    try {
      const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/execute`, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      return await this.readGatewayResponse(resp, request.capability, startedAt);
    } catch (error) {
      if (error instanceof Error && error.message === "ECONNREFUSED") return null;
      return { ok: false, capability: request.capability, latencyMs: Date.now() - startedAt, errorCode: "LOCAL_GATEWAY_ERROR" };
    }
  }

  private async invokeRemoteOpenAiCompat(params: {
    readonly endpoint: string;
    readonly request: UnifiedCapabilityInvokeRequest & {
      readonly executionMode: ExecutionMode; readonly cloudAuthorized: boolean; readonly input: Record<string, unknown>;
    };
    readonly slotId: ModelCapabilitySlotId; readonly policyPreset?: ModelPolicyPreset;
    readonly actualTarget: ExecutionTarget; readonly backend: string;
    readonly fallbackTriggered: boolean; readonly startedAt: number;
  }): Promise<UnifiedCapabilityInvokeResponse> {
    const { endpoint, request, slotId, policyPreset, actualTarget, backend, fallbackTriggered, startedAt } = params;
    const explicitCloudModel = request.cloudModel?.trim();
    if (actualTarget === "cloud" && explicitCloudModel && isLocalOnlyModelId(explicitCloudModel, this.policy)) {
      return failResponse(
        request.capability, startedAt, "LOCAL_MODEL_ID_REJECTED_FOR_CLOUD",
        `Local model identifier "${explicitCloudModel}" cannot be sent to a cloud endpoint`,
        makeProvenance(request.executionMode, actualTarget, request.cloudAuthorized, explicitCloudModel, "none", backend),
      );
    }

    const nonLocalPreferred =
      request.preferredModelId?.trim() && !(actualTarget === "cloud" && isLocalOnlyModelId(request.preferredModelId, this.policy))
        ? request.preferredModelId.trim() : undefined;
    const model = explicitCloudModel || nonLocalPreferred || presetDefaultCloudModel(policyPreset, slotId) || DEFAULT_CLOUD_MODEL;

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const effectiveApiKey = request.cloudApiKey?.trim() || this.cloudApiKey;
    if (effectiveApiKey) headers.Authorization = `Bearer ${effectiveApiKey}`;
    if (request.traceId) headers["x-trace-id"] = request.traceId;

    const isEmbedding = request.capability === "embedding.encode" || request.capability === "embedding";
    const url = isEmbedding ? `${endpoint}/v1/embeddings` : `${endpoint}/v1/chat/completions`;
    const body = isEmbedding
      ? { model, input: typeof request.input.text === "string" ? request.input.text : typeof request.input.input === "string" ? request.input.input : "" }
      : {
          model,
          messages: Array.isArray(request.input.messages)
            ? request.input.messages
            : [{ role: "user", content: typeof request.input.prompt === "string" ? request.input.prompt : "" }],
          stream: false,
        };

    try {
      const resp = await this.fetchImpl(url, { method: "POST", redirect: "error", headers, body: JSON.stringify(body) });
      if (!resp.ok) {
        return failResponse(request.capability, startedAt, "CLOUD_BACKEND_ERROR", `Remote endpoint returned HTTP ${resp.status}`,
          makeProvenance(request.executionMode, actualTarget, request.cloudAuthorized, model, actualTarget, backend, undefined, fallbackTriggered));
      }
      const parsed = (await resp.json()) as Record<string, unknown>;
      if (isEmbedding) {
        const first = (Array.isArray(parsed.data) ? parsed.data[0] : undefined) as Record<string, unknown> | undefined;
        return {
          ok: true, capability: request.capability, output: { embedding: first?.embedding ?? parsed.embedding ?? [] },
          provenance: makeProvenance(request.executionMode, actualTarget, request.cloudAuthorized, model, actualTarget, backend, undefined, fallbackTriggered),
          latencyMs: Date.now() - startedAt,
        };
      }

      const firstChoice = (Array.isArray(parsed.choices) ? parsed.choices[0] : undefined) as Record<string, unknown> | undefined;
      const message = firstChoice?.message as Record<string, unknown> | undefined;
      const text =
        (typeof message?.content === "string" && message.content) ||
        (typeof parsed.text === "string" && parsed.text) ||
        (typeof parsed.response === "string" && parsed.response) || "";
      const resolvedModel = typeof parsed.model === "string" && parsed.model.length > 0 ? parsed.model : model;

      return {
        ok: true, capability: request.capability, output: { text },
        provenance: makeProvenance(request.executionMode, actualTarget, request.cloudAuthorized, resolvedModel, actualTarget, backend, undefined, fallbackTriggered),
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      return failResponse(request.capability, startedAt, "CLOUD_RUNTIME_UNAVAILABLE",
        `Remote endpoint unreachable: ${err instanceof Error ? err.message : String(err)}`,
        makeProvenance(request.executionMode, actualTarget, request.cloudAuthorized, model, actualTarget, backend, undefined, fallbackTriggered));
    }
  }
}
