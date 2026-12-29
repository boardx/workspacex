"use client";
import * as React from "react";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import type { CallState } from "@/lib/workspace-messaging/meeting-call";

export interface LiveCaption {
  userId: string;
  name: string;
  text: string;
  updated: number;
}

// Interim hypotheses expire in memory. Only ASR finals enter meeting storage and the report.
export function useLiveCaptions(
  client: WorkspaceYjsClient,
  state: CallState,
  selfId: string,
  now: number,
) {
  const { session, record, media, interim, closing, ended } = state;
  const { roomId, huddleId } = session;
  const [peers, setPeers] = React.useState<(LiveCaption & { joinedAt: string })[]>([]);
  const latest = React.useRef(state);
  latest.current = state;
  React.useEffect(
    () =>
      client.onEvent((e) => {
        if (
          e.type !== "huddle-signal" ||
          e.roomId !== roomId ||
          e.signalType !== "media" ||
          e.payload.meetingId !== huddleId ||
          e.payload.action !== "caption"
        )
          return;
        const sender = latest.current.session.participants.find((p) => p.userId === e.fromUserId);
        const text = e.payload.text;
        if (
          !sender?.record ||
          sender.userId === selfId ||
          sender.muted ||
          typeof text !== "string" ||
          text.length > 500
        ) return;
        setPeers((prev) => {
          const others = prev.filter((s) => s.userId !== e.fromUserId);
          if (text) others.push({
            userId: e.fromUserId,
            joinedAt: sender.joinedAt,
            name: sender.displayName,
            text,
            updated: Date.now(),
          });
          return others;
        });
      }),
    [client, huddleId, roomId, selfId],
  );
  const canSend = record && media.mic && !closing && !ended;
  const sending = React.useRef("");
  const hasDraft = canSend && !!interim;
  React.useEffect(() => {
    function publish() {
      const s = latest.current;
      const text = s.record && s.media.mic && !s.closing && !s.ended ? s.interim.slice(-500) : "";
      if (!text && !sending.current) return;
      sending.current = text;
      for (const p of s.session.participants) {
        if (p.userId !== selfId)
          client.sendHuddleSignal(
            roomId,
            "media",
            { meetingId: huddleId, action: "caption", text },
            p.userId,
          );
      }
    }
    publish();
    if (hasDraft) {
      const timer = setInterval(() => publish(), 550);
      return () => clearInterval(timer);
    }
  }, [hasDraft, client, huddleId, roomId, selfId]);
  const current = React.useMemo(
    () =>
      peers.filter(
        (s) =>
          now - s.updated < 5000 &&
          session.participants.some(
            (p) => p.userId === s.userId && p.joinedAt === s.joinedAt && p.record && !p.muted,
          ),
      ),
    [peers, now, session.participants],
  );
  // Do not resurrect a withdrawn hypothesis on a quick unmute or rejoin, even
  // when the clearing frame was lost or arrived after the membership event.
  React.useEffect(() => {
    if (current.length !== peers.length) setPeers((prev) => prev === peers ? current : prev);
  }, [current, peers]);
  return current;
}
