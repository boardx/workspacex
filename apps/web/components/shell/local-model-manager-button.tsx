"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { ModelRoutingPolicyPanel } from "./model-routing-policy-panel";
import {
  MODEL_POLICY_PRESETS,
  loadModelRoutingPolicy,
  isCloudWebRuntime,
  readCachedModelRoutingPolicy,
  subscribeModelPolicyChange,
  type ModelRoutingPolicy,
} from "@/lib/model-routing-policy";

export interface LocalModelManagerButtonProps {
  readonly initialTab?: "policy" | "models";
  readonly label?: string;
}

export function LocalModelManagerButton({
  initialTab = "models",
  label,
}: LocalModelManagerButtonProps = {}): React.ReactElement {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [policy, setPolicy] = React.useState<ModelRoutingPolicy>(() =>
    readCachedModelRoutingPolicy(),
  );

  React.useEffect(() => {
    setPolicy(readCachedModelRoutingPolicy());
    const unsubscribe = subscribeModelPolicyChange(setPolicy);
    if (!isCloudWebRuntime()) void loadModelRoutingPolicy();
    return unsubscribe;
  }, []);

  const activePresetMeta = MODEL_POLICY_PRESETS.find((p) => p.id === policy.preset);
  const buttonLabel = label ?? t("shell.modelManager.trigger", { code: activePresetMeta?.code ?? "A" });

  return (
    <>
      <button
        type="button"
        data-testid="local-model-manager-btn"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2 py-0.5 text-11 font-medium text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SlidersHorizontal aria-hidden className="h-3 w-3 text-primary" />
        {buttonLabel}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("shell.modelManager.dialogAria")}
          data-testid="local-model-manager-dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-container border border-border bg-card p-5 text-foreground shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-16 font-semibold text-foreground">
                  {t("shell.modelManager.heading")}
                </h2>
                <p className="mt-0.5 text-12 text-muted-foreground">
                  {t("shell.modelManager.subtitle")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button asChild size="xs" variant="outline">
                  <Link href="/settings/models" onClick={() => setOpen(false)}>
                    {t("shell.modelManager.fullPageLink")}
                    <ExternalLink aria-hidden className="ml-1 h-3 w-3" />
                  </Link>
                </Button>
                <button
                  type="button"
                  aria-label={t("shell.modelManager.closeAria")}
                  onClick={() => setOpen(false)}
                  className="rounded-control p-1 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
              <ModelRoutingPolicyPanel
                initialTab={initialTab}
                onPolicySaved={(next) => setPolicy(next)}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
