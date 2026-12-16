"use client";

import { Cloud, CloudOff, LoaderCircle } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { WhiteboardConnectionState } from "@/lib/whiteboard-provider";

export type BoardSyncPhase = "connecting" | "offline" | "pending" | "synced" | "blocked";
export type BoardSyncVisualState = "connecting" | "syncing" | "offline" | "saved" | "blocked";
export function boardSyncVisualState(state: Pick<WhiteboardConnectionState, "phase" | "pending">): BoardSyncVisualState {
  if (state.phase !== "online") return state.phase;
  return state.pending > 0 ? "syncing" : "saved";
}

/** Detailed transport feedback remains accessible without covering the canvas. */
export function BoardSyncIndicator({ status, readOnly, syncState, syncPhase, syncDetails, onRetry }: { status: string; readOnly: boolean; syncState?: BoardSyncVisualState; syncPhase?: BoardSyncPhase; syncDetails?: string; onRetry?: () => void }) {
  const { t } = useI18n();
  const state = (syncPhase ? syncPhase === "pending" ? "syncing" : syncPhase === "synced" ? "saved" : syncPhase : syncState) ?? (/^(?:已同步(?: · 序列 \d+)?|Synced(?: · Seq \d+)?)$/.test(status) ? "saved" : /连接中断|离线|Disconnected|offline/i.test(status) ? "offline" : "connecting");
  const busy = state === "connecting" || state === "syncing", offline = state === "offline";
  const description = status + (readOnly ? t("wb.sync.readOnlySuffix") : "");
  const icon = offline || state === "blocked" ? <CloudOff aria-hidden className="h-5 w-5 shrink-0" /> : busy ? <LoaderCircle data-testid="board-sync-spinner" aria-hidden className="h-5 w-5 shrink-0 animate-spin motion-safe:animate-spin motion-reduce:animate-none" /> : <Cloud aria-hidden className="h-5 w-5 shrink-0" />;
  return <span data-testid="board-sync-status" data-sync-state={state} data-sync-phase={state === "syncing" ? "pending" : state === "saved" ? "synced" : state} role="status" aria-label={description} title={description + (syncDetails ? ` · ${syncDetails}` : "")} className="flex shrink-0 items-center gap-2 whitespace-nowrap text-13 text-muted-foreground">
    {offline && onRetry ? <button type="button" data-testid="board-retry-sync" aria-label={t("wb.sync.retryAria")} title={t("wb.sync.retryTitle")} onClick={onRetry} className="grid min-h-11 min-w-11 place-items-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{icon}</button> : icon}
    <span className="sr-only">{description}</span>
    {syncDetails ? <span className="sr-only">{syncDetails}</span> : null}
  </span>;
}
