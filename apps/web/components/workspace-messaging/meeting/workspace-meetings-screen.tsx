"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useOptionalSession } from "@/components/session/session-provider";
import { useEdition } from "@/lib/edition";
import { listActiveHuddles, listChannels, listDirectRooms, type HuddleSession } from "@/lib/workspace-messaging/api";
import { useWorkspaceYjs, useWorkspaceYjsEvent } from "@/lib/workspace-messaging/use-workspace-yjs";
import { MeetingCenter } from "./center";
import { Meetings, type MeetingControls } from "./meetings";

type Room = { roomId: string; name: string };
type Directory = { rooms: Room[]; active: HuddleSession[] };

export function WorkspaceMeetingsScreen() {
  const context = useOptionalSession();
  const session = context?.session;
  const local = useEdition() === "local" || !session || session.sessionToken === "guest-local-offline";
  return (
    <WorkspaceAgenda
      key={local ? "local" : JSON.stringify([session.currentOrgId, session.userId])}
      token={local ? "" : session.sessionToken}
      selfId={session?.userId ?? ""}
      name={context?.identity?.displayName?.trim() || session?.userId || ""}
    />
  );
}

function WorkspaceAgenda({ token, selfId, name }: { token: string; selfId: string; name: string }) {
  const router = useRouter();
  const controls = React.useRef<MeetingControls>(null);
  const { client, connectionState } = useWorkspaceYjs(token || null);
  const [currentRoom, setRoom] = React.useState<string | null>(null);
  const [directory, setDirectory] = React.useState<Directory>({ rooms: [], active: [] });
  const [liveStatus, setLiveStatus] = React.useState<"loading" | "ready" | "failed">("loading");
  const [failed, setFailed] = React.useState(false);
  const [refreshKey, refresh] = React.useReducer((n: number) => n + 1, 0);

  React.useEffect(() => {
    if (currentRoom && client) return client.subscribeRoom(currentRoom);
  }, [currentRoom, client]);

  // Refresh both the agenda and membership scope when a background tab returns.
  React.useEffect(() => {
    if (!token) return;
    const reload = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(reload, 60_000);
    document.addEventListener("visibilitychange", reload);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [token]);

  React.useEffect(() => {
    if (!token) return;
    const request = new AbortController();
    const signal = request.signal;
    // A slow channel directory must not prevent a meeting-number lookup.
    setLiveStatus("loading");
    void listActiveHuddles(token, signal).then(({ items }) => {
      if (signal.aborted) return;
      setDirectory((before) => ({ ...before, active: items }));
      setLiveStatus("ready");
    }).catch(() => {
      if (signal.aborted) return;
      setDirectory((before) => ({ ...before, active: [] }));
      setLiveStatus("failed");
    });
    void Promise.all([
      listChannels(token, {}, signal),
      listDirectRooms(token, signal),
    ]).then(([channels, direct]) => {
      if (signal.aborted) return;
      setDirectory((before) => ({
        ...before,
        rooms: [
          ...channels.items.filter((r) => r.isMember && !r.archived)
            .map((r) => ({ roomId: r.roomId, name: "#" + r.name + "（" + r.memberCount + " 人）" })),
          ...direct.items.map((r) => ({ roomId: r.roomId, name: r.peer.displayName })),
        ],
      }));
      setFailed(false);
    }).catch(() => {
      if (signal.aborted) return;
      setDirectory((before) => ({ ...before, rooms: [] }));
      setFailed(true);
    });
    return () => request.abort();
  }, [token, refreshKey, connectionState]);

  useWorkspaceYjsEvent(client, (event) => {
    if (event.type !== "huddle-updated") return;
    const next = event.huddle;
    const previous = directory.active.find((h) => h.roomId === event.roomId);
    // Only invalidate bookings/history on lifecycle changes, not on every speaker change.
    if (previous?.huddleId !== next?.huddleId) refresh();
    setDirectory((before) => {
      const remaining = before.active.filter((h) => h.roomId !== event.roomId);
      return { ...before, active: next?.active ? [...remaining, next] : remaining };
    });
  });

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
      {(failed || liveStatus === "failed") && (
        <div role="alert" className="flex items-center justify-center gap-3 bg-muted p-2 text-sm">
          {liveStatus === "failed" ? "未能加载进行中的会议。" : "未能加载会话列表。"}
          <button type="button" className="underline" onClick={refresh} data-testid="retry-meeting-rooms">重试</button>
        </div>
      )}
      <MeetingCenter
        token={token}
        selfId={selfId}
        local={!token}
        rooms={directory.rooms}
        active={directory.active}
        liveStatus={liveStatus}
        refreshKey={refreshKey}
        refreshRooms={refresh}
        currentRoom={currentRoom}
        resume={() => controls.current?.resume()}
        open={(intent) => controls.current?.open({
          ...intent,
          codeId: directory.active.find((a) => a.huddleId === intent.expectedId)?.planId,
          roomName: directory.rooms.find((r) => r.roomId === intent.roomId)?.name,
        })}
        report={(id) => controls.current?.report(id)}
      />
      <Meetings
        ref={controls}
        token={token}
        selfId={selfId}
        name={name}
        client={client}
        connected={connectionState === "connected"}
        local={!token}
        blocked={false}
        joinSpatial={async (invitation) => {
          const query = new URLSearchParams({ room: invitation.roomId, meeting: invitation.huddleId });
          router.push("/workspace/messages?" + query);
        }}
        onRoom={(room) => {
          setRoom(room);
          refresh();
        }}
        onShared={refresh}
      />
    </div>
  );
}
