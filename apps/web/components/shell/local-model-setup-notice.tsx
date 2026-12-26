"use client";

import * as React from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import {
  fetchCoreModelsStatus,
  getDrawingRuntimeReady,
  LOCAL_ONLY_MODEL_IDS,
  MULTIMODAL_MODEL_CATALOG,
  type CoreModelsStatusPayload,
} from "@/lib/model-routing-policy";
import { LocalModelManagerDialog, MODEL_MANAGER_CLOSED } from "./local-model-manager-button";

const DISMISSED_KEY = "wsx.model-setup.dismissed";

// The local toolkit is available across presets. Only show optional extras when a download was started.
function pendingModels(status: CoreModelsStatusPayload | null) {
  if (!status?.ok || status.isolated_mode || !Array.isArray(status.catalog)) return [];
  return MULTIMODAL_MODEL_CATALOG.flatMap(item => {
    const entry = status.catalog?.find(model => model.id === item.id);
    if (!entry) return [];
    const pull = status.pulls?.[item.id];
    const phase = pull?.status ?? entry.status;
    const active = phase === "downloading" || phase === "paused" || phase === "error";
    if (!LOCAL_ONLY_MODEL_IDS.has(item.id) && !active) return [];
    const installed = entry.installed ?? entry.ready ?? (entry.status === "installed");
    const runtimeMissing = installed && item.runtimeId === "stable-diffusion-cpp" && getDrawingRuntimeReady(status) === false;
    if (installed && !runtimeMissing) return [];
    const percent = active ? pull?.percent ?? entry.percent : undefined;
    return [{ id: item.id, name: item.displayName, runtimeMissing, phase, percent }];
  });
}

export function LocalModelSetupNotice(): React.ReactElement | null {
  const { t } = useI18n();
  const [pending, setPending] = React.useState<ReturnType<typeof pendingModels>>([]);
  const [priorityIds, setPriorityIds] = React.useState<string[] | null>(null);
  const [dismissed, setDismissed] = React.useState(false);

  React.useEffect(() => {
    if (dismissed || priorityIds) return;
    try { if (sessionStorage.getItem(DISMISSED_KEY)) return; } catch { /* Storage can be disabled. */ }
    let timer: number | undefined;
    let revision = 0;
    const refresh = async () => {
      window.clearTimeout(timer);
      const current = ++revision;
      if (document.visibilityState === "hidden") return;
      const status = await fetchCoreModelsStatus();
      if (current !== revision) return;
      const next = pendingModels(status);
      setPending(next);
      if (next.some(item => item.phase === "downloading")) timer = window.setTimeout(refresh, 5000);
    };
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener(MODEL_MANAGER_CLOSED, refresh);
    return () => {
      ++revision;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener(MODEL_MANAGER_CLOSED, refresh);
    };
  }, [dismissed, priorityIds]);

  if (dismissed || !pending.length) return null;
  return (
    <div data-testid="model-setup-notice" className="flex shrink-0 items-center gap-2 border-b border-warning-tint-foreground/20 bg-warning-tint px-3 py-2 text-12 text-warning-tint-foreground">
      <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <strong>{t("shell.modelManager.pending")}</strong>
        <ul className="flex flex-wrap gap-x-3">
          {pending.map(item => (
            <li key={item.id}>
              {item.name}
              {item.runtimeMissing && ` · ${t("shell.modelManager.runtime")}`}
              {typeof item.percent === "number" && ` ${Math.round(item.percent)}%`}
              {item.phase === "paused" && t("shell.modelPolicy.card.pausedSuffix")}
              {item.phase === "error" && t("shell.modelPolicy.card.errorSuffix")}
            </li>
          ))}
        </ul>
      </div>
      <Button size="xs" aria-haspopup="dialog" onClick={() => setPriorityIds(pending.map(item => item.id))}>
        {t("shell.modelManager.review")}
      </Button>
      <Button size="xs" variant="ghost" aria-label={t("shell.modelManager.dismiss")} onClick={() => {
        setDismissed(true);
        try { sessionStorage.setItem(DISMISSED_KEY, "1"); } catch { /* Dismiss for this view. */ }
      }}>
        <X aria-hidden className="h-4 w-4" />
      </Button>
      {priorityIds && <LocalModelManagerDialog priorityIds={priorityIds} onClose={() => setPriorityIds(null)} />}
    </div>
  );
}
