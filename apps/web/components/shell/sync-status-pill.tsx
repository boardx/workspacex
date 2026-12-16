"use client";

import * as React from "react";
import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { listDirtyYDocs } from "@/lib/workspace-messaging/yjs-local-persistence";
import { readPendingOutbox } from "@/lib/workspace-messaging/local-sync-outbox";
import { useI18n } from "@/lib/i18n/provider";

export function SyncStatusPill({
  className,
  onSyncNow,
}: {
  className?: string;
  onSyncNow?: () => Promise<void> | void;
}): React.ReactElement {
  const { t } = useI18n();
  const [online, setOnline] = React.useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [pendingCount, setPendingCount] = React.useState(0);
  const [syncing, setSyncing] = React.useState(false);

  const refreshCounts = React.useCallback(async () => {
    try {
      const dirtyDocs = await listDirtyYDocs();
      const outbox = readPendingOutbox();
      setPendingCount(dirtyDocs.length + outbox.length);
    } catch {
      setPendingCount(readPendingOutbox().length);
    }
  }, []);

  React.useEffect(() => {
    void refreshCounts();
    const timer = window.setInterval(() => void refreshCounts(), 5000);
    const onOnline = () => {
      setOnline(true);
      void refreshCounts();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refreshCounts]);

  const handleClick = async () => {
    if (!online || syncing) return;
    setSyncing(true);
    try {
      await onSyncNow?.();
      await refreshCounts();
    } finally {
      setSyncing(false);
    }
  };

  const label = !online
    ? pendingCount > 0
      ? t("shell.syncPill.offlinePending", { count: pendingCount })
      : t("shell.syncPill.offlineClean")
    : syncing
      ? t("shell.syncPill.syncing")
      : pendingCount > 0
        ? t("shell.syncPill.onlinePending", { count: pendingCount })
        : t("shell.syncPill.synced");

  return (
    <button
      type="button"
      data-testid="local-sync-status-pill"
      data-online={String(online)}
      data-pending={String(pendingCount)}
      onClick={() => void handleClick()}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-11 font-medium transition-colors",
        !online
          ? "border-warning/40 bg-warning/10 text-warning"
          : pendingCount > 0
            ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
            : "border-border bg-panel text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      {!online ? (
        <CloudOff aria-hidden className="h-3 w-3" />
      ) : syncing ? (
        <RefreshCw aria-hidden className="h-3 w-3 animate-spin" />
      ) : (
        <Cloud aria-hidden className="h-3 w-3" />
      )}
      <span>{label}</span>
    </button>
  );
}
