/**
 * Chat Capability Router (RT2-101 / B-06)
 *
 * 统一解析 Chat / Agent 在本地 Runtime 2.0（`http://127.0.0.1:17420`）与云端 API 之间的执行路由，
 * 严格遵循 `@repo/contracts/aidt-cloud-policy` 与共享门禁 `resolveExecutorCloudDecision`：
 * - A / B / C / D 全策略默认本地运行，绝不发生静默本地→云端回退；
 * - 本地执行明确标注 `local-zero-credit`（0 云端积分）与 `modeBadge: "local-default"`；
 * - 仅当用户显式选择云端模型并通过授权、绑定、隐私锁与预算门禁时才路由至 `cloud-api`，
 *   否则 fail closed 并返回可操作的中文/英文恢复引导。
 */
import type {
  AidtCloudAuditFlags,
  AidtCloudPolicyDecisionReason,
  AidtCloudVisibilityBadge,
} from "@repo/contracts/aidt-cloud-policy";
import * as localAiRuntime from "@repo/contracts/local-ai-runtime";
import {
  MODEL_CAPABILITY_SLOT_META,
  createDefaultPolicyForPreset,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
} from "@repo/contracts/runtime-execution";
import {
  resolveExecutorCloudDecision,
  type ExecutorCloudDecision,
  type ExecutorCloudSelectionContext,
} from "./runtime-executor";

export const DEFAULT_LOCAL_RUNTIME_BASE_URL = "http://127.0.0.1:17420";

export function resolveDefaultLocalRuntimeBaseUrl(): string {
  if (typeof document !== "undefined" && typeof window !== "undefined") {
    const edition = document.documentElement?.dataset?.edition;
    const host = window.location?.hostname;
    const origin = window.location?.origin;
    if (
      edition === "local" &&
      (host === "127.0.0.1" || host === "localhost") &&
      typeof origin === "string" &&
      origin.startsWith("http")
    ) {
      return origin;
    }
  }
  return DEFAULT_LOCAL_RUNTIME_BASE_URL;
}

export type ChatRouterLocale = "zh" | "zh-CN" | "en";

export type ChatRecoveryAction =
  | "open-model-manager"
  | "authorize-cloud"
  | "sign-in"
  | null;

export interface LocalRuntimeCatalogProbe {
  readonly healthy: boolean;
  readonly availableCapabilities: readonly localAiRuntime.StandardCapabilityIdValue[];
  readonly readyTextModelId: string | null;
}

export type ChatRouteReasonCode =
  | localAiRuntime.ChatExecutionRouteDecision["reasonCode"]
  | AidtCloudPolicyDecisionReason;

export interface ChatRoutePlan {
  readonly target: localAiRuntime.ChatExecutionTargetValue;
  readonly billingMode: localAiRuntime.ChatBillingModeValue;
  readonly reasonCode: ChatRouteReasonCode;
  readonly modelId: string | null;
  readonly badgeLabel: string;
  readonly recoveryAction: ChatRecoveryAction;
  readonly errorMessage: string | null;
  readonly policyPreset?: ModelPolicyPreset;
  readonly costTier?: ModelCostTier;
  readonly costBadge?: string;
  readonly budgetDowngraded?: boolean;
  readonly privacyLocked?: boolean;
  readonly modeBadge?: AidtCloudVisibilityBadge;
  readonly auditFlags?: AidtCloudAuditFlags;
  readonly cloudDecision?: ExecutorCloudDecision;
}

const LOCAL_DEFAULT_AUDIT_FLAGS: AidtCloudAuditFlags = {
  overridesPresetALocalOnly: false,
  overridesLocalSlot: false,
  overridesPrivacyLock: false,
  silentFallbackUsed: false,
};

interface RawCatalogEntry {
  readonly id?: string;
  readonly available?: boolean;
  readonly models?: readonly string[];
}

interface RawCatalogPayload {
  readonly ok?: boolean;
  readonly capabilities?: readonly RawCatalogEntry[];
  readonly catalog?: {
    readonly models?: readonly {
      identity?: { id?: string; source?: string };
      capabilities?: readonly string[];
    }[];
  };
}

// Core exposes a static manifest, not a readiness list. Confirm the Ollama tag
// on the same gateway. Native sidecars need separate live evidence.
async function probeOllamaEntries(
  payload: RawCatalogPayload,
  baseUrl: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<RawCatalogEntry[]> {
  const models = payload.catalog?.models;
  if (!Array.isArray(models) || !models.length) return [];
  const response = await fetchFn(`${baseUrl}/_core/models/status`, {
    method: "GET",
    signal,
    cache: "no-store",
  });
  if (!response.ok) return [];
  const status = await response.json();
  if (
    status?.ok !== true ||
    status.ollama_running !== true ||
    !Array.isArray(status.models)
  ) {
    return [];
  }
  const installed = new Set(status.models);
  const entries: RawCatalogEntry[] = [];
  for (const model of models) {
    const id = model?.identity?.id;
    if (!id || !installed.has(id) || model.identity.source !== `ollama://${id}`) {
      continue;
    }
    if (!Array.isArray(model.capabilities)) continue;
    for (const capability of model.capabilities) {
      if (
        [
          "text.generate",
          "text.structure",
          "text.translate",
          "embedding.encode",
        ].includes(capability)
      ) {
        entries.push({ id: capability, available: true, models: [id] });
      }
    }
  }
  return entries;
}

export async function probeLocalRuntimeCapabilities(options?: {
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}): Promise<LocalRuntimeCatalogProbe> {
  const baseUrl = (
    options?.baseUrl ?? resolveDefaultLocalRuntimeBaseUrl()
  ).replace(
    /\/$/,
    "",
  );
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { healthy: false, availableCapabilities: [], readyTextModelId: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 2000);
  try {
    const res = await fetchFn(`${baseUrl}/v1/capabilities/catalog`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { healthy: false, availableCapabilities: [], readyTextModelId: null };
    }
    const payload = (await res.json()) as RawCatalogPayload;
    if (payload.ok === false) {
      return { healthy: false, availableCapabilities: [], readyTextModelId: null };
    }
    const entries: readonly RawCatalogEntry[] = Array.isArray(payload.capabilities)
      ? payload.capabilities
      : await probeOllamaEntries(payload, baseUrl, fetchFn, controller.signal);
    const availableCapabilities: localAiRuntime.StandardCapabilityIdValue[] = [];
    let readyTextModelId: string | null = null;

    for (const entry of entries) {
      if (entry?.available !== true || typeof entry.id !== "string") continue;
      const parsed = localAiRuntime.StandardCapabilityId.safeParse(entry.id);
      if (!parsed.success) continue;
      if (parsed.data === "text.generate" && !readyTextModelId) {
        const firstModel = Array.isArray(entry.models)
          ? entry.models.find(
              (id) => typeof id === "string" && id.trim().length > 0,
            )
          : undefined;
        if (!firstModel) continue;
        readyTextModelId = firstModel;
      }
      if (!availableCapabilities.includes(parsed.data)) {
        availableCapabilities.push(parsed.data);
      }
    }

    return {
      healthy: true,
      availableCapabilities,
      readyTextModelId,
    };
  } catch {
    return { healthy: false, availableCapabilities: [], readyTextModelId: null };
  } finally {
    clearTimeout(timer);
  }
}

function recoveryActionForDecision(
  reasonCode: AidtCloudPolicyDecisionReason,
): ChatRecoveryAction {
  switch (reasonCode) {
    case "CLOUD_AUTH_REQUIRED":
    case "AUTHORIZATION_BINDING_REQUIRED":
    case "AUTHORIZATION_BINDING_MISMATCH":
    case "PRESET_A_EXPLICIT_CONSENT_REQUIRED":
    case "LOCAL_SLOT_EXPLICIT_CONSENT_REQUIRED":
    case "EXPLICIT_CONSENT_REQUIRED":
      return "authorize-cloud";
    default:
      return "open-model-manager";
  }
}

export function buildChatRoutePlan(input: {
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly probe: LocalRuntimeCatalogProbe;
  readonly hasAuthenticatedSession: boolean;
  readonly cloudAuthorized: boolean;
  readonly preferCloud?: boolean;
  readonly locale?: ChatRouterLocale;
  readonly policy?: ModelRoutingPolicy;
  readonly slotId?: ModelCapabilitySlotId;
  readonly hasLocalAttachment?: boolean;
  readonly sensitive?: boolean;
  readonly cloudSelection?: ExecutorCloudSelectionContext;
}): ChatRoutePlan {
  const locale: "zh" | "en" = input.locale === "en" ? "en" : "zh";
  const effectivePolicy =
    input.policy ?? createDefaultPolicyForPreset("local-only");
  const isCloudPreset =
    input.policy !== undefined && effectivePolicy.preset !== "local-only";
  const slotId: ModelCapabilitySlotId =
    input.slotId ?? (isCloudPreset ? "chat.reasoning" : "chat.fast");
  const hasLocalText = input.probe.availableCapabilities.includes("text.generate");
  const localMeta = MODEL_CAPABILITY_SLOT_META[slotId];

  const resolvedAttachment: boolean | undefined =
    input.hasLocalAttachment === true
      ? true
      : input.cloudSelection?.hasLocalAttachment !== undefined
        ? input.cloudSelection.hasLocalAttachment
        : input.hasLocalAttachment;
  const resolvedSensitive: boolean | undefined =
    input.sensitive === true
      ? true
      : input.cloudSelection?.isSensitiveDoc !== undefined
        ? input.cloudSelection.isSensitiveDoc
        : input.sensitive;

  // 1. Explicit silent-fallback attempts are unconditionally rejected via the shared gate.
  if (input.cloudSelection?.selectionMode === "silent-fallback") {
    const decision = resolveExecutorCloudDecision(effectivePolicy, {
      slotId,
      selectionMode: "silent-fallback",
      cloudAuthorized: input.cloudAuthorized,
      hasLocalAttachment: resolvedAttachment,
      isSensitiveDoc: resolvedSensitive,
    });
    return {
      target: "blocked",
      billingMode: "local-zero-credit",
      reasonCode: decision.reasonCode,
      modelId: null,
      badgeLabel:
        locale === "zh"
          ? decision.visibilityLabel
          : "Local Default (Silent Fallback Blocked)",
      recoveryAction: "open-model-manager",
      errorMessage:
        locale === "zh"
          ? "已阻止静默云端回退。请启动本地模型，或显式选择并授权云端模型。"
          : "Silent cloud fallback is blocked. Start a local model or explicitly select and authorize a cloud model.",
      policyPreset: input.policy?.preset,
      costTier: "free",
      costBadge: locale === "zh" ? "本机免费" : "Free Locally",
      budgetDowngraded: false,
      privacyLocked: false,
      modeBadge: decision.modeBadge,
      auditFlags: decision.auditFlags,
      cloudDecision: decision,
    };
  }

  // 2. Explicit user cloud selection path (supported across ALL 4 presets A / B / C / D).
  if (input.cloudSelection?.selectionMode === "explicit-user") {
    const decision = resolveExecutorCloudDecision(effectivePolicy, {
      slotId,
      selectionMode: "explicit-user",
      requestedCloudModelId: input.cloudSelection.requestedCloudModelId,
      requestedCloudProvider: input.cloudSelection.requestedCloudProvider,
      requestedCloudEndpoint: input.cloudSelection.requestedCloudEndpoint,
      allowedCloudModels: input.cloudSelection.allowedCloudModels
        ? [...input.cloudSelection.allowedCloudModels]
        : undefined,
      actorUserId: input.cloudSelection.actorUserId,
      authorizationBinding: input.cloudSelection.authorizationBinding,
      cloudAuthorized: input.cloudAuthorized,
      verifiedByokKeyPresent: input.cloudSelection.verifiedByokKeyPresent,
      explicitUserCloudConsent: input.cloudSelection.explicitUserCloudConsent,
      explicitPrivacyOverride: input.cloudSelection.explicitPrivacyOverride,
      hasLocalAttachment: resolvedAttachment,
      isSensitiveDoc: resolvedSensitive,
      monthlyBudgetLimitUsd: input.cloudSelection.monthlyBudgetLimitUsd,
      monthlyBudgetRemainingUsd: input.cloudSelection.monthlyBudgetRemainingUsd,
      estimatedRequestCostUsd: input.cloudSelection.estimatedRequestCostUsd,
    });

    if (decision.allowed) {
      const slot = effectivePolicy.slots[slotId];
      const modelId = decision.effectiveModelId ?? slot.modelId;
      const costTier: ModelCostTier =
        slot.costTier === "free" ? "standard" : slot.costTier;
      return {
        target: "cloud-api",
        billingMode: "cloud-credit",
        reasonCode: decision.reasonCode,
        modelId,
        badgeLabel:
          locale === "zh"
            ? `${modelId} · ${decision.visibilityLabel}`
            : `${modelId} · ${decision.modeBadge}`,
        recoveryAction: null,
        errorMessage: null,
        policyPreset: input.policy?.preset,
        costTier,
        costBadge: slot.costBadge,
        budgetDowngraded: false,
        privacyLocked: false,
        modeBadge: decision.modeBadge,
        auditFlags: decision.auditFlags,
        cloudDecision: decision,
      };
    }

    return {
      target: "blocked",
      billingMode: "local-zero-credit",
      reasonCode: decision.reasonCode,
      modelId: null,
      badgeLabel:
        locale === "zh"
          ? decision.visibilityLabel
          : `Cloud Blocked (${decision.reasonCode})`,
      recoveryAction: recoveryActionForDecision(decision.reasonCode),
      errorMessage:
        locale === "zh"
          ? decision.visibilityLabel
          : `Cloud execution blocked (fail-closed): ${decision.reasonCode}`,
      policyPreset: input.policy?.preset,
      costTier: "free",
      costBadge: locale === "zh" ? "本机免费" : "Free Locally",
      budgetDowngraded: decision.reasonCode === "MONTHLY_BUDGET_EXHAUSTED",
      privacyLocked: decision.reasonCode.startsWith("PRIVACY_LOCK"),
      modeBadge: decision.modeBadge,
      auditFlags: decision.auditFlags,
      cloudDecision: decision,
    };
  }

  // 3. Policy-driven cloud routing for Plans B / C / D on normal text chat
  //    (when no local attachment or sensitive document triggers privacyLock and budget is intact).
  const privacyLocked =
    (effectivePolicy.privacyLock.lockLocalAttachments &&
      resolvedAttachment === true) ||
    (effectivePolicy.privacyLock.blockCloudForSensitiveDocs &&
      resolvedSensitive === true);
  const budgetDowngraded =
    input.policy !== undefined &&
    input.policy.budget.limitTokens !== null &&
    input.policy.budget.usedTokens >= input.policy.budget.limitTokens;

  const activeSlot = effectivePolicy.slots[slotId];
  if (
    isCloudPreset &&
    activeSlot.target === "cloud" &&
    !privacyLocked &&
    !budgetDowngraded
  ) {
    const preset = effectivePolicy.preset;
    const isManagedCloudPreset =
      preset === "hybrid-cn" || preset === "hybrid-flagship";

    if (isManagedCloudPreset) {
      const planCode = preset === "hybrid-cn" ? "B" : "C";
      if (input.hasAuthenticatedSession && input.cloudAuthorized) {
        return {
          target: "cloud-api",
          billingMode: "cloud-credit",
          reasonCode: "CLOUD_PRIMARY",
          modelId: activeSlot.modelId,
          badgeLabel:
            preset === "hybrid-cn"
              ? locale === "zh"
                ? "B · 云端均衡"
                : "B · Cloud Balanced"
              : locale === "zh"
                ? "C · 全球旗舰"
                : "C · Global Flagship",
          recoveryAction: null,
          errorMessage: null,
          policyPreset: preset,
          costTier: activeSlot.costTier,
          costBadge: activeSlot.costBadge,
          budgetDowngraded: false,
          privacyLocked: false,
          modeBadge: "explicit-cloud-authorized",
          auditFlags: { ...LOCAL_DEFAULT_AUDIT_FLAGS },
        };
      }
      return {
        target: "blocked",
        billingMode: "local-zero-credit",
        reasonCode: !input.hasAuthenticatedSession
          ? "SIGN_IN_REQUIRED"
          : "CLOUD_AUTH_REQUIRED",
        modelId: activeSlot.modelId,
        badgeLabel:
          locale === "zh"
            ? `${planCode} · 需登录使用云端模型`
            : `${planCode} · Sign in for Cloud Models`,
        recoveryAction: !input.hasAuthenticatedSession
          ? "sign-in"
          : "open-model-manager",
        errorMessage:
          locale === "zh"
            ? "请先登录 WorkspaceX 账号以使用官方云端模型。"
            : "Sign in to your WorkspaceX account to use managed cloud models.",
        policyPreset: preset,
        costTier: activeSlot.costTier,
        costBadge: activeSlot.costBadge,
        budgetDowngraded: false,
        privacyLocked: false,
        modeBadge: "blocked-fail-closed",
        auditFlags: { ...LOCAL_DEFAULT_AUDIT_FLAGS },
      };
    }

    // Plan D (custom) uses user BYOK API keys.
    const byokConfigured =
      effectivePolicy.byok.enabled &&
      (effectivePolicy.byok.apiKeyConfigured ||
        Boolean(effectivePolicy.byok.endpoint));
    if (byokConfigured) {
      const modelId = effectivePolicy.byok.model || activeSlot.modelId;
      return {
        target: "cloud-api",
        billingMode: "cloud-credit",
        reasonCode: "CLOUD_PRIMARY",
        modelId,
        badgeLabel: locale === "zh" ? "D · 自定义模型" : "D · Custom Model",
        recoveryAction: null,
        errorMessage: null,
        policyPreset: preset,
        costTier: activeSlot.costTier,
        costBadge: activeSlot.costBadge,
        budgetDowngraded: false,
        privacyLocked: false,
        modeBadge: "explicit-cloud-authorized",
        auditFlags: { ...LOCAL_DEFAULT_AUDIT_FLAGS },
      };
    }
    return {
      target: "blocked",
      billingMode: "local-zero-credit",
      reasonCode: "CLOUD_AUTH_REQUIRED",
      modelId: activeSlot.modelId,
      badgeLabel: locale === "zh" ? "D · 需配置云端 Key" : "D · Cloud Key Required",
      recoveryAction: "open-model-manager",
      errorMessage:
        locale === "zh"
          ? "请在模型管理中配置自定义云端 API Key。"
          : "Configure your custom cloud API key in Model Manager.",
      policyPreset: preset,
      costTier: activeSlot.costTier,
      costBadge: activeSlot.costBadge,
      budgetDowngraded: false,
      privacyLocked: false,
      modeBadge: "blocked-fail-closed",
      auditFlags: { ...LOCAL_DEFAULT_AUDIT_FLAGS },
    };
  }

  // 4. Default local-first routing (Plan A, local slots, privacy-locked attachments, or budget downgrade).
  // ZERO silent fallback from local -> cloud when local is unavailable.

  if (input.probe.healthy && hasLocalText) {
    const modelId = input.probe.readyTextModelId ?? localMeta.defaultLocalModel;
    const suffix = privacyLocked
      ? locale === "zh"
        ? " · 隐私锁本地"
        : " · Privacy Locked"
      : budgetDowngraded
        ? locale === "zh"
          ? " · 预算降级本机"
          : " · Budget Downgraded"
        : "";
    return {
      target: "local-runtime",
      billingMode: "local-zero-credit",
      reasonCode: "LOCAL_READY",
      modelId,
      badgeLabel:
        locale === "zh"
          ? input.policy
            ? `本地 ${modelId} · 本机免费${suffix}`
            : `本地 ${modelId} · 0 积分`
          : `Local ${modelId} · 0 Credits${suffix}`,
      recoveryAction: null,
      errorMessage: null,
      policyPreset: input.policy?.preset,
      costTier: input.policy ? "free" : undefined,
      costBadge: input.policy ? (locale === "zh" ? "本机免费" : "Free Locally") : undefined,
      budgetDowngraded: input.policy ? budgetDowngraded : undefined,
      privacyLocked: input.policy ? privacyLocked : undefined,
      modeBadge: "local-default",
      auditFlags: { ...LOCAL_DEFAULT_AUDIT_FLAGS },
    };
  }

  // Local runtime is unavailable. Enforce B-01 / B-06: block silent fallback to cloud!
  const silentBlocked = resolveExecutorCloudDecision(effectivePolicy, {
    slotId,
    selectionMode: "silent-fallback",
    cloudAuthorized: input.cloudAuthorized,
    hasLocalAttachment: resolvedAttachment,
    isSensitiveDoc: resolvedSensitive,
  });

  const reasonCode: ChatRouteReasonCode =
    !input.policy && input.securityMode === "local-only"
      ? "LOCAL_UNAVAILABLE_CLOUD_FORBIDDEN"
      : silentBlocked.reasonCode;

  return {
    target: "blocked",
    billingMode: "local-zero-credit",
    reasonCode,
    modelId: null,
    badgeLabel:
      locale === "zh" ? "本地模型未就绪（禁静默回退）" : "Local Model Not Ready",
    recoveryAction: "open-model-manager",
    errorMessage:
      locale === "zh"
        ? "未检测到就绪的本地对话模型，已阻止静默回退至云端。请打开模型管理器下载或启动本地模型，或显式选择并授权云端模型。"
        : "No ready local chat model was detected. Silent cloud fallback is blocked—open Model Manager to download or start a local model, or explicitly select and authorize a cloud model.",
    policyPreset: input.policy?.preset,
    costTier: input.policy ? "free" : undefined,
    costBadge: input.policy ? "本机免费" : undefined,
    budgetDowngraded: input.policy ? budgetDowngraded : undefined,
    privacyLocked: input.policy ? privacyLocked : undefined,
    modeBadge: silentBlocked.modeBadge,
    auditFlags: silentBlocked.auditFlags,
    cloudDecision: silentBlocked,
  };
}
