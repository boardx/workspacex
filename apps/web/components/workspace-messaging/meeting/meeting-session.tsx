"use client";

import * as React from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import type { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { MeetingTaskProvider } from "./meeting-task-provider";

type Live = {
  call: MeetingCall;
  client: WorkspaceYjsClient;
  mirror: boolean;
  release: () => void;
};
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
  live?: Live;
  outcome?: Outcome;
};

// Only the in-progress call crosses route boundaries. Opening the lobby, viewing
// history or visiting another module doesn't create a socket or load the stage.
export function MeetingSessionProvider({ children }: { children: React.ReactNode }) {
  const session = useOptionalSession()?.session;
  const token = session?.sessionToken;
  const owner = JSON.stringify([session?.userId, session?.currentOrgId]);
  const current = React.useRef<Live>();
  const onShared = React.useRef<MeetingWindowProps["shared"]>();
  const [overlay, show] = React.useState<Overlay>();
  const [mini, minimize] = React.useState(false);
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
  }, [close, token, owner]);

  const attach = React.useCallback(({ token: requested, Window, create }: Attachment) => {
    if (!token || requested !== token || current.current) return false;
    const live = create((report, reason) => {
      if (current.current !== live) return;
      current.current = undefined;
      live.release();
      show(report || reason ? { Window, token, owner, outcome: { report, reason } } : undefined);
    });
    current.current = live;
    minimize(false);
    show({ Window, owner, token, live });
    return true;
  }, [token, owner]);

  const visible = overlay?.owner === owner && overlay.token === token ? overlay : undefined;
  const roomId = visible?.live?.call.snapshot().session.roomId ?? null;
  const value = React.useMemo(() => ({ roomId, attach, onShared, resume: () => minimize(false) }), [roomId, attach]);
  return (
    <Context.Provider value={value}>
      {children}
      {visible && (
        <MeetingTaskProvider key={owner}>
          <visible.Window
            selfId={session?.userId ?? ""}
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
