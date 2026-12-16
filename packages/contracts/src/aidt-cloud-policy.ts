/**
 * AIDT Cloud Model Selection & Silent-Fallback Authorization Policy Contract.
 *
 * Pure, deterministic, fail-closed policy evaluator layered on top of
 * `runtime-execution.ts` (`ModelRoutingPolicy`, Presets A/B/C/D, 6 capability slots).
 *
 * Hardened invariants (remediated B-01..B-05):
 * 1. B-01 — Silent/automatic cloud fallback (`selectionMode === "silent-fallback"`)
 *    is UNCONDITIONALLY FORBIDDEN across ALL FOUR presets (A / B / C / D),
 *    regardless of `slot.fallbackToCloud`, `onLocalUnavailable`, `cloudAuthorized`,
 *    or `explicitUserCloudConsent`.
 * 2. B-02 — Universal unauthorized fail-closed: `!policy.fallbackRules.requireCloudAuthorization`
 *    NEVER bypasses authorization. Cloud egress requires `cloudAuthorized === true`
 *    OR a verified BYOK API key (`policy.byok.enabled && policy.byok.apiKeyConfigured`
 *    or explicit `verifiedByokKeyPresent === true`). `policy.byok.endpoint` alone
 *    NEVER grants authorization.
 * 3. B-03 — Explicit user consent (`explicitUserCloudConsent === true`), explicit
 *    non-local `requestedCloudModelId` (optional allowlist checked), and structured
 *    `authorizationBinding` (`userId`, `modelId`, `provider`, optional `endpoint`)
 *    are REQUIRED across ALL FOUR presets (A / B / C / D) and ALL 6 slots.
 * 4. B-04 — Fail-closed on unknown privacy state: when `lockLocalAttachments` is
 *    true and `hasLocalAttachment === undefined`, or `blockCloudForSensitiveDocs`
 *    is true and `isSensitiveDoc === undefined`, fail closed instead of assuming false.
 * 5. B-05 — Fail-closed on unknown or insufficient monthly budget: when a monthly
 *    USD cap is configured and `monthlyBudgetRemainingUsd === undefined`, fail closed
 *    (`BUDGET_STATE_UNKNOWN`); also fail closed if remaining budget is `<= 0` or
 *    `monthlyBudgetRemainingUsd - estimatedRequestCostUsd < 0`.
 */
import { z } from "zod";
import {
  ExecutionTargetSchema,
  MODEL_CAPABILITY_SLOT_META,
  ModelCapabilitySlotIdSchema,
  ModelPolicyPresetSchema,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
} from "./runtime-execution";

export const AidtCloudSelectionModeSchema = z.enum([
  "explicit-user",
  "silent-fallback",
]);
export type AidtCloudSelectionMode = z.infer<
  typeof AidtCloudSelectionModeSchema
>;

export interface AidtPresetPolicyLabel {
  readonly preset: ModelPolicyPreset;
  readonly code: "A" | "B" | "C" | "D";
  readonly title: string;
  readonly subtitle: string;
  readonly defaultExecution: "local" | "hybrid" | "custom";
  readonly allowSilentCloudFallback: false;
  readonly allowExplicitCloudSelection: true;
}

export const AIDT_PRESET_POLICY_LABELS: Readonly<
  Record<ModelPolicyPreset, AidtPresetPolicyLabel>
> = {
  "local-only": {
    preset: "local-only",
    code: "A",
    title: "A · 默认本地（禁自动云回退，支持显式云模型）",
    subtitle:
      "默认 100% 本地运行、禁止静默/自动回退至云端；仅当用户显式选择云模型、勾选确认并通过云端授权/已验证 BYOK 时按需外发（未授权 fail closed）",
    defaultExecution: "local",
    allowSilentCloudFallback: false,
    allowExplicitCloudSelection: true,
  },
  "hybrid-cn": {
    preset: "hybrid-cn",
    code: "B",
    title: "B · 国内均衡优选（禁自动云回退，支持显式云模型）",
    subtitle:
      "禁止静默/自动云回退；支持用户显式选择并确认国内标准云模型（须绑定授权与模型，未授权 fail closed）",
    defaultExecution: "hybrid",
    allowSilentCloudFallback: false,
    allowExplicitCloudSelection: true,
  },
  "hybrid-flagship": {
    preset: "hybrid-flagship",
    code: "C",
    title: "C · 全球旗舰智能（禁自动云回退，支持显式云模型）",
    subtitle:
      "禁止静默/自动云回退；支持用户显式选择并确认全球旗舰云模型或已验证 BYOK（须绑定授权与模型，未授权 fail closed）",
    defaultExecution: "hybrid",
    allowSilentCloudFallback: false,
    allowExplicitCloudSelection: true,
  },
  custom: {
    preset: "custom",
    code: "D",
    title: "D · 专家自定义（禁自动云回退，支持显式云模型）",
    subtitle:
      "按 6 个能力槽位独立配置路由与隐私锁，禁止静默/自动云回退；支持用户显式选择并确认云模型（未授权 fail closed）",
    defaultExecution: "custom",
    allowSilentCloudFallback: false,
    allowExplicitCloudSelection: true,
  },
};

export const AidtCloudVisibilityBadgeSchema = z.enum([
  "local-default",
  "explicit-cloud-authorized",
  "explicit-cloud-overriding-preset-a",
  "explicit-private-authorized",
  "blocked-fail-closed",
]);
export type AidtCloudVisibilityBadge = z.infer<
  typeof AidtCloudVisibilityBadgeSchema
>;

export const AidtCloudAuditFlagsSchema = z
  .object({
    overridesPresetALocalOnly: z.boolean(),
    overridesLocalSlot: z.boolean(),
    overridesPrivacyLock: z.boolean(),
    silentFallbackUsed: z.boolean(),
  })
  .strict();
export type AidtCloudAuditFlags = z.infer<typeof AidtCloudAuditFlagsSchema>;

export const AidtCloudAuthorizationBindingSchema = z
  .object({
    userId: z.string().trim().min(1),
    modelId: z.string().trim().min(1),
    provider: z.string().trim().min(1),
    endpoint: z.string().trim().min(1).optional(),
  })
  .strict();
export type AidtCloudAuthorizationBinding = z.infer<
  typeof AidtCloudAuthorizationBindingSchema
>;

export const AidtCloudPolicyRequestSchema = z
  .object({
    slotId: ModelCapabilitySlotIdSchema,
    selectionMode: AidtCloudSelectionModeSchema,
    requestedCloudModelId: z.string().optional(),
    requestedCloudProvider: z.string().optional(),
    requestedCloudEndpoint: z.string().optional(),
    allowedCloudModels: z.array(z.string().trim().min(1)).optional(),
    actorUserId: z.string().optional(),
    authorizationBinding: AidtCloudAuthorizationBindingSchema.optional(),
    cloudAuthorized: z.boolean(),
    verifiedByokKeyPresent: z.boolean().optional(),
    explicitUserCloudConsent: z.boolean().optional(),
    explicitPrivacyOverride: z.boolean().optional(),
    hasLocalAttachment: z.boolean().optional(),
    isSensitiveDoc: z.boolean().optional(),
    monthlyBudgetLimitUsd: z.number().finite().nonnegative().nullable().optional(),
    monthlyBudgetRemainingUsd: z.number().finite().optional(),
    estimatedRequestCostUsd: z.number().finite().nonnegative().optional(),
  })
  .strict();
export type AidtCloudPolicyRequest = z.infer<
  typeof AidtCloudPolicyRequestSchema
>;

export const AidtCloudPolicyDecisionReasonSchema = z.enum([
  "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN",
  "SILENT_FALLBACK_FORBIDDEN",
  "PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN",
  "PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN",
  "PRIVACY_LOCK_BLOCKED",
  "PRESET_A_EXPLICIT_CONSENT_REQUIRED",
  "LOCAL_SLOT_EXPLICIT_CONSENT_REQUIRED",
  "EXPLICIT_CONSENT_REQUIRED",
  "CLOUD_AUTH_REQUIRED",
  "EXPLICIT_CLOUD_MODEL_REQUIRED",
  "LOCAL_MODEL_ID_REJECTED_FOR_CLOUD",
  "CLOUD_MODEL_NOT_IN_ALLOWLIST",
  "AUTHORIZATION_BINDING_REQUIRED",
  "AUTHORIZATION_BINDING_MISMATCH",
  "BUDGET_STATE_UNKNOWN",
  "MONTHLY_BUDGET_EXHAUSTED",
  "LOCAL_ONLY_EXPLICIT_CLOUD_OVERRIDE_ALLOWED",
  "LOCAL_SLOT_EXPLICIT_CLOUD_OVERRIDE_ALLOWED",
  "EXPLICIT_CLOUD_ALLOWED",
  "EXPLICIT_PRIVATE_ALLOWED",
]);
export type AidtCloudPolicyDecisionReason = z.infer<
  typeof AidtCloudPolicyDecisionReasonSchema
>;

export const AidtCloudPolicyDecisionSchema = z
  .object({
    allowed: z.boolean(),
    target: ExecutionTargetSchema,
    reason: AidtCloudPolicyDecisionReasonSchema,
    conflictWithPresetA: z.boolean(),
    requiresPresetSwitch: z.boolean(),
    recommendedPresets: z.array(ModelPolicyPresetSchema),
    requiresPrivacyOverride: z.boolean(),
    requiresExplicitConsent: z.boolean(),
    visibilityBadge: AidtCloudVisibilityBadgeSchema,
    visibilityLabel: z.string().min(1),
    auditFlags: AidtCloudAuditFlagsSchema,
    effectiveModelId: z.string().min(1).optional(),
  })
  .strict();
export type AidtCloudPolicyDecision = z.infer<
  typeof AidtCloudPolicyDecisionSchema
>;

const NO_AUDIT_OVERRIDES: AidtCloudAuditFlags = {
  overridesPresetALocalOnly: false,
  overridesLocalSlot: false,
  overridesPrivacyLock: false,
  silentFallbackUsed: false,
};

const LOCAL_MODEL_PREFIXES = [
  "ollama:",
  "local:",
  "mlx:",
  "llama.cpp:",
  "gguf:",
] as const;

export const KNOWN_LOCAL_MODEL_IDS: ReadonlySet<string> = new Set<string>([
  ...Object.values(MODEL_CAPABILITY_SLOT_META).map((meta) =>
    meta.defaultLocalModel.toLowerCase(),
  ),
  // v0.3.22 canonical 8 local models (cannot masquerade as cloud models)
  "qwen3.5:4b",
  "qwen3-embedding:0.6b",
  "qwen3-asr-0.6b-int8",
  "pp-ocrv5-mobile",
  "u2netp",
  "flux2-klein-4b",
  "qwen3-tts-0.6b-customvoice",
  "depth-anything-v2-small",
  // Additional local runtime / slot engine IDs
  "qwen3.5:2b",
  "qwen3.5:4b-mlx",
  "qwen3.5:9b",
  "hf.co/unsloth/qwen3.5-9b-gguf:q4_k_m",
  "qwen3-tts-q5-k",
  "sensevoice-small-int8",
  "forma-3d-engine",
]);

function isLocalOnlyModelId(
  modelId: string,
  policy: ModelRoutingPolicy,
): boolean {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized) return false;

  if (LOCAL_MODEL_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return true;
  }
  if (KNOWN_LOCAL_MODEL_IDS.has(normalized)) {
    return true;
  }

  for (const slot of Object.values(policy.slots)) {
    if (
      slot.target === "local" &&
      slot.modelId.trim().toLowerCase() === normalized
    ) {
      return true;
    }
    if (slot.ttsModel && slot.ttsModel.trim().toLowerCase() === normalized) {
      return true;
    }
  }
  return false;
}

function failClosed(params: {
  readonly reason: AidtCloudPolicyDecisionReason;
  readonly localModelId: string;
  readonly visibilityBadge?: AidtCloudVisibilityBadge;
  readonly visibilityLabel: string;
  readonly conflictWithPresetA?: boolean;
  readonly requiresPrivacyOverride?: boolean;
  readonly requiresExplicitConsent?: boolean;
}): AidtCloudPolicyDecision {
  return {
    allowed: false,
    target: "local",
    reason: params.reason,
    conflictWithPresetA: params.conflictWithPresetA ?? false,
    requiresPresetSwitch: false,
    recommendedPresets: [],
    requiresPrivacyOverride: params.requiresPrivacyOverride ?? false,
    requiresExplicitConsent: params.requiresExplicitConsent ?? false,
    visibilityBadge: params.visibilityBadge ?? "blocked-fail-closed",
    visibilityLabel: params.visibilityLabel,
    auditFlags: { ...NO_AUDIT_OVERRIDES },
    effectiveModelId: params.localModelId,
  };
}

export function evaluateAidtCloudSelection(
  policy: ModelRoutingPolicy,
  request: AidtCloudPolicyRequest,
): AidtCloudPolicyDecision {
  const slot = policy.slots[request.slotId];
  const localMeta = MODEL_CAPABILITY_SLOT_META[request.slotId];
  const localModelId =
    slot.target === "local" ? slot.modelId : localMeta.defaultLocalModel;

  const isPresetA = policy.preset === "local-only";
  const isLocalSlotOverride = !isPresetA && slot.target === "local";

  // 1. B-01: Silent/automatic cloud fallback is UNCONDITIONALLY FORBIDDEN across ALL 4 presets (A/B/C/D).
  if (request.selectionMode === "silent-fallback") {
    return failClosed({
      reason: isPresetA
        ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
        : "SILENT_FALLBACK_FORBIDDEN",
      localModelId,
      visibilityBadge: "local-default",
      visibilityLabel: "本地默认（零外发）",
    });
  }

  // 2. B-04: Fail closed on unknown privacy facts when privacy locks are active.
  if (
    policy.privacyLock.lockLocalAttachments &&
    request.hasLocalAttachment === undefined
  ) {
    return failClosed({
      reason: "PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN",
      localModelId,
      visibilityLabel: "附件状态未知已拦截（Fail-Closed）",
    });
  }

  if (
    policy.privacyLock.blockCloudForSensitiveDocs &&
    request.isSensitiveDoc === undefined
  ) {
    return failClosed({
      reason: "PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN",
      localModelId,
      visibilityLabel: "文档敏感度未知已拦截（Fail-Closed）",
    });
  }

  const privacyTriggered =
    (policy.privacyLock.lockLocalAttachments &&
      request.hasLocalAttachment === true) ||
    (policy.privacyLock.blockCloudForSensitiveDocs &&
      request.isSensitiveDoc === true);

  const privacyOverridden =
    privacyTriggered &&
    request.explicitPrivacyOverride === true &&
    request.explicitUserCloudConsent === true;

  if (privacyTriggered && !privacyOverridden) {
    return failClosed({
      reason: "PRIVACY_LOCK_BLOCKED",
      localModelId,
      requiresPrivacyOverride: true,
      requiresExplicitConsent: request.explicitUserCloudConsent !== true,
      visibilityLabel: "隐私锁已拦截（Fail-Closed）",
    });
  }

  // 3. B-03: Explicit user consent is REQUIRED across ALL 4 presets (A/B/C/D) and ALL slots.
  if (request.explicitUserCloudConsent !== true) {
    const consentReason: AidtCloudPolicyDecisionReason = isPresetA
      ? "PRESET_A_EXPLICIT_CONSENT_REQUIRED"
      : isLocalSlotOverride
        ? "LOCAL_SLOT_EXPLICIT_CONSENT_REQUIRED"
        : "EXPLICIT_CONSENT_REQUIRED";
    return failClosed({
      reason: consentReason,
      localModelId,
      conflictWithPresetA: isPresetA,
      requiresExplicitConsent: true,
      visibilityLabel: "未授权已拦截（Fail-Closed）",
    });
  }

  // 4. B-02: Universal unauthorized fail-closed (NEVER bypass via !requireCloudAuthorization
  // and NEVER infer BYOK credentials from policy.byok.endpoint alone).
  const hasVerifiedPolicyByok =
    policy.byok.enabled === true && policy.byok.apiKeyConfigured === true;
  const hasVerifiedByok =
    request.verifiedByokKeyPresent === true ||
    (request.verifiedByokKeyPresent !== false && hasVerifiedPolicyByok);
  const isAuthorized = request.cloudAuthorized === true || hasVerifiedByok;

  if (!isAuthorized) {
    return failClosed({
      reason: "CLOUD_AUTH_REQUIRED",
      localModelId,
      visibilityLabel: "未授权已拦截（Fail-Closed）",
    });
  }

  // 5. B-03: Require explicit non-empty, non-local cloud model ID (no silent fallback to byok.model).
  const trimmedModelId = request.requestedCloudModelId?.trim() ?? "";
  if (!trimmedModelId) {
    return failClosed({
      reason: "EXPLICIT_CLOUD_MODEL_REQUIRED",
      localModelId,
      visibilityLabel: "未指定云模型已拦截（Fail-Closed）",
    });
  }

  if (isLocalOnlyModelId(trimmedModelId, policy)) {
    return failClosed({
      reason: "LOCAL_MODEL_ID_REJECTED_FOR_CLOUD",
      localModelId,
      visibilityLabel: "本地模型标签不可用于云端（Fail-Closed）",
    });
  }

  if (
    request.allowedCloudModels !== undefined &&
    !request.allowedCloudModels.includes(trimmedModelId)
  ) {
    return failClosed({
      reason: "CLOUD_MODEL_NOT_IN_ALLOWLIST",
      localModelId,
      visibilityLabel: "云模型不在白名单内已拦截（Fail-Closed）",
    });
  }

  // 6. B-03: Require structured authorization binding matching actor, model, provider (and endpoint if set).
  const binding = request.authorizationBinding;
  if (!binding) {
    return failClosed({
      reason: "AUTHORIZATION_BINDING_REQUIRED",
      localModelId,
      visibilityLabel: "缺少授权绑定已拦截（Fail-Closed）",
    });
  }

  const trimmedActorUserId = request.actorUserId?.trim() ?? "";
  const trimmedProvider = request.requestedCloudProvider?.trim() ?? "";
  const trimmedEndpoint = request.requestedCloudEndpoint?.trim();
  const endpointMismatch =
    (binding.endpoint !== undefined || trimmedEndpoint !== undefined) &&
    binding.endpoint !== trimmedEndpoint;

  if (
    !trimmedActorUserId ||
    !trimmedProvider ||
    binding.userId !== trimmedActorUserId ||
    binding.modelId !== trimmedModelId ||
    binding.provider !== trimmedProvider ||
    endpointMismatch
  ) {
    return failClosed({
      reason: "AUTHORIZATION_BINDING_MISMATCH",
      localModelId,
      visibilityLabel: "授权绑定不匹配已拦截（Fail-Closed）",
    });
  }

  // 7. B-05: Fail closed on unknown or exhausted monthly USD / token budget.
  const policyMonthlyLimitUsd =
    (policy.budget as { readonly monthlyLimitUsd?: number | null })
      .monthlyLimitUsd ?? null;
  const configuredMonthlyLimitUsd =
    request.monthlyBudgetLimitUsd !== undefined
      ? request.monthlyBudgetLimitUsd
      : policyMonthlyLimitUsd;

  if (
    configuredMonthlyLimitUsd !== null &&
    request.monthlyBudgetRemainingUsd === undefined
  ) {
    return failClosed({
      reason: "BUDGET_STATE_UNKNOWN",
      localModelId,
      visibilityLabel: "预算状态未知已拦截（Fail-Closed）",
    });
  }

  const estimatedCost = request.estimatedRequestCostUsd ?? 0;
  const usdBudgetExhausted =
    request.monthlyBudgetRemainingUsd !== undefined &&
    (request.monthlyBudgetRemainingUsd <= 0 ||
      request.monthlyBudgetRemainingUsd - estimatedCost < 0);
  const tokenBudgetExhausted =
    policy.budget.limitTokens !== null &&
    policy.budget.usedTokens >= policy.budget.limitTokens;

  if (usdBudgetExhausted || tokenBudgetExhausted) {
    return failClosed({
      reason: "MONTHLY_BUDGET_EXHAUSTED",
      localModelId,
      visibilityLabel: "预算已耗尽已拦截（Fail-Closed）",
    });
  }

  // 8. Authorized explicit cloud / private selection allowed.
  if (isPresetA) {
    return {
      allowed: true,
      target: "cloud",
      reason: "LOCAL_ONLY_EXPLICIT_CLOUD_OVERRIDE_ALLOWED",
      conflictWithPresetA: false,
      requiresPresetSwitch: false,
      recommendedPresets: [],
      requiresPrivacyOverride: false,
      requiresExplicitConsent: false,
      visibilityBadge: "explicit-cloud-overriding-preset-a",
      visibilityLabel: privacyOverridden
        ? "已显式授权云端（覆盖策略 A 本地默认与隐私锁）"
        : "已显式授权云端（覆盖策略 A 本地默认）",
      auditFlags: {
        overridesPresetALocalOnly: true,
        overridesLocalSlot: true,
        overridesPrivacyLock: privacyOverridden,
        silentFallbackUsed: false,
      },
      effectiveModelId: trimmedModelId,
    };
  }

  if (isLocalSlotOverride) {
    return {
      allowed: true,
      target: "cloud",
      reason: "LOCAL_SLOT_EXPLICIT_CLOUD_OVERRIDE_ALLOWED",
      conflictWithPresetA: false,
      requiresPresetSwitch: false,
      recommendedPresets: [],
      requiresPrivacyOverride: false,
      requiresExplicitConsent: false,
      visibilityBadge: "explicit-cloud-authorized",
      visibilityLabel: privacyOverridden
        ? "已显式授权云端（覆盖本地槽位与隐私锁）"
        : "已显式授权云端（覆盖本地槽位）",
      auditFlags: {
        overridesPresetALocalOnly: false,
        overridesLocalSlot: true,
        overridesPrivacyLock: privacyOverridden,
        silentFallbackUsed: false,
      },
      effectiveModelId: trimmedModelId,
    };
  }

  const isPrivate = slot.target === "private";
  return {
    allowed: true,
    target: slot.target,
    reason: isPrivate ? "EXPLICIT_PRIVATE_ALLOWED" : "EXPLICIT_CLOUD_ALLOWED",
    conflictWithPresetA: false,
    requiresPresetSwitch: false,
    recommendedPresets: [],
    requiresPrivacyOverride: false,
    requiresExplicitConsent: false,
    visibilityBadge: isPrivate
      ? "explicit-private-authorized"
      : "explicit-cloud-authorized",
    visibilityLabel: isPrivate
      ? privacyOverridden
        ? "已显式授权私有云（覆盖隐私锁）"
        : "已显式授权私有云"
      : privacyOverridden
        ? "已显式授权云端（覆盖隐私锁）"
        : "已显式授权云端",
    auditFlags: {
      overridesPresetALocalOnly: false,
      overridesLocalSlot: false,
      overridesPrivacyLock: privacyOverridden,
      silentFallbackUsed: false,
    },
    effectiveModelId: trimmedModelId,
  };
}
