"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft, ArrowUpRight, AudioLines, CheckCircle2, CircleAlert, Cpu, ImageIcon,
  Layers3, Loader2, MessageSquareText, Mic, RefreshCw, ScanText, Scissors,
  ShieldCheck, SlidersHorizontal, Waypoints,
} from "lucide-react";
import { LocalModelManagerDialog } from "@/components/shell/local-model-manager-button";
import { ModelInteractivePlayground } from "@/components/models/model-interactive-playground";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useIsLocalEdition } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import { LOCAL_TRIAL_HEADERS } from "@/lib/local-model-probe";
import { localTrialModels, type TrialModel } from "@/lib/local-trial-models";
import { fetchCoreModelsStatus, isCloudWebRuntime } from "@/lib/model-routing-policy";
import { cn } from "@/lib/utils";

const icons = {
  llm: MessageSquareText, embedding: Waypoints, flux2: ImageIcon, stt: Mic,
  tts: AudioLines, ocr: ScanText, u2netp: Scissors, depth: Layers3,
};

function useInventory(local: boolean, revision: number) {
  const [inventory, setInventory] = React.useState<TrialModel[] | "offline" | "blocked" | null>(null);
  React.useEffect(() => {
    if (!local || isCloudWebRuntime()) return;
    setInventory(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let active = true;
    let blocked = false;
    void fetchCoreModelsStatus({
      fetchImpl: async (url, init) => {
        const response = await fetch(url, {
          ...init, headers: LOCAL_TRIAL_HEADERS, signal: controller.signal, redirect: "error", cache: "no-store",
        });
        blocked = response.status === 403;
        return response;
      },
    }).then(status => {
      if (active) setInventory(status && status.ok !== false ? localTrialModels(status) : blocked ? "blocked" : "offline");
    }).catch(() => {
      if (active) setInventory("offline");
    }).finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [local, revision]);
  return inventory;
}

export default function LocalModelTrialPage() {
  const { t } = useI18n();
  const local = useIsLocalEdition();
  const [revision, setRevision] = React.useState(0);
  const [managing, setManaging] = React.useState(false);
  const [modelId, setModelId] = React.useState("");
  const [customKinds, setCustomKinds] = React.useState(new Map<string, "llm" | "embedding">());
  const [busy, setBusy] = React.useState(false);
  const [results, setResults] = React.useState(new Map<string, boolean>());
  const inventory = useInventory(local, revision);
  const models = Array.isArray(inventory) ? inventory.map(model =>
    model.customOllama ? { ...model, visualKind: customKinds.get(model.id) ?? model.visualKind } : model) : [];
  const ready = models.filter(model => model.state === "ready");
  const selected = models.find(model => model.id === modelId) ?? ready[0] ?? models[0];
  const updateResult = React.useCallback((id: string, passed: boolean) => {
    setResults(previous => new Map(previous).set(id, passed));
  }, []);
  const refresh = () => {
    setRevision(value => value + 1);
    setResults(new Map());
  };

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-card text-foreground" data-testid="local-model-trial-page">
      <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-border-subtle bg-card px-4 sm:px-6">
        <Button asChild variant="ghost" size="icon">
          <Link href="/chat" aria-label={t("shell.modelTrial.back")} onClick={event => {
            if (window.history.length > 1 && !event.metaKey && !event.ctrlKey) {
              event.preventDefault();
              window.history.back();
            }
          }}><ArrowLeft aria-hidden className="size-4" /></Link>
        </Button>
        <h1 className="text-16 font-semibold">{t("shell.modelTrial.title")}</h1>
        {local && <>
          <span className="hidden items-center gap-1.5 border-l border-border pl-4 text-12 text-muted-foreground sm:flex">
            <ShieldCheck className="size-4 text-success" aria-hidden />{t("shell.modelTrial.device")}
          </span>
          <Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label={t("shell.modelTrial.refresh")}
            title={t("shell.modelTrial.refresh")} disabled={busy || inventory === null} onClick={refresh}>
            <RefreshCw className="size-4" aria-hidden />
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setManaging(true)}
            aria-label={t("shell.modelManager.menu")} className="px-2 sm:px-3">
            <SlidersHorizontal className="size-4" aria-hidden /><span className="hidden sm:inline">{t("shell.modelManager.menu")}</span>
          </Button>
        </>}
      </header>

      {!local || typeof inventory === "string" ? (
        <p className="m-auto max-w-lg p-6 text-14" role="alert">{t(inventory === "blocked" ? "shell.modelTrial.blocked" : "shell.modelTrial.offline")}</p>
      ) : !selected ? (
        <p className="m-auto flex items-center gap-2 text-14 text-muted-foreground" role="status">
          <Loader2 aria-hidden className="size-4 animate-spin" />{t("shell.modelTrial.check")}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside className="hidden w-72 shrink-0 flex-col border-r border-border-subtle bg-panel md:flex lg:w-80">
            <div className="flex items-center justify-between px-6 pb-3 pt-6 text-13 font-medium">
              {t("shell.modelTrial.model")}
              <span className="text-12 font-normal tabular-nums text-muted-foreground">{t("shell.modelTrial.ready")} {ready.length} / {models.length}</span>
            </div>
            <nav aria-label={t("shell.modelTrial.select")} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3">
              {models.map(item => {
                const Icon = icons[item.visualKind];
                const current = item.id === selected.id;
                const passed = results.get(item.id);
                const label = t(`shell.modelTrial.${passed === undefined ? item.state : passed ? "tested" : "notPassed"}`);
                return (
                  <Button variant="ghost" key={item.id} type="button" aria-current={current ? "true" : undefined} disabled={busy}
                    onClick={() => setModelId(item.id)} data-testid={`trial-model-${item.id}`}
                    className={cn("flex h-auto w-full items-center gap-3 whitespace-normal rounded-control px-3 py-2.5 text-left font-normal transition-colors focus-visible:ring-inset disabled:bg-transparent disabled:text-foreground",
                      current ? "bg-accent text-accent-foreground hover:bg-accent disabled:bg-accent" : "text-foreground hover:bg-muted")}>
                    <Icon aria-hidden className={cn("size-4 shrink-0", !current && "text-muted-foreground")} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-13 font-medium" title={item.name}>{item.name}</span>
                      <span className="mt-0.5 block text-12 text-muted-foreground">
                        {t(`shell.modelTrial.kind.${item.visualKind}`)}
                        {item.state !== "ready" && <span aria-hidden> · {label}</span>}
                      </span>
                    </span>
                    <span title={label} className="flex shrink-0">
                      <span className="sr-only">{label}</span>
                      {current && busy ? <Loader2 aria-hidden className="size-4 animate-spin" />
                        : passed ? <CheckCircle2 aria-hidden className="size-4 text-success" />
                        : passed === false ? <CircleAlert aria-hidden className="size-4 text-destructive" />
                        : <span className={cn("mx-1 size-2 rounded-full", item.state === "ready" ? "bg-success" : "border border-muted-foreground")} />}
                    </span>
                  </Button>
                );
              })}
            </nav>
            <Link href="/model-labs" className="flex items-center gap-2 border-t border-border-subtle px-6 py-4 text-13 text-muted-foreground transition-colors hover:text-foreground">
              <Cpu aria-hidden className="size-4" />{t("shell.modelTrial.lab")}<ArrowUpRight className="ml-auto size-4" aria-hidden />
            </Link>
          </aside>
          <div className="shrink-0 border-b border-border-subtle bg-panel p-4 md:hidden">
            <Select className="h-10 w-full text-14" aria-label={t("shell.modelTrial.model")}
              value={selected.id} disabled={busy} onValueChange={setModelId}
              options={models.map(item => ({
                value: item.id, label: `${item.name} · ${t(`shell.modelTrial.${item.state}`)}`,
              }))} />
          </div>
          <section key={selected.id} className="min-w-0 flex-1 overflow-y-auto" aria-labelledby="trial-model-title">
            <div className="mx-auto w-full max-w-4xl px-5 py-6 sm:px-10 lg:py-10">
              <div className="mb-6">
                <div className="mb-2 flex items-center gap-3 text-13 text-muted-foreground">
                  {selected.customOllama ? (
                    <Select aria-label={t("shell.modelTrial.capability")} disabled={busy}
                      className="min-w-28 text-foreground" value={selected.visualKind}
                      options={[
                        { value: "llm", label: t("shell.modelTrial.kind.llm") },
                        { value: "embedding", label: t("shell.modelTrial.kind.embedding") },
                      ]}
                      onValueChange={value => {
                        const kind = value === "embedding" ? "embedding" : "llm";
                        setCustomKinds(previous => new Map(previous).set(selected.id, kind));
                        setResults(previous => { const next = new Map(previous); next.delete(selected.id); return next; });
                      }} />
                  ) : t(`shell.modelTrial.kind.${selected.visualKind}`)}
                  <span className="h-3 border-l border-border" />
                  <span className={cn("flex items-center gap-1.5", selected.state === "ready" && "text-success")}>
                    <span className="size-1.5 rounded-full bg-current" />{t(`shell.modelTrial.${selected.state}`)}
                  </span>
                </div>
                <h2 id="trial-model-title" className="break-words text-24 font-semibold tracking-tight">{selected.name}</h2>
              </div>
              {selected.state === "ready" ? (
                <ModelInteractivePlayground key={selected.visualKind} spec={selected} installed onTrialBusy={setBusy} onTrialResult={updateResult} />
              ) : (
                <div className="space-y-2 rounded-card border border-border-subtle bg-panel p-6 text-14 text-muted-foreground">
                  {!ready.length && <p className="font-medium text-foreground">{t("shell.modelTrial.empty")}</p>}
                  <p>{t(selected.state === "missing" ? "shell.modelTrial.install"
                    : selected.state === "isolated" ? "shell.modelTrial.dictationBlocked"
                    : selected.state === "verifying" || selected.state === "downloading" ? "shell.modelTrial.waitForModel" : "shell.modelTrial.needsRuntime")}</p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      {local && managing && <LocalModelManagerDialog onClose={() => { setManaging(false); refresh(); }} />}
    </main>
  );
}
