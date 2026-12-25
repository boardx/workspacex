"use client";

import * as React from "react";
import {
  AIDT_PRESET_POLICY_LABELS,
  evaluateAidtCloudSelection,
  type AidtCloudAuthorizationBinding,
  type AidtCloudPolicyDecision,
  type AidtCloudPolicyDecisionReason,
  type AidtCloudVisibilityBadge,
} from "@repo/contracts/aidt-cloud-policy";
import {
  MODEL_CAPABILITY_SLOT_META,
  type ModelCapabilitySlotId,
  type ModelRoutingPolicy,
} from "@repo/contracts/runtime-execution";
import { useI18n } from "@/lib/i18n/provider";

export interface AidtCloudModelOption {
  readonly id: string;
  readonly label: string;
  readonly provider: string;
  readonly endpoint?: string;
}

export interface AidtCloudSelectionConfirmation {
  readonly modelId: string;
  readonly provider: string;
  readonly decision: AidtCloudPolicyDecision;
  readonly explicitUserCloudConsent: boolean;
  readonly explicitPrivacyOverride: boolean;
  readonly authorizationBinding: AidtCloudAuthorizationBinding;
}

export interface AidtCloudModelSelectorProps {
  readonly templateDefault?: boolean;
  readonly policy: ModelRoutingPolicy;
  readonly slotId: ModelCapabilitySlotId;
  readonly availableCloudModels: readonly AidtCloudModelOption[];
  readonly actorUserId?: string;
  readonly authorizationBinding?: AidtCloudAuthorizationBinding;
  readonly cloudAuthorized: boolean;
  readonly verifiedByokKeyPresent?: boolean;
  readonly hasLocalAttachment?: boolean;
  readonly isSensitiveDoc?: boolean;
  readonly monthlyBudgetLimitUsd?: number | null;
  readonly monthlyBudgetRemainingUsd?: number;
  readonly estimatedRequestCostUsd?: number;
  readonly onSelectedModelChange?: (modelId: string) => void;
  readonly onConfirmCloudSelection: (
    selection: AidtCloudSelectionConfirmation,
  ) => void;
  readonly onSelectLocalDefault?: () => void;
}

const REASON_MESSAGES: Readonly<Record<AidtCloudPolicyDecisionReason, string>> =
  {
    LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN:
      "策略 A 禁止自动回退至云端，已保持本地默认运行。",
    SILENT_FALLBACK_FORBIDDEN:
      "所有策略均禁止静默云端回退，已保持本地默认运行。",
    PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN:
      "本地附件状态未知，已按 Fail-Closed 拦截云端外发。",
    PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN:
      "文档敏感度状态未知，已按 Fail-Closed 拦截云端外发。",
    PRIVACY_LOCK_BLOCKED:
      "隐私锁已触发（含本地附件或敏感文档），未显式确认覆盖隐私锁前已拦截外发。",
    PRESET_A_EXPLICIT_CONSENT_REQUIRED:
      "策略 A 默认纯本地运行，请勾选显式覆盖确认后再使用云端模型。",
    LOCAL_SLOT_EXPLICIT_CONSENT_REQUIRED:
      "当前能力槽位默认本地运行，请勾选显式覆盖确认后再使用云端模型。",
    EXPLICIT_CONSENT_REQUIRED:
      "请勾选显式授权确认后再使用所选云端模型。",
    CLOUD_AUTH_REQUIRED:
      "未完成云端授权且未验证 BYOK 密钥，已按 Fail-Closed 拦截外发。",
    EXPLICIT_CLOUD_MODEL_REQUIRED:
      "请先显式选择一个具体的云端模型后再确认调用。",
    LOCAL_MODEL_ID_REJECTED_FOR_CLOUD:
      "本地模型标签不可作为云端目标模型，已按 Fail-Closed 拦截。",
    CLOUD_MODEL_NOT_IN_ALLOWLIST:
      "所选云端模型不在允许白名单内，已按 Fail-Closed 拦截。",
    AUTHORIZATION_BINDING_REQUIRED:
      "缺少用户/模型/服务商授权绑定，已按 Fail-Closed 拦截外发。",
    AUTHORIZATION_BINDING_MISMATCH:
      "授权绑定与当前用户、所选模型或服务商不匹配，已按 Fail-Closed 拦截外发。",
    BUDGET_STATE_UNKNOWN:
      "已配置月度预算上限但剩余预算未知，已按 Fail-Closed 拦截云端调用。",
    MONTHLY_BUDGET_EXHAUSTED:
      "本月云端预算已耗尽或不足以覆盖本次请求，已按 Fail-Closed 拦截云端调用。",
    LOCAL_ONLY_EXPLICIT_CLOUD_OVERRIDE_ALLOWED:
      "已显式授权本次 AIDT 调用云端模型（覆盖策略 A 本地默认）。",
    LOCAL_SLOT_EXPLICIT_CLOUD_OVERRIDE_ALLOWED:
      "已显式授权本次 AIDT 调用云端模型（覆盖本地槽位默认）。",
    EXPLICIT_CLOUD_ALLOWED: "已通过云端授权与绑定校验，可确认调用所选云端模型。",
    EXPLICIT_PRIVATE_ALLOWED:
      "已通过私有云授权与绑定校验，可确认调用所选私有云模型。",
  };

const REASON_MESSAGES_EN: Readonly<
  Record<AidtCloudPolicyDecisionReason, string>
> = {
  LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN:
    "Preset A forbids automatic cloud fallback; staying on local default.",
  SILENT_FALLBACK_FORBIDDEN:
    "All presets forbid silent cloud fallback; staying on local default.",
  PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN:
    "Local attachment state is unknown; outbound cloud calls blocked (Fail-Closed).",
  PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN:
    "Document sensitivity state is unknown; outbound cloud calls blocked (Fail-Closed).",
  PRIVACY_LOCK_BLOCKED:
    "Privacy lock triggered (local attachment or sensitive document); outbound cloud calls blocked until explicitly overridden.",
  PRESET_A_EXPLICIT_CONSENT_REQUIRED:
    "Preset A runs 100% locally by default. Check explicit override consent to use a cloud model.",
  LOCAL_SLOT_EXPLICIT_CONSENT_REQUIRED:
    "This capability slot runs locally by default. Check explicit override consent to use a cloud model.",
  EXPLICIT_CONSENT_REQUIRED:
    "Please check explicit authorization consent before invoking the selected cloud model.",
  CLOUD_AUTH_REQUIRED:
    "Cloud authorization is incomplete and no verified BYOK key is present; blocked (Fail-Closed).",
  EXPLICIT_CLOUD_MODEL_REQUIRED:
    "Please explicitly select a specific cloud model before confirming.",
  LOCAL_MODEL_ID_REJECTED_FOR_CLOUD:
    "A local model identifier cannot be used as a cloud target; blocked (Fail-Closed).",
  CLOUD_MODEL_NOT_IN_ALLOWLIST:
    "Selected cloud model is not in the allowed list; blocked (Fail-Closed).",
  AUTHORIZATION_BINDING_REQUIRED:
    "Missing user/model/provider authorization binding; outbound cloud calls blocked (Fail-Closed).",
  AUTHORIZATION_BINDING_MISMATCH:
    "Authorization binding does not match current user, selected model, or provider; blocked (Fail-Closed).",
  BUDGET_STATE_UNKNOWN:
    "Monthly budget cap is configured but remaining budget is unknown; cloud calls blocked (Fail-Closed).",
  MONTHLY_BUDGET_EXHAUSTED:
    "Monthly cloud budget is exhausted or insufficient for this request; blocked (Fail-Closed).",
  LOCAL_ONLY_EXPLICIT_CLOUD_OVERRIDE_ALLOWED:
    "Explicitly authorized this AIDT session to invoke a cloud model (overriding Preset A local default).",
  LOCAL_SLOT_EXPLICIT_CLOUD_OVERRIDE_ALLOWED:
    "Explicitly authorized this AIDT session to invoke a cloud model (overriding local slot default).",
  EXPLICIT_CLOUD_ALLOWED:
    "Cloud authorization and binding verified. Ready to confirm the selected cloud model.",
  EXPLICIT_PRIVATE_ALLOWED:
    "Private cloud authorization and binding verified. Ready to confirm the selected private cloud model.",
};

const PRESET_LABELS_EN: Readonly<
  Record<ModelRoutingPolicy["preset"], { readonly title: string; readonly subtitle: string }>
> = {
  "local-only": {
    title: "Preset A · Local Only (Zero Outbound)",
    subtitle: "Runs 100% on local models by default; cloud execution requires explicit user override.",
  },
  "hybrid-cn": {
    title: "Preset B · Hybrid (CN Cloud)",
    subtitle: "Local default for AIDT; authorized domestic cloud models available upon explicit confirmation.",
  },
  "hybrid-flagship": {
    title: "Preset C · Hybrid (Global Flagship)",
    subtitle: "Local default for AIDT; authorized flagship cloud models available upon explicit confirmation.",
  },
  custom: {
    title: "Preset D · Custom Routing Policy",
    subtitle: "Organization-defined model routing with mandatory explicit consent for AIDT cloud calls.",
  },
};

const VISIBILITY_LABELS_EN: Readonly<Record<AidtCloudVisibilityBadge, string>> =
  {
    "local-default": "Local Default (Zero Outbound)",
    "blocked-fail-closed": "Blocked (Fail-Closed)",
    "explicit-cloud-overriding-preset-a": "Explicit Cloud (Preset A Override)",
    "explicit-cloud-authorized": "Explicit Cloud (Authorized)",
    "explicit-private-authorized": "Explicit Private Cloud (Authorized)",
  };

function formatModelLabel(label: string, isEn: boolean): string {
  if (!isEn) return label;
  return label.replace("（国内主力）", " (CN Flagship)").replace("(国内主力)", "(CN Flagship)");
}
export function AidtCloudModelSelector({
  policy,
  slotId,
  availableCloudModels,
  actorUserId,
  authorizationBinding,
  cloudAuthorized,
  verifiedByokKeyPresent,
  hasLocalAttachment,
  isSensitiveDoc,
  monthlyBudgetLimitUsd,
  monthlyBudgetRemainingUsd,
  estimatedRequestCostUsd,
  templateDefault = false,
  onSelectedModelChange,
  onConfirmCloudSelection,
  onSelectLocalDefault,
}: AidtCloudModelSelectorProps) {
  const { locale } = useI18n();
  const isEn = locale === "en";

  const selectId = React.useId();
  const consentCheckboxId = React.useId();
  const privacyCheckboxId = React.useId();

  // Always starts in local default mode — never triggers silent cloud fallback.
  const [selectedCloudModelId, setSelectedCloudModelId] = React.useState("");
  const [explicitUserCloudConsent, setExplicitUserCloudConsent] =
    React.useState(false);
  const [explicitPrivacyOverride, setExplicitPrivacyOverride] =
    React.useState(false);

  const templateLabel = isEn ? "Guided templates · No model" : "模板引导 · 不调用模型";
  const presetLabel = templateDefault ? {
    title: isEn ? "Group workshop" : "小组工作坊",
    subtitle: isEn ? "Use templates or authorize the organization model for this session. Usage may consume credits."
      : "默认使用模板引导。授权后，本次工作坊将使用组织托管模型，可能消耗额度。",
  } : isEn
    ? (PRESET_LABELS_EN[policy.preset] ?? AIDT_PRESET_POLICY_LABELS[policy.preset])
    : AIDT_PRESET_POLICY_LABELS[policy.preset];
  const slot = policy.slots[slotId];
  const localMeta = MODEL_CAPABILITY_SLOT_META[slotId];
  const slotLabel = isEn ? slotId : localMeta.label;
  const localModelId =
    slot.target === "local" ? slot.modelId : localMeta.defaultLocalModel;

  const selectedModel = React.useMemo(
    () => availableCloudModels.find((m) => m.id === selectedCloudModelId),
    [availableCloudModels, selectedCloudModelId],
  );
  const allowedCloudModels = React.useMemo(
    () => availableCloudModels.map((m) => m.id),
    [availableCloudModels],
  );

  const privacyTriggered =
    (policy.privacyLock.lockLocalAttachments && hasLocalAttachment === true) ||
    (policy.privacyLock.blockCloudForSensitiveDocs && isSensitiveDoc === true);

  const isCloudSelected = selectedCloudModelId.length > 0;
  // B-03: Explicit consent is required across ALL 4 presets (A/B/C/D) and ALL slots.
  const requiresConsentCheckbox = isCloudSelected;
  const requiresPrivacyCheckbox = isCloudSelected && privacyTriggered;

  const decision: AidtCloudPolicyDecision | null = React.useMemo(() => {
    if (!isCloudSelected) return null;
    return evaluateAidtCloudSelection(policy, {
      slotId,
      selectionMode: "explicit-user",
      requestedCloudModelId: selectedCloudModelId,
      requestedCloudProvider: selectedModel?.provider,
      requestedCloudEndpoint: selectedModel?.endpoint,
      allowedCloudModels,
      actorUserId,
      authorizationBinding,
      cloudAuthorized,
      verifiedByokKeyPresent,
      explicitUserCloudConsent,
      explicitPrivacyOverride,
      hasLocalAttachment,
      isSensitiveDoc,
      monthlyBudgetLimitUsd,
      monthlyBudgetRemainingUsd,
      estimatedRequestCostUsd,
    });
  }, [
    isCloudSelected,
    policy,
    slotId,
    selectedCloudModelId,
    selectedModel,
    allowedCloudModels,
    actorUserId,
    authorizationBinding,
    cloudAuthorized,
    verifiedByokKeyPresent,
    explicitUserCloudConsent,
    explicitPrivacyOverride,
    hasLocalAttachment,
    isSensitiveDoc,
    monthlyBudgetLimitUsd,
    monthlyBudgetRemainingUsd,
    estimatedRequestCostUsd,
  ]);

  const activeVisibilityBadge: AidtCloudVisibilityBadge = decision
    ? decision.visibilityBadge
    : "local-default";
  const activeVisibilityLabel = templateDefault && !decision ? templateLabel : isEn
    ? VISIBILITY_LABELS_EN[activeVisibilityBadge]
    : decision
      ? decision.visibilityLabel
      : "本地默认（零外发）";

  const canConfirm = Boolean(
    isCloudSelected && decision?.allowed && selectedModel && authorizationBinding,
  );

  const handleModelChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextValue = event.target.value;
    setSelectedCloudModelId(nextValue);
    // Always reset explicit consent & privacy override when model changes.
    setExplicitUserCloudConsent(false);
    setExplicitPrivacyOverride(false);
    onSelectedModelChange?.(nextValue);
    if (!nextValue) {
      onSelectLocalDefault?.();
    }
  };

  const handleResetToLocal = () => {
    setSelectedCloudModelId("");
    setExplicitUserCloudConsent(false);
    setExplicitPrivacyOverride(false);
    onSelectedModelChange?.("");
    onSelectLocalDefault?.();
  };

  const handleConfirm = () => {
    if (!canConfirm || !decision || !selectedModel || !authorizationBinding) {
      return;
    }
    onConfirmCloudSelection({
      modelId: decision.effectiveModelId ?? selectedCloudModelId,
      provider: selectedModel.provider,
      decision,
      explicitUserCloudConsent,
      explicitPrivacyOverride,
      authorizationBinding,
    });
  };

  return (
    <section
      aria-label={
        isEn
          ? "AIDT Explicit Cloud Model Selection & Authorization"
          : "AIDT 云端模型显式选择与授权"
      }
      className="rounded-lg border border-border bg-card p-4 text-card-foreground space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold">{presetLabel.title}</h3>
          <p className="text-xs text-muted-foreground">
            {presetLabel.subtitle}
          </p>
        </div>
        <span
          data-testid="aidt-visibility-badge"
          data-visibility-badge={activeVisibilityBadge}
          className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium"
        >
          {activeVisibilityLabel}
        </span>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={selectId} className="block text-xs font-medium">
          {isEn
            ? `AIDT Execution Model (Slot: ${slotLabel})`
            : `AIDT 执行模型（槽位：${slotLabel}）`}
        </label>
        <select
          id={selectId}
          aria-label={isEn ? "Select AIDT Model" : "选择 AIDT 模型"}
          value={selectedCloudModelId}
          onChange={handleModelChange}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        >
          <option value="">
            {templateDefault ? templateLabel : isEn
              ? `Local Default (${localModelId}, zero silent cloud)`
              : `本地默认（${localModelId}，禁自动外发）`}
          </option>
          {availableCloudModels.map((model) => (
            <option key={model.id} value={model.id}>
              {formatModelLabel(model.label, isEn)} ({model.provider})
            </option>
          ))}
        </select>
      </div>

      {requiresConsentCheckbox && (
        <label
          htmlFor={consentCheckboxId}
          className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-tint p-2.5 text-xs text-warning-tint-foreground cursor-pointer"
        >
          <input
            id={consentCheckboxId}
            type="checkbox"
            checked={explicitUserCloudConsent}
            onChange={(event) =>
              setExplicitUserCloudConsent(event.target.checked)
            }
            className="mt-0.5"
          />
          <span>
            {templateDefault ? (isEn ? "Allow this session to send group workshop text to the organization model" : "同意本次使用组织托管模型处理小组工作坊文字内容") : isEn
              ? "I understand this overrides the local default and explicitly authorize this AIDT session to invoke the selected cloud model"
              : "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型"}
          </span>
        </label>
      )}

      {requiresPrivacyCheckbox && (
        <label
          htmlFor={privacyCheckboxId}
          className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs cursor-pointer"
        >
          <input
            id={privacyCheckboxId}
            type="checkbox"
            checked={explicitPrivacyOverride}
            onChange={(event) =>
              setExplicitPrivacyOverride(event.target.checked)
            }
            className="mt-0.5"
          />
          <span>
            {isEn
              ? "Privacy Lock Warning: Local attachments or sensitive documents are present. I explicitly override the privacy lock and allow sending data to the selected cloud model"
              : "隐私锁警告：当前包含本地附件或敏感文档，我确认显式覆盖隐私锁并允许外发至所选云端模型"}
          </span>
        </label>
      )}

      {decision && (
        <p
          role={decision.allowed ? "status" : "alert"}
          data-testid="aidt-cloud-policy-reason"
          data-policy-reason={decision.reason}
          className={
            decision.allowed
              ? "text-xs text-success"
              : "text-xs text-destructive"
          }
        >
          {isEn
            ? REASON_MESSAGES_EN[decision.reason]
            : REASON_MESSAGES[decision.reason]}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        {isCloudSelected && (
          <button
            type="button"
            onClick={handleResetToLocal}
            className="rounded-md border border-input px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent"
          >
            {templateDefault ? templateLabel : isEn ? "Switch Back to Local Default" : "切回本地默认"}
          </button>
        )}
        <button
          type="button"
          disabled={!canConfirm}
          onClick={handleConfirm}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground"
        >
          {isEn ? "Confirm Cloud Model" : "确认使用云端模型"}
        </button>
      </div>
    </section>
  );
}
