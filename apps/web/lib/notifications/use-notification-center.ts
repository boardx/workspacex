"use client";
import * as React from "react";
import {
  operations,
  NotificationPreferences,
  type Notification,
  type NotificationEmailMode,
  type NotificationKind,
} from "@repo/contracts/notifications";
import { apiRequest } from "@/lib/api-client";
import { acquireWorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { playNotificationChime, showDesktopNotification } from "@/lib/workspace-messaging/audio-cues";
import {
  computeSnoozeUntilIso,
  isClientRealtimeSuppressed,
  type SnoozePreset,
} from "./notification-triage";

const EMPTY: Notification[] = [];
const DEFAULT_PREFS: NotificationPreferences = NotificationPreferences.parse({});

function resolveAuthenticatedToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (trimmed.length === 0 || trimmed === "guest-local-offline" || trimmed === "preview-token") {
    return null;
  }
  return token;
}

export interface LiveNotificationToast {
  id: string;
  kind: string;
  title: string;
  roomId?: string | null;
  huddleId?: string;
}

/**
 * 全局通知中心（contracts/notifications.ts）的前端读端。
 * 服务端是唯一事实源：任何模块 publish 进去的通知（任务、邮件、系统、消息、@提及、好友、Huddle）
 * 都从这一个接口读出来；同时通过共享 Yjs WebSocket 订阅实时推送（零 10s 轮询延迟），
 * 保留低频轮询作为断线兜底，并同步跨端通知策略偏好（DND、定时免打扰、紧急突破、阿里云邮件策略、稍后提醒与收藏）。
 */
export function useNotificationCenter(sessionToken: string | null | undefined, options?: { pollMs?: number }) {
  const activeToken = resolveAuthenticatedToken(sessionToken);
  const pollMs = options?.pollMs ?? 10000;
  const [state, setState] = React.useState<{ token: string; items: Notification[]; unreadCount: number; failed: boolean } | null>(null);
  const [preferences, setPreferences] = React.useState<NotificationPreferences>(DEFAULT_PREFS);
  const [toast, setToast] = React.useState<LiveNotificationToast | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const generation = React.useRef(0);
  const prefsRef = React.useRef(preferences);
  prefsRef.current = preferences;

  React.useEffect(() => {
    if (!activeToken) return;
    const tick = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, [activeToken]);

  const refresh = React.useCallback(async () => {
    if (!activeToken) return;
    const mine = ++generation.current;
    try {
      const result = operations.list.out.parse(
        await apiRequest<unknown>(operations.list.path, { sessionToken: activeToken, signal: AbortSignal.timeout(10000) }),
      );
      if (generation.current === mine) {
        setState({ token: activeToken, items: result.notifications, unreadCount: result.unreadCount, failed: false });
      }
    } catch {
      if (generation.current === mine) {
        setState((previous) => ({
          token: activeToken,
          items: previous?.token === activeToken ? previous.items : EMPTY,
          unreadCount: previous?.token === activeToken ? previous.unreadCount : 0,
          failed: true,
        }));
      }
    }
  }, [activeToken]);

  React.useEffect(() => {
    if (!activeToken) {
      setPreferences(DEFAULT_PREFS);
      return;
    }
    let cancelled = false;
    void apiRequest<unknown>(operations.getPreferences.path, { sessionToken: activeToken, signal: AbortSignal.timeout(8000) })
      .then((res) => {
        if (!cancelled) setPreferences(operations.getPreferences.out.parse(res));
      })
      .catch(() => {
        // Preferences endpoint is optional on older backends/test mocks; fall back to defaults.
      });
    return () => { cancelled = true; };
  }, [activeToken]);

  React.useEffect(() => {
    if (!activeToken) return;
    const counter = generation;
    void refresh();
    const timer = setInterval(() => void refresh(), pollMs);
    const focus = () => void refresh();
    window.addEventListener("focus", focus);

    // Subscribe to Yjs real-time notification pushes when WebSocket is available
    let releaseYjs: (() => void) | null = null;
    let offEvent: (() => void) | null = null;
    if (typeof WebSocket !== "undefined") {
      try {
        const acquired = acquireWorkspaceYjsClient(activeToken);
        releaseYjs = acquired.release;
        offEvent = acquired.client.onEvent((event) => {
          if (event.type !== "notification-pushed") return;
          void refresh();
          const prefs = prefsRef.current;
          const kind = (event.kind as NotificationKind | undefined) ?? "system";
          if (isClientRealtimeSuppressed(prefs, kind, kind === "huddle")) return;
          if (prefs.soundEnabled) {
            const chimeKind =
              event.kind === "mention" ? "mention" : event.kind === "huddle" ? "huddle" : event.kind === "message" ? "message" : "system";
            playNotificationChime(chimeKind);
          }
          if (prefs.desktopEnabled) {
            showDesktopNotification(event.title, "WorkspaceX 新通知");
          }
          if (event.kind === "mention" || event.kind === "huddle" || event.kind === "friend_request") {
            setToast({
              id: event.notificationId ?? `${Date.now()}`,
              kind: event.kind,
              title: event.title,
              roomId: event.roomId ?? null,
              huddleId: event.huddleId,
            });
          }
        });
      } catch {
        // Non-browser / test environments without WS fall back to polling cleanly.
      }
    }

    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", focus);
      offEvent?.();
      releaseYjs?.();
      counter.current++;
    };
  }, [activeToken, pollMs, refresh]);

  const markRead = React.useCallback(async (ids?: string[]) => {
    if (!activeToken) return;
    setBusy(true);
    try {
      operations.markRead.out.parse(
        await apiRequest<unknown>(operations.markRead.path, { method: "POST", body: ids?.length ? { ids } : {}, sessionToken: activeToken }),
      );
      const readAt = new Date().toISOString();
      setState((previous) =>
        previous?.token === activeToken
          ? {
              ...previous,
              items: previous.items.map((item) =>
                item.readAt === null && (!ids || ids.includes(item.id)) ? { ...item, readAt } : item,
              ),
              unreadCount: ids
                ? Math.max(0, previous.unreadCount - previous.items.filter((item) => item.readAt === null && ids.includes(item.id)).length)
                : 0,
              failed: false,
            }
          : previous,
      );
    } catch {
      setState((previous) => (previous?.token === activeToken ? { ...previous, failed: true } : previous));
    } finally {
      setBusy(false);
    }
  }, [activeToken]);

  const updatePreferences = React.useCallback(async (next: NotificationPreferences) => {
    const validated = NotificationPreferences.parse(next);
    setPreferences(validated);
    if (!activeToken) return;
    try {
      const saved = operations.updatePreferences.out.parse(
        await apiRequest<unknown>(operations.updatePreferences.path, {
          method: "PUT",
          body: operations.updatePreferences.in.parse(validated),
          sessionToken: activeToken,
        }),
      );
      setPreferences(saved);
    } catch {
      // keep optimistic state on mocks or transient failures
    }
  }, [activeToken]);

  const snooze = React.useCallback(
    async (ids: readonly string[], preset: SnoozePreset) => {
      const until = computeSnoozeUntilIso(preset);
      const nextMap = { ...prefsRef.current.snoozedUntilById };
      for (const id of ids) nextMap[id] = until;
      setNowMs(Date.now());
      await updatePreferences({ ...prefsRef.current, snoozedUntilById: nextMap });
    },
    [updatePreferences],
  );

  const unsnooze = React.useCallback(
    async (ids: readonly string[]) => {
      const nextMap = { ...prefsRef.current.snoozedUntilById };
      for (const id of ids) delete nextMap[id];
      setNowMs(Date.now());
      await updatePreferences({ ...prefsRef.current, snoozedUntilById: nextMap });
    },
    [updatePreferences],
  );

  const toggleSaved = React.useCallback(
    async (ids: readonly string[]) => {
      const current = new Set(prefsRef.current.savedIds);
      const allSaved = ids.every((id) => current.has(id));
      for (const id of ids) {
        if (allSaved) current.delete(id);
        else current.add(id);
      }
      await updatePreferences({ ...prefsRef.current, savedIds: [...current].slice(0, 200) });
    },
    [updatePreferences],
  );

  const toggleMutedKind = React.useCallback(
    async (kind: NotificationKind) => {
      const current = new Set(prefsRef.current.mutedKinds);
      if (current.has(kind)) current.delete(kind);
      else current.add(kind);
      await updatePreferences({ ...prefsRef.current, mutedKinds: [...current] });
    },
    [updatePreferences],
  );

  const toggleEmailKind = React.useCallback(
    async (kind: NotificationKind) => {
      const current = new Set(prefsRef.current.emailKinds);
      if (current.has(kind)) current.delete(kind);
      else current.add(kind);
      await updatePreferences({ ...prefsRef.current, emailKinds: [...current] });
    },
    [updatePreferences],
  );

  const setEmailMode = React.useCallback(
    async (emailMode: NotificationEmailMode) => {
      await updatePreferences({ ...prefsRef.current, emailMode });
    },
    [updatePreferences],
  );

  const dismissToast = React.useCallback(() => setToast(null), []);

  const visible = state?.token === activeToken && activeToken ? state : null;
  return {
    loading: Boolean(activeToken && !visible),
    items: visible?.items ?? EMPTY,
    unreadCount: visible?.unreadCount ?? 0,
    failed: visible?.failed ?? false,
    busy,
    nowMs,
    preferences,
    toast,
    dismissToast,
    refresh,
    markRead,
    updatePreferences,
    snooze,
    unsnooze,
    toggleSaved,
    toggleMutedKind,
    toggleEmailKind,
    setEmailMode,
  };
}
