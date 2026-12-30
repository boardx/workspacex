"use client";

import * as React from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { getStoredSessionToken } from "@/lib/api-client";
import { useEdition } from "@/lib/edition";
import { isLocalAccountToken } from "@/lib/local-account";
import { getSnoozedUntil } from "./notification-triage";
import type { useNotificationCenter } from "./use-notification-center";

type Summary = Readonly<{
  unreadCount: number;
  pendingCount: number;
  failed: boolean;
  loading: boolean;
  refresh: () => void;
}>;

type Rail = {
  key: string;
  accepts: (token?: string) => boolean;
  publish: (value: Summary | null) => void;
};

const RailContext = React.createContext<Rail | null>(null);
const SummaryContext = React.createContext<Summary | null>(null);

/** The rail owns the only notification center, including polling, sound and push. */
export function HomeNotificationsProvider({
  children,
  preview = false,
}: {
  children: React.ReactNode;
  preview?: boolean;
}) {
  const context = useOptionalSession();
  const cloud = useEdition() !== "local";
  const { userId, currentOrgId, sessionToken } = context?.session ?? {};
  const identity = context?.identity;
  const enabled =
    !preview &&
    cloud &&
    context?.status === "authenticated" &&
    userId &&
    currentOrgId &&
    currentOrgId !== "guest-local-org" &&
    currentOrgId === identity?.org.id &&
    sessionToken &&
    sessionToken.trim() &&
    !isLocalAccountToken(sessionToken) &&
    sessionToken === getStoredSessionToken();
  const token = enabled ? sessionToken : null;
  // Remount only the rail panel on a scope change, even if the bearer stays the same.
  const key = JSON.stringify([userId, currentOrgId, identity?.orgRole, identity?.projectRole]);
  const [report, setReport] = React.useState<{ owner: Rail; value: Summary } | null>(null);
  const rail = React.useMemo(() => {
    const owner: Rail = {
      key,
      accepts: (candidate) => !!token && candidate === token && token === getStoredSessionToken(),
      publish: (value) => setReport(value ? { owner, value } : null),
    };
    return owner;
  }, [key, token]);

  return (
    <RailContext.Provider value={rail}>
      <SummaryContext.Provider value={report?.owner === rail ? report.value : null}>{children}</SummaryContext.Provider>
    </RailContext.Provider>
  );
}

export function useHomeNotifications(): Summary | null {
  return React.useContext(SummaryContext);
}

export function useHomeNotificationRail() {
  return React.useContext(RailContext);
}

/** Expose counts only. Actionability comes from the server and is limited to the loaded page. */
export function useReportHomeNotifications(center: ReturnType<typeof useNotificationCenter>, token?: string) {
  const rail = useHomeNotificationRail();
  const { unreadCount, items, preferences, nowMs, failed, loading, refresh } = center;
  const pendingCount = React.useMemo(() => {
    if (!rail || failed || loading) return 0;
    return items.filter(
      (item) =>
        item.readAt === null &&
        item.actionable &&
        !preferences.mutedKinds.includes(item.kind) &&
        !getSnoozedUntil([item.id], preferences.snoozedUntilById, nowMs),
    ).length;
  }, [rail, failed, loading, items, preferences, nowMs]);
  React.useEffect(() => {
    if (!rail?.accepts(token)) return;
    let active = true;
    rail.publish({
      unreadCount: failed || loading ? 0 : unreadCount,
      pendingCount,
      failed,
      loading,
      refresh: () => {
        if (active && rail.accepts(token)) void refresh();
      },
    });
    return () => {
      active = false;
      rail.publish(null);
    };
  }, [rail, token, unreadCount, pendingCount, failed, loading, refresh]);
}
