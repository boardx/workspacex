"use client";

import * as React from "react";
import type { localAiRuntime } from "@repo/contracts";
import {
  buildChatRoutePlan,
  probeLocalRuntimeCapabilities,
  type ChatRoutePlan,
  type ChatRouterLocale,
  type LocalRuntimeCatalogProbe,
} from "../../lib/chat-capability-router";
import {
  isCloudWebRuntime,
  normalizePolicyForEdition,
  readCachedModelRoutingPolicy,
  subscribeModelPolicyChange,
  type ModelRoutingPolicy,
} from "../../lib/model-routing-policy";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";

export interface ChatRuntimeRouteBadgeProps {
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly hasAuthenticatedSession: boolean;
  readonly cloudAuthorized: boolean;
  readonly preferCloud?: boolean;
  readonly locale?: ChatRouterLocale;
  readonly initialProbe?: LocalRuntimeCatalogProbe;
  readonly policy?: ModelRoutingPolicy;
  readonly hasLocalAttachment?: boolean;
  readonly onSecurityModeChange?: (mode: localAiRuntime.RuntimeSecurityModeValue) => void;
  readonly onOpenModelManager?: () => void;
  readonly onAuthorizeCloud?: () => void;
  readonly onSignIn?: () => void;
}

const MODE_MESSAGE_KEYS: Readonly<
  Record<localAiRuntime.RuntimeSecurityModeValue, MessageKey>
> = {
  "local-only": "bilingualR13R14.chat.route.modeLocalOnly",
  "hybrid-ai": "bilingualR13R14.chat.route.modeHybrid",
  "private-ai": "bilingualR13R14.chat.route.modeCloud",
};

export function ChatRuntimeRouteBadge(props: ChatRuntimeRouteBadgeProps): React.ReactElement {
  const isCloudEdition = isCloudWebRuntime() && props.policy === undefined && props.initialProbe === undefined;
  const { locale: contextLocale, t } = useI18n();
  const isEn = props.locale !== undefined ? props.locale === "en" : contextLocale === "en";
  const locale: "zh" | "en" = isEn ? "en" : "zh";
  const labelLocale = isEn ? "en" : "zh-CN";
  const [probe, setProbe] = React.useState<LocalRuntimeCatalogProbe>(
    props.initialProbe ?? {
      healthy: false,
      availableCapabilities: [],
      readyTextModelId: null,
    },
  );
  const [cachedPolicy, setCachedPolicy] = React.useState<ModelRoutingPolicy | undefined>(
    props.policy,
  );

  React.useEffect(() => {
    if (props.policy) {
      setCachedPolicy(props.policy);
      return;
    }
    setCachedPolicy(readCachedModelRoutingPolicy());
    return subscribeModelPolicyChange(setCachedPolicy);
  }, [props.policy]);

  React.useEffect(() => {
    if (props.initialProbe || isCloudEdition) return;
    let active = true;
    void probeLocalRuntimeCapabilities().then((result) => {
      if (active) setProbe(result);
    });
    return () => {
      active = false;
    };
  }, [props.initialProbe, isCloudEdition]);

  const effectivePolicy = React.useMemo(() => {
    const raw = props.policy ?? cachedPolicy;
    if (!raw) return undefined;
    return isCloudEdition ? normalizePolicyForEdition(raw, true) : raw;
  }, [props.policy, cachedPolicy, isCloudEdition]);

  const plan: ChatRoutePlan = React.useMemo(
    () =>
      buildChatRoutePlan({
        securityMode: isCloudEdition ? "private-ai" : props.securityMode,
        probe,
        hasAuthenticatedSession: props.hasAuthenticatedSession,
        cloudAuthorized: isCloudEdition ? true : props.cloudAuthorized,
        preferCloud: isCloudEdition ? true : props.preferCloud,
        locale,
        policy: effectivePolicy,
        hasLocalAttachment: props.hasLocalAttachment,
      }),
    [
      isCloudEdition,
      props.securityMode,
      probe,
      props.hasAuthenticatedSession,
      props.cloudAuthorized,
      props.preferCloud,
      locale,
      effectivePolicy,
      props.hasLocalAttachment,
    ],
  );

  const handlePillClick = () => {
    if (plan.recoveryAction === "sign-in" && props.onSignIn) {
      props.onSignIn();
      return;
    }
    if (plan.recoveryAction === "authorize-cloud" && props.onAuthorizeCloud) {
      props.onAuthorizeCloud();
      return;
    }
    props.onOpenModelManager?.();
  };

  const isCloudWeb = isCloudWebRuntime();
  const rawPreset = plan.policyPreset ?? effectivePolicy?.preset ?? (isCloudWeb ? "hybrid-cn" : "local-only");
  const preset = isCloudWeb && rawPreset === "local-only" ? "hybrid-cn" : rawPreset;
  const pillLabel = React.useMemo(() => {
    const model = plan.modelId ?? "qwen3.5:4b";
    if (preset === "local-only") {
      if (plan.target === "local-runtime") {
        return labelLocale === "en"
          ? `A · Local ${model}`
          : t("bilingualR13R14.chat.route.planALocal", { model });
      }
      return labelLocale === "en"
        ? "A · Local Model Not Ready"
        : t("bilingualR13R14.chat.route.planALocalNotReady");
    }
    if (preset === "hybrid-cn") {
      if (plan.target === "cloud-api") {
        return labelLocale === "en"
          ? "B · Cloud Balanced"
          : t("bilingualR13R14.chat.route.planBCloud");
      }
      if (plan.target === "blocked") {
        return labelLocale === "en"
          ? "B · Sign in for Cloud Models"
          : t("bilingualR13R14.chat.route.planBNeedsSignIn");
      }
      return labelLocale === "en"
        ? `B · Local ${model}`
        : t("bilingualR13R14.chat.route.planLocalFallback", { code: "B", model });
    }
    if (preset === "hybrid-flagship") {
      if (plan.target === "cloud-api") {
        return labelLocale === "en"
          ? "C · Global Flagship"
          : t("bilingualR13R14.chat.route.planCCloud");
      }
      if (plan.target === "blocked") {
        return labelLocale === "en"
          ? "C · Sign in for Cloud Models"
          : t("bilingualR13R14.chat.route.planCNeedsSignIn");
      }
      return labelLocale === "en"
        ? `C · Local ${model}`
        : t("bilingualR13R14.chat.route.planLocalFallback", { code: "C", model });
    }
    if (plan.target === "cloud-api") {
      return labelLocale === "en"
        ? "D · Custom Model"
        : t("bilingualR13R14.chat.route.planDCustom");
    }
    if (plan.target === "blocked") {
      return labelLocale === "en"
        ? "D · Cloud Key Required"
        : t("bilingualR13R14.chat.route.planDNeedsKey");
    }
    return labelLocale === "en"
      ? `D · Local ${model}`
      : t("bilingualR13R14.chat.route.planLocalFallback", { code: "D", model });
  }, [labelLocale, plan.modelId, plan.target, preset, t]);

  const statusTone =
    plan.target === "blocked"
      ? "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15"
      : "border-border bg-card text-foreground hover:bg-muted";

  const dotTone = plan.target === "blocked" ? "bg-destructive" : "bg-primary";

  return (
    <div
      className="inline-flex flex-wrap items-center gap-2 text-12"
      data-testid="chat-runtime-route-badge"
      data-target={plan.target}
      data-billing-mode={plan.billingMode}
      data-policy-preset={preset}
    >
      <button
        type="button"
        data-testid="chat-runtime-policy-pill"
        onClick={handlePillClick}
        title={plan.errorMessage ?? pillLabel}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-12 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${statusTone}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${dotTone}`} aria-hidden="true" />
        <span>{pillLabel}</span>
      </button>

      {props.onSecurityModeChange ? (
        <div className="inline-flex items-center rounded-full border border-border bg-background p-0.5">
          {(isCloudWeb
            ? (["hybrid-ai", "private-ai"] as const)
            : (["local-only", "hybrid-ai", "private-ai"] as const)
          ).map((mode) => {
            const active = props.securityMode === mode;
            const modeText =
              labelLocale === "en"
                ? mode === "local-only"
                  ? "Local Only"
                  : mode === "hybrid-ai"
                    ? "Hybrid"
                    : "Cloud"
                : t(MODE_MESSAGE_KEYS[mode]);
            return (
              <button
                key={mode}
                type="button"
                onClick={() => props.onSecurityModeChange?.(mode)}
                className={`rounded-full px-2 py-0.5 text-11 transition-colors duration-fast ${
                  active
                    ? "bg-foreground font-medium text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {modeText}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
