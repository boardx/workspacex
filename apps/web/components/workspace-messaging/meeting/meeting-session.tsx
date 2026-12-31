"use client";

import * as React from "react";
import { isStoredSessionOwner, useOptionalSession } from "@/components/session/session-provider";
import type { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { MeetingTaskProvider } from "./meeting-task-provider";

type Live = {
  call: MeetingCall;
  client: WorkspaceYjsClient;
  mirror: boolean;
  release: () => void;
} & ({ guestToken: string; reconnect?: never } | {
  guestToken?: never;
  reconnect: (token: string, linkedRoomId?: string) => { client: WorkspaceYjsClient; release: () => void };
});
type Outcome = { report?: string; reason?: string };

export type MeetingWindowProps = {
  selfId: string;
  token: string;
  live?: Live;
  outcome?: Outcome;
  mini: boolean;
  minimize: (value: boolean) => void;
  close: () => void;
  shared: (roomId: string) => void;
};

interface Attachment {
  token: string;
  Window: React.ComponentType<MeetingWindowProps>;
  create: (finished: (report?: string, reason?: string) => void) => Live;
}
interface MeetingSession {
  roomId: string | null;
  resume: () => void;
  attach: (request: Attachment) => boolean;
  onShared: React.MutableRefObject<MeetingWindowProps["shared"] | undefined>;
}

const Context = React.createContext<MeetingSession | null>(null);
export const useMeetingSession = () => React.useContext(Context);

type Overlay = Pick<Attachment, "Window" | "token"> & {
  owner: string;
  orgId: string;
  linked?: { orgId: string; roomId: string };
  live?: Live;
  outcome?: Outcome;
};

// Only the in-progress call crosses route boundaries. Opening the lobby, viewing
// history or visiting another module doesn't create a socket or load the stage.
export function MeetingSessionProvider({ children }: { children: React.ReactNode }) {
  const context = useOptionalSession();
  const session = context?.session;
  const token = session?.sessionToken;
  const owner = session?.userId;
  const orgId = session?.currentOrgId ?? "";
  const loading = context?.status === "loading";
  const current = React.useRef<Live>();
  const onShared = React.useRef<MeetingWindowProps["shared"]>();
  const [overlay, show] = React.useState<Overlay>();
  const [mini, minimize] = React.useState(false);
  const sameUserLoading = !!(loading && overlay?.live && (!owner || overlay.owner === owner) &&
    isStoredSessionOwner(overlay.owner));
  const close = React.useCallback(() => {
    const live = current.current;
    current.current = undefined;
    live?.call.abandon();
    live?.release();
    show(undefined);
  }, []);

  React.useEffect(() => {
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [close]);

  // A switch re-authenticates signaling for the same user without replacing
  // the call or its media. A different user or a logout still closes it.
  React.useLayoutEffect(() => {
    if (!overlay) return;
    if (sameUserLoading) {
      // A cross-tab token change can transiently clear the session. Never
      // allow a stalled login transition to hold capture indefinitely.
      const timer = window.setTimeout(close, 30_000);
      return () => window.clearTimeout(timer);
    }
    if (loading || !token || owner !== overlay.owner) return close();
    if (token === overlay.token && orgId === overlay.orgId) return;
    const live = current.current;
    if (!live) return close();
    // An explicit guest seat remains independent of account token rotation
    // and workspace changes. Logout and owner replacement still close it.
    if (!live.reconnect) {
      show({ ...overlay, token, orgId });
      return;
    }
    const linked = overlay.linked?.orgId === orgId ? overlay.linked.roomId : undefined;
    const next = { ...live, ...live.reconnect(token, linked) };
    current.current = next;
    live.release();
    show({ ...overlay, token, orgId, live: next });
  }, [close, loading, orgId, overlay, owner, sameUserLoading, token]);

  const attach = React.useCallback(({ token: requested, Window, create }: Attachment) => {
    if (!token || !owner || loading || requested !== token || current.current) return false;
    const live = create((report, reason) => {
      const active = current.current;
      if (active?.call !== live.call) return;
      current.current = undefined;
      active.release();
      show((before) => before && (report || reason)
        ? { ...before, live: undefined, outcome: { report, reason } } : undefined);
    });
    current.current = live;
    minimize(false);
    const initial = live.call.snapshot().session;
    const linked = initial.standalone || !orgId ? undefined : { orgId, roomId: initial.roomId };
    show({ Window, owner, orgId, linked, token, live });
    return true;
  }, [token, owner, orgId, loading]);

  const visible = (loading ? sameUserLoading : overlay?.owner === owner) ? overlay : undefined;
  // Room membership may change without changing the meeting or login.
  const call = visible?.live?.call;
  const subscribe = React.useCallback((notify: () => void) => call?.subscribe(notify) ?? (() => {}), [call]);
  const roomId = React.useSyncExternalStore(subscribe, () => call?.snapshot().session.roomId ?? null, () => null);
  const value = React.useMemo(() => ({ roomId, attach, onShared, resume: () => minimize(false) }), [roomId, attach]);
  return (
    <Context.Provider value={value}>
      {children}
      {visible && (
        <MeetingTaskProvider key={visible.owner}>
          <visible.Window
            selfId={visible.owner}
            token={visible.token}
            live={visible.live}
            outcome={visible.outcome}
            mini={mini}
            minimize={minimize}
            close={close}
            shared={(room) => onShared.current?.(room)}
          />
        </MeetingTaskProvider>
      )}
    </Context.Provider>
  );
}
