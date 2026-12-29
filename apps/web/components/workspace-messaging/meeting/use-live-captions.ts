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

type Peer = LiveCaption & { joinedAt: string; meetingId: string };
const expiryMs = 5000;
const heartbeatMs = 2200;
const captionLimit = 500;

function captionTail(text: string) {
  const tail = text.trim().slice(-captionLimit);
  // The gateway limit counts UTF-16 units. Do not send half of the leading character.
  const first = tail.charCodeAt(0);
  return first >= 0xdc00 && first <= 0xdfff ? tail.slice(1) : tail;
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
  const [peers, setPeers] = React.useState<Peer[]>([]);
  const latest = React.useRef(state);
  latest.current = state;
  React.useEffect(() => {
    // Keep the watermark after clearing a draft so a delayed correction cannot revive it.
    const received = new Map<string, { joinedAt: string; revision: number }>();
    return client.onEvent((e) => {
      if (
        e.type !== "huddle-signal" ||
        e.roomId !== roomId ||
        e.signalType !== "media" ||
        e.payload.meetingId !== huddleId ||
        e.payload.action !== "caption"
      ) return;
      const call = latest.current;
      if (call.closing || call.ended) return;
      const sender = call.session.participants.find((p) => p.userId === e.fromUserId);
      const { text, joinedAt, revision } = e.payload;
      if (
        !sender?.record ||
        sender.userId === selfId ||
        sender.muted ||
        typeof text !== "string" ||
        text.length > captionLimit ||
        (joinedAt !== undefined && joinedAt !== sender.joinedAt)
      ) return;
      // Untagged signals remain readable when another attendee is on an older client.
      if (revision !== undefined) {
        if (typeof revision !== "number" || !Number.isSafeInteger(revision)) return;
        const last = received.get(sender.userId);
        if (last?.joinedAt === sender.joinedAt && revision <= last.revision) return;
        received.set(sender.userId, { joinedAt: sender.joinedAt, revision });
      }
      const words = text.trim();
      const updated = Date.now();
      setPeers((prev) => {
        const same = prev.find((s) => s.userId === sender.userId);
        // An unchanged heartbeat renews expiry without taking the floor from another speaker.
        if (same && words && same.text === words && same.joinedAt === sender.joinedAt &&
            same.meetingId === huddleId) {
          return prev.map((s) => s === same ? { ...s, updated } : s);
        }
        const others = prev.filter((s) => s.userId !== sender.userId);
        if (words) others.push({
          userId: sender.userId, joinedAt: sender.joinedAt, meetingId: huddleId,
          name: sender.displayName, text: words, updated,
        });
        return others;
      });
    });
  }, [client, huddleId, roomId, selfId]);

  const sending = React.useRef(new Map<string, { joinedAt: string; text: string; sentAt: number }>());
  const revision = React.useRef(0);
  const hasDraft = record && media.mic && !closing && !ended && !!interim;
  React.useEffect(() => {
    sending.current.clear();
  }, [client, huddleId, roomId, selfId]);
  React.useEffect(() => {
    function publish() {
      const s = latest.current;
      const text = s.record && s.media.mic && !s.closing && !s.ended ? captionTail(s.interim) : "";
      if (!text && !sending.current.size) return;
      const participants = s.session.participants;
      const joinedAt = participants.find((p) => p.userId === selfId)?.joinedAt;
      const sentAt = Date.now();
      revision.current = Math.max(revision.current + 1, sentAt);
      for (const userId of sending.current.keys()) {
        if (!participants.some((p) => p.userId === userId)) sending.current.delete(userId);
      }
      for (const p of participants) {
        if (p.userId === selfId) continue;
        const last = sending.current.get(p.userId);
        if (!text && !last) continue;
        if (last?.joinedAt === p.joinedAt && last.text === text &&
            sentAt - last.sentAt < heartbeatMs) continue;
        client.sendHuddleSignal(
          roomId,
          "media",
          { meetingId: huddleId, action: "caption", text, joinedAt, revision: revision.current },
          p.userId,
        );
        if (text) sending.current.set(p.userId, { joinedAt: p.joinedAt, text, sentAt });
        else sending.current.delete(p.userId);
      }
    }
    publish();
    if (hasDraft) {
      const timer = setInterval(publish, 550);
      return () => clearInterval(timer);
    }
  }, [hasDraft, client, huddleId, roomId, selfId]);
  const current = React.useMemo(
    () =>
      peers.filter(
        (s) =>
          !ended && !closing && s.meetingId === huddleId && now - s.updated < expiryMs &&
          session.participants.some(
            (p) => p.userId === s.userId && p.joinedAt === s.joinedAt && p.record && !p.muted,
          ),
      ),
    [peers, now, session.participants, huddleId, ended, closing],
  );
  // Do not resurrect a withdrawn hypothesis on a quick unmute or rejoin.
  React.useEffect(() => {
    if (current.length !== peers.length) setPeers((prev) => prev === peers ? current : prev);
  }, [current, peers]);
  return current;
}
