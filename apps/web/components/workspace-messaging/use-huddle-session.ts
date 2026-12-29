"use client";

import * as React from "react";
import type { HuddleSession } from "@/lib/workspace-messaging/api";
import type { WorkspaceYjsClient, YjsConnectionState } from "@/lib/workspace-messaging/yjs-client";

export function useHuddleSession(
  client: Pick<WorkspaceYjsClient, "onState" | "connectionState"> | null,
  leaveRoom: (roomId: string) => Promise<unknown>,
) {
  const [joinedHuddle, setJoinedHuddle] = React.useState<HuddleSession | null>(null);
  const [huddleExpanded, setHuddleExpanded] = React.useState(false);
  const [huddleNotice, setHuddleNotice] = React.useState("");
  const operation = React.useRef(0);
  const joining = React.useRef(false);

  const close = React.useCallback((message: string) => {
    operation.current++;
    joining.current = false;
    setJoinedHuddle(null);
    setHuddleExpanded(false);
    setHuddleNotice(message);
  }, []);

  // The gateway removes membership when the last socket goes away. Reopening
  // a socket does not rejoin the meeting or authorize restarting capture.
  const huddleId = joinedHuddle?.huddleId;
  React.useEffect(() => {
    if (!client) return;
    const check = (state: YjsConnectionState) => {
      if ((huddleId || joining.current) && (state === "offline" || state === "reconnecting")) {
        close("会议连接已中断，音视频已关闭。请在网络恢复后重新加入。");
      }
    };
    check(client.connectionState);
    return client.onState(check);
  }, [client, huddleId, close]);

  const joinHuddle = React.useCallback(async (request: Promise<HuddleSession>) => {
    const ticket = ++operation.current;
    joining.current = true;
    try {
      const session = await request;
      if (ticket !== operation.current) return;
      setHuddleNotice("");
      setJoinedHuddle(session);
      setHuddleExpanded(true);
    } catch {
      if (ticket === operation.current) setHuddleNotice("暂时无法加入会议，请稍后重试。");
    } finally {
      if (ticket === operation.current) joining.current = false;
    }
  }, []);

  async function exitHuddle(roomId: string) {
    // Unmount the stage immediately, even if the HTTP request never settles.
    close("");
    const ticket = operation.current;
    try {
      await leaveRoom(roomId);
    } catch {
      if (ticket === operation.current) setHuddleNotice("音视频已关闭，离会状态暂未同步。");
    }
  }

  return {
    joinedHuddle,
    setJoinedHuddle,
    huddleExpanded,
    setHuddleExpanded,
    joinHuddle,
    exitHuddle,
    huddleNotice,
    setHuddleNotice,
  };
}
