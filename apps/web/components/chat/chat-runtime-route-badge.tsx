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
  readCachedModelRoutingPolicy,
  subscribeModelPolicyChange,
  type ModelRoutingPolicy,
} from "../../lib/model-routing-policy";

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

const MODE_LABELS: Readonly<
  Record<localAiRuntime.RuntimeSecurityModeValue, { readonly zh: string; readonly en: string }>
> = {
  "local-only": { zh: "纯本地", en: "Local Only" },
  "hybrid-ai": { zh: "混合", en: "Hybrid" },
  "private-ai": { zh: "云端", en: "Cloud" },
};

export function ChatRuntimeRouteBadge(props: ChatRuntimeRouteBadgeProps): React.ReactElement {
  const locale: ChatRouterLocale = props.locale ?? "zh";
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
    if (props.initialProbe) return;
    let active = true;
    void probeLocalRuntimeCapabilities().then((result) => {
      if (active) setProbe(result);
    });
    return () => {
      active = false;
    };
  }, [props.initialProbe]);

  const effectivePolicy = props.policy ?? cachedPolicy;

  const plan: ChatRoutePlan = React.useMemo(
    () =>
      buildChatRoutePlan({
        securityMode: props.securityMode,
        probe,
        hasAuthenticatedSession: props.hasAuthenticatedSession,
        cloudAuthorized: props.cloudAuthorized,
        preferCloud: props.preferCloud,
        locale,
        policy: effectivePolicy,
        hasLocalAttachment: props.hasLocalAttachment,
      }),
    [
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

  const handleRecovery = () => {
    if (plan.recoveryAction === "open-model-manager") props.onOpenModelManager?.();
    else if (plan.recoveryAction === "authorize-cloud") props.onAuthorizeCloud?.();
    else if (plan.recoveryAction === "sign-in") props.onSignIn?.();
  };

  const statusTone =
    plan.target === "local-runtime"
      ? "border-primary/30 bg-primary/10 text-primary"
      : plan.target === "cloud-api"
        ? "border-border bg-muted/60 text-foreground"
        : "border-destructive/40 bg-destructive/10 text-destructive";

  return (
    <div
      className="inline-flex flex-wrap items-center gap-2 text-12"
      data-testid="chat-runtime-route-badge"
      data-target={plan.target}
      data-billing-mode={plan.billingMode}
      data-policy-preset={plan.policyPreset ?? effectivePolicy?.preset ?? "local-only"}
    >
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium ${statusTone}`}
        title={plan.errorMessage ?? plan.badgeLabel}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
        <span>{plan.badgeLabel}</span>
      </span>

      {effectivePolicy && !props.policy ? (
        <span
          data-testid="chat-runtime-policy-pill"
          className="rounded-full border border-border bg-card px-2 py-0.5 text-11 text-muted-foreground"
        >
          {effectivePolicy.preset === "local-only"
            ? "A·纯本地"
            : effectivePolicy.preset === "hybrid-cn"
              ? "B·国内均衡"
              : effectivePolicy.preset === "hybrid-flagship"
                ? "C·全球旗舰"
                : "D·自定义"}
          {effectivePolicy.privacyLock.lockLocalAttachments ? " · 隐私锁" : ""}
        </span>
      ) : null}

      {props.onSecurityModeChange ? (
        <div className="inline-flex items-center rounded-full border border-border bg-background p-0.5">
          {(["local-only", "hybrid-ai", "private-ai"] as const).map((mode) => {
            const active = props.securityMode === mode;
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
                {MODE_LABELS[mode][locale]}
              </button>
            );
          })}
        </div>
      ) : null}

      {plan.recoveryAction ? (
        <button
          type="button"
          onClick={handleRecovery}
          className="rounded-full border border-destructive/40 bg-background px-2.5 py-0.5 text-11 font-medium text-foreground transition-colors duration-fast hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {plan.recoveryAction === "open-model-manager"
            ? locale === "zh"
              ? "配置本地模型"
              : "Setup Local Model"
            : plan.recoveryAction === "authorize-cloud"
              ? locale === "zh"
                ? "授权云端访问"
                : "Authorize Cloud"
              : locale === "zh"
                ? "去登录"
                : "Sign In"}
        </button>
      ) : null}
    </div>
  );
}
