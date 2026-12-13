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

export interface ChatRuntimeRouteBadgeProps {
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly hasAuthenticatedSession: boolean;
  readonly cloudAuthorized: boolean;
  readonly preferCloud?: boolean;
  readonly locale?: ChatRouterLocale;
  readonly initialProbe?: LocalRuntimeCatalogProbe;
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

  React.useEffect(() => {
    if (props.initialProbe) return;
    let active = true;
    void probeLocalRuntimeCapabilities().then(result => {
      if (active) setProbe(result);
    });
    return () => {
      active = false;
    };
  }, [props.initialProbe]);

  const plan: ChatRoutePlan = React.useMemo(
    () =>
      buildChatRoutePlan({
        securityMode: props.securityMode,
        probe,
        hasAuthenticatedSession: props.hasAuthenticatedSession,
        cloudAuthorized: props.cloudAuthorized,
        preferCloud: props.preferCloud,
        locale,
      }),
    [
      props.securityMode,
      probe,
      props.hasAuthenticatedSession,
      props.cloudAuthorized,
      props.preferCloud,
      locale,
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
      className="inline-flex flex-wrap items-center gap-2 text-xs"
      data-testid="chat-runtime-route-badge"
      data-target={plan.target}
      data-billing-mode={plan.billingMode}
    >
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium ${statusTone}`}
        title={plan.errorMessage ?? plan.badgeLabel}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
        <span>{plan.badgeLabel}</span>
      </span>

      {props.onSecurityModeChange ? (
        <div className="inline-flex items-center rounded-full border border-border bg-background p-0.5">
          {(["local-only", "hybrid-ai", "private-ai"] as const).map(mode => {
            const active = props.securityMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => props.onSecurityModeChange?.(mode)}
                className={`rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                  active
                    ? "bg-foreground text-background font-medium"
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
          className="rounded-full border border-destructive/40 bg-background px-2.5 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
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
