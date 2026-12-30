"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { getStoredSessionToken } from "@/lib/api-client";
import { useEdition } from "@/lib/edition";
import { isLocalAccountToken } from "@/lib/local-account";
import type { ChannelSummary, DirectRoomSummary, HuddleSession } from "@/lib/workspace-messaging/api";
import type { Load } from "../use-home-work";

export type SpaceActivity = {
  channels: Load<ChannelSummary[]>;
  direct: Load<DirectRoomSummary[]>;
  huddles: Load<HuddleSession[]>;
  enabled: boolean;
  refresh: () => void;
  refreshing: boolean;
  updatedAt: number | null;
};

type Options = {
  orgId: string;
  userId: string;
  team: boolean;
  tasks: boolean;
  onRefresh?: () => void;
};
type Scope = { orgId: string; userId: string; token: string };
type Read<T> = (scope: Scope, signal: AbortSignal) => Promise<T[]>;

// A delayed messaging import or response must not survive a change of account.
function currentToken(scope: Scope, signal: AbortSignal) {
  if (signal.aborted || getStoredSessionToken() !== scope.token) throw new Error("Session changed");
  return scope.token;
}

let messaging: Promise<typeof import("@/lib/workspace-messaging/api")> | undefined;
function messagingApi() {
  return (messaging ??= import("@/lib/workspace-messaging/api").catch((error: unknown) => {
    messaging = undefined;
    throw error;
  }));
}

async function readChannels(scope: Scope, signal: AbortSignal) {
  const { listChannels } = await messagingApi();
  return (await listChannels(currentToken(scope, signal), undefined, signal)).items;
}

async function readDirect(scope: Scope, signal: AbortSignal) {
  const { listDirectRooms } = await messagingApi();
  return (await listDirectRooms(currentToken(scope, signal), signal)).items;
}

async function readHuddles(scope: Scope, signal: AbortSignal) {
  const { listActiveHuddles } = await messagingApi();
  return (await listActiveHuddles(currentToken(scope, signal), signal)).items;
}

type Snapshot<T> = { scope: Scope; value: Load<T[]>; busy: boolean; at: number | null };

// One independent in-flight request per source. Keep the current rows during
// refresh, but never fall back to old rows after a failure or permission change.
function useSource<T>(scope: Scope | null, read: Read<T>) {
  const [state, save] = useState<Snapshot<T>>();
  const reload = useRef<() => void>();
  useEffect(() => {
    if (!scope) {
      save(undefined);
      return;
    }
    let pending: AbortController | undefined;
    async function load(owner: Scope) {
      if (pending || document.hidden) return;
      pending = new AbortController();
      const { signal } = pending;
      save((previous) =>
        previous?.scope === owner
          ? { ...previous, busy: true }
          : { scope: owner, value: { status: "loading" }, busy: true, at: null },
      );
      try {
        await Promise.resolve();
        if (signal.aborted) return;
        const items = await read(owner, signal);
        if (signal.aborted) return;
        currentToken(owner, signal);
        save({ scope: owner, value: { status: "ready", items }, busy: false, at: Date.now() });
      } catch {
        if (!signal.aborted) save({ scope: owner, value: { status: "error" }, busy: false, at: null });
      } finally {
        pending = undefined;
      }
    }
    reload.current = () => void load(scope);
    reload.current();
    return () => {
      reload.current = undefined;
      pending?.abort();
    };
  }, [scope, read]);

  const current = state?.scope === scope ? state : undefined;
  const value: Load<T[]> = current?.value ?? (scope ? { status: "loading" } : { status: "ready", items: [] });
  return { value, reload, busy: current?.busy ?? Boolean(scope), at: current?.at ?? 0 };
}

export function useSpaceActivity({ orgId, userId, team, tasks, onRefresh }: Options): SpaceActivity {
  const context = useOptionalSession();
  const session = context?.session;
  const cloud = useEdition() !== "local";
  const token = session?.sessionToken;
  const allowed =
    cloud &&
    context?.status === "authenticated" &&
    context.identity?.org.id === orgId &&
    session?.currentOrgId === orgId &&
    session?.userId === userId &&
    Boolean(orgId && userId) &&
    orgId !== "guest-local-org" &&
    !!token?.trim() &&
    !isLocalAccountToken(token);
  const scope = useMemo(
    () =>
      allowed && token
        ? { orgId, userId, token, orgRole: context?.identity?.orgRole, projectRole: context?.identity?.projectRole }
        : null,
    [allowed, orgId, userId, token, context?.identity?.orgRole, context?.identity?.projectRole],
  );

  const channels = useSource(team ? scope : null, readChannels);
  const direct = useSource(team ? scope : null, readDirect);
  const huddles = useSource(team ? scope : null, readHuddles);
  const reloadChannels = channels.reload;
  const reloadDirect = direct.reload;
  const reloadHuddles = huddles.reload;
  // A tasks-only homepage still needs the parent’s refresh callback.
  const enabled = !!scope && (team || tasks);
  const afterRefresh = useRef(onRefresh);
  useEffect(() => {
    afterRefresh.current = onRefresh;
  }, [onRefresh]);
  const refresh = useCallback(() => {
    if (!enabled || document.hidden) return;
    reloadChannels.current?.();
    reloadDirect.current?.();
    reloadHuddles.current?.();
    afterRefresh.current?.();
  }, [enabled, reloadChannels, reloadDirect, reloadHuddles]);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, refresh]);

  return {
    channels: channels.value,
    direct: direct.value,
    huddles: huddles.value,
    enabled,
    refresh,
    refreshing: channels.busy || direct.busy || huddles.busy,
    updatedAt: Math.max(channels.at, direct.at, huddles.at) || null,
  };
}
