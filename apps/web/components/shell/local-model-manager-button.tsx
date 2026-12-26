"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import { ModelRoutingPolicyPanel } from "./model-routing-policy-panel";
import {
  MODEL_POLICY_PRESETS,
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
    return subscribeModelPolicyChange(setPolicy);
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
        <LocalModelManagerDialog
          initialTab={initialTab}
          onClose={() => setOpen(false)}
          onPolicySaved={setPolicy}
        />
      )}
    </>
  );
}

export const MODEL_MANAGER_CLOSED = "wsx:model-manager-closed";

export function LocalModelManagerDialog({
  initialTab = "models",
  onClose,
  onPolicySaved,
  priorityIds,
}: {
  initialTab?: "policy" | "models";
  onClose: () => void;
  onPolicySaved?: (policy: ModelRoutingPolicy) => void;
  priorityIds?: readonly string[];
}): React.ReactElement {
  const { t } = useI18n();
  const close = () => {
    onClose();
    window.dispatchEvent(new Event(MODEL_MANAGER_CLOSED));
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent
        hideClose
        aria-label={t("shell.modelManager.dialogAria")}
        data-testid="local-model-manager-dialog"
        className="max-h-[90vh] max-w-3xl overflow-hidden bg-card p-5 text-foreground"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <DialogTitle>{t("shell.modelManager.heading")}</DialogTitle>
            <DialogDescription className="mt-0.5 text-12">{t("shell.modelManager.subtitle")}</DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild size="xs" variant="outline">
              <Link href="/settings/models" onClick={close}>
                {t("shell.modelManager.fullPageLink")}
                <ExternalLink aria-hidden className="ml-1 h-3 w-3" />
              </Link>
            </Button>
            <button
              type="button"
              aria-label={t("shell.modelManager.closeAria")}
              onClick={close}
              className="rounded-control p-1 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          <ModelRoutingPolicyPanel initialTab={initialTab} onPolicySaved={onPolicySaved} priorityIds={priorityIds} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
