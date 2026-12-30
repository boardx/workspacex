"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, Cpu, Loader2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { evaluateEightModelStatusPayload } from "@/lib/eight-model-readiness";
import { useI18n } from "@/lib/i18n/provider";
import { LOCAL_TRIAL_HEADERS } from "@/lib/local-model-probe";
import { LOCAL_MODEL_LAB_SPECS, type LocalModelLabSpec } from "@/lib/local-model-lab-specs";
import {
  fetchCoreModelsStatus, getDrawingRuntimeReady, isCloudWebRuntime, type CoreModelsStatusPayload,
} from "@/lib/model-routing-policy";
import { ModelInteractivePlayground } from "./model-interactive-playground";

function trialOptions(status: CoreModelsStatusPayload) {
  const { voice } = status;
  const ready = evaluateEightModelStatusPayload(status);
  const available: LocalModelLabSpec[] = [];
  const previews: string[] = [];
  const unavailable: string[] = [];
  for (const spec of LOCAL_MODEL_LAB_SPECS) {
    const entry = ready.items.find(item => item.modelId === spec.id);
    const kind = spec.visualKind;
    if (entry?.health !== "ready") {
      if (entry?.health === "failed" || ((kind === "llm" || kind === "embedding") && status.ollama_running === false)) {
        unavailable.push(spec.name);
      }
      continue;
    }
    if (kind === "depth" || kind === "u2netp") {
      previews.push(spec.name);
    } else if (entry.matchedSourceId !== spec.id
      || (kind === "flux2" && getDrawingRuntimeReady(status) === false)
      || (kind === "stt" && (voice?.sttReady === false || (voice?.sttEngine && voice.sttEngine !== spec.id)))
      || (kind === "tts" && (voice?.ttsReady === false || (voice?.ttsEngine && voice.ttsEngine !== spec.id)))) {
      unavailable.push(spec.name);
    } else {
      available.push(spec);
    }
  }
  return { available, previews, unavailable };
}

export default function LocalModelTrialDialog({ onClose, onManage, returnFocus }: {
  returnFocus: () => void;
  onClose: () => void;
  onManage: () => void;
}) {
  const { t } = useI18n();
  const title = React.useRef<HTMLHeadingElement>(null);
  const [options, setOptions] = React.useState<ReturnType<typeof trialOptions> | null>();
  const [modelId, setModelId] = React.useState("");
  const [refresh, setRefresh] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [blocked, setBlocked] = React.useState(false);
  const selected = options?.available.find(model => model.id === modelId) ?? options?.available[0];

  React.useEffect(() => {
    if (isCloudWebRuntime()) {
      setOptions(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let active = true;
    void fetchCoreModelsStatus({
      fetchImpl: async (url, init) => {
        const response = await fetch(url, {
          ...init, headers: LOCAL_TRIAL_HEADERS, signal: controller.signal, redirect: "error", cache: "no-store",
        });
        if (active && response.status === 403) setBlocked(true);
        return response;
      },
    }).then(status => {
      if (active) setOptions(status && status.ok !== false ? trialOptions(status) : null);
    }).catch(() => {
      if (active) setOptions(null);
    }).finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [refresh]);

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent
        className="max-h-[min(90dvh,48rem)] max-w-xl gap-0 overflow-hidden p-0"
        data-testid="local-model-trial-dialog"
        onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus(); }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (document.activeElement === document.body) returnFocus();
        }}
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-border-subtle py-5 pl-6 pr-12 [@media(max-height:500px)]:py-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-card bg-accent text-accent-foreground">
            <Cpu className="size-5" aria-hidden />
          </span>
          <div className="space-y-1">
            <DialogTitle ref={title} tabIndex={-1} className="focus-visible:ring-0 focus-visible:ring-offset-0">{t("shell.modelTrial.title")}</DialogTitle>
            <DialogDescription className="[@media(max-height:500px)]:sr-only">{t("shell.modelTrial.hint")}</DialogDescription>
          </div>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-6 py-5 [@media(max-height:500px)]:space-y-2 [@media(max-height:500px)]:py-2">
          {options === undefined ? (
            <p role="status" className="flex items-center gap-2 text-13 text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" />{t("shell.modelTrial.check")}
            </p>
          ) : !options ? (
            <p role="alert" className="text-13 text-destructive">{t(blocked ? "shell.modelTrial.blocked" : "shell.modelTrial.offline")}</p>
          ) : selected ? (
            <>
              <label className="block space-y-2 text-13 font-medium">
                <span className="flex items-center justify-between">
                  {t("shell.modelTrial.model")}
                  <span aria-hidden className="text-12 font-normal text-muted-foreground">{t("shell.modelTrial.installed")}</span>
                </span>
                <select
                  className="h-10 w-full truncate rounded-control border border-border bg-card px-3 text-14 focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={t("shell.modelTrial.model")}
                  value={selected.id}
                  disabled={busy}
                  onChange={event => setModelId(event.target.value)}
                >
                  {options.available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <ModelInteractivePlayground key={selected.id} spec={selected} installed onTrialBusy={setBusy} />
            </>
          ) : (
            <div role="status" className="space-y-1 py-3 text-center">
              <p className="text-14 font-medium">{t("shell.modelTrial.empty")}</p>
              {!options.unavailable.length && <p className="text-13 text-muted-foreground">{t("shell.modelTrial.install")}</p>}
            </div>
          )}
          {options && options.unavailable.length > 0 && (
            <p className="text-12 text-muted-foreground">{t("shell.modelTrial.unavailable")} {options.unavailable.join(", ")}</p>
          )}
          {options && options.previews.length > 0 && (
            <p className="text-12 text-muted-foreground">{options.previews.join(", ")} · {t("shell.modelTrial.previews")}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border-subtle bg-panel px-4 py-3 [@media(max-height:500px)]:py-2">
          <Button type="button" variant="ghost" size="sm" disabled={busy || options === undefined}
            onClick={() => { setBlocked(false); setOptions(undefined); setRefresh(prev => prev + 1); }}>
            <RefreshCw aria-hidden className="size-3.5" />{t("shell.modelTrial.refresh")}
          </Button>
          <Button type="button" className="ml-auto" variant="outline" size="sm" disabled={busy} onClick={onManage}>
            <SlidersHorizontal aria-hidden className="size-3.5" />{t("shell.modelManager.menu")}
          </Button>
          {busy ? (
            <Button disabled variant="ghost" size="sm">{t("shell.modelTrial.lab")}<ArrowUpRight aria-hidden className="size-3.5" /></Button>
          ) : (
            <Button asChild variant="ghost" size="sm">
              <Link href="/model-labs" onClick={onClose}>{t("shell.modelTrial.lab")}<ArrowUpRight aria-hidden className="size-3.5" /></Link>
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
