"use client";

import * as React from "react";
import {
  acquireWorkspaceYjsClient,
  type LivePresenceEntry,
  type WorkspaceMessagingEvent,
  type WorkspaceYjsClient,
  type YjsConnectionState,
} from "./yjs-client";
import type { PreviewBoardObject } from "@/components/whiteboard/fabric-preview/board-fabric-surface";

const EMPTY_PRESENCE: ReadonlyMap<string, LivePresenceEntry> = new Map();

export function useWorkspaceYjs(sessionToken: string | null | undefined) {
  const [client, setClient] = React.useState<WorkspaceYjsClient | null>(null);
  const [connectionState, setConnectionState] = React.useState<YjsConnectionState>("offline");
  const [presenceMap, setPresenceMap] = React.useState<ReadonlyMap<string, LivePresenceEntry>>(EMPTY_PRESENCE);

  React.useEffect(() => {
    if (!sessionToken) {
      setClient(null);
      setConnectionState("offline");
      setPresenceMap(EMPTY_PRESENCE);
      return;
    }
    const { client: shared, release } = acquireWorkspaceYjsClient(sessionToken);
    setClient(shared);
    setConnectionState(shared.connectionState);
    setPresenceMap(new Map(shared.presence));
    const offState = shared.onState(setConnectionState);
    const offPresence = shared.onPresence(setPresenceMap);
    return () => {
      offState();
      offPresence();
      release();
    };
  }, [sessionToken]);

  return { client, connectionState, presenceMap };
}

export function useWorkspaceYjsEvent(
  client: WorkspaceYjsClient | null,
  handler: (event: WorkspaceMessagingEvent) => void,
): void {
  const handlerRef = React.useRef(handler);
  handlerRef.current = handler;

  React.useEffect(() => {
    if (!client) return;
    return client.onEvent((event) => handlerRef.current(event));
  }, [client]);
}

export function useRoomTypingIndicators(
  client: WorkspaceYjsClient | null,
  roomId: string | null,
  selfUserId: string | null,
): string[] {
  const [typers, setTypers] = React.useState<Record<string, { displayName: string; expiresAt: number }>>({});

  React.useEffect(() => {
    setTypers({});
  }, [roomId]);

  useWorkspaceYjsEvent(client, (event) => {
    if (event.type !== "typing" || event.roomId !== roomId || event.userId === selfUserId) return;
    setTypers((prev) => {
      const next = { ...prev };
      if (!event.isTyping) {
        delete next[event.userId];
      } else {
        next[event.userId] = { displayName: event.displayName, expiresAt: Date.now() + 6_000 };
      }
      return next;
    });
  });

  React.useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypers((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [id, entry] of Object.entries(prev)) {
          if (entry.expiresAt > now) next[id] = entry;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1_500);
    return () => clearInterval(timer);
  }, []);

  return React.useMemo(() => Object.values(typers).map((t) => t.displayName), [typers]);
}

/**
 * Y.Text-backed collaborative meeting notes synced across everyone in a huddle.
 */
export function useYjsSharedNotes(client: WorkspaceYjsClient | null, roomId: string | null) {
  const [text, setText] = React.useState("");

  React.useEffect(() => {
    if (!client || !roomId) {
      setText("");
      return;
    }
    const doc = client.getDoc(`huddle-notes:${roomId}`);
    const yText = doc.getText("notes");
    setText(yText.toString());
    const observer = () => setText(yText.toString());
    yText.observe(observer);
    return () => yText.unobserve(observer);
  }, [client, roomId]);

  const updateText = React.useCallback(
    (nextValue: string) => {
      setText(nextValue);
      if (!client || !roomId) return;
      const doc = client.getDoc(`huddle-notes:${roomId}`);
      const yText = doc.getText("notes");
      if (yText.toString() === nextValue) return;
      doc.transact(() => {
        yText.delete(0, yText.length);
        yText.insert(0, nextValue);
      }, "local");
    },
    [client, roomId],
  );

  return { text, updateText };
}

const DEFAULT_BOARD_OBJECTS: readonly PreviewBoardObject[] = [
  { id: "huddle-sticky-1", kind: "sticky", label: "今日议程与关键决策", x: 80, y: 90, width: 190, height: 140, fill: "#F8D76E" },
  { id: "huddle-sticky-2", kind: "sticky", label: "待办行动项（负责人 + 截止日）", x: 310, y: 105, width: 200, height: 140, fill: "#BBDDF8" },
  { id: "huddle-sticky-3", kind: "sticky", label: "风险与依赖同步", x: 550, y: 95, width: 190, height: 140, fill: "#CDEBD7" },
];

/**
 * Y.Map-backed shared whiteboard objects for the 3D/2D Huddle collaboration room.
 */
export function useYjsHuddleWhiteboard(client: WorkspaceYjsClient | null, roomId: string | null) {
  const [objects, setObjects] = React.useState<readonly PreviewBoardObject[]>(DEFAULT_BOARD_OBJECTS);

  React.useEffect(() => {
    if (!client || !roomId) {
      setObjects(DEFAULT_BOARD_OBJECTS);
      return;
    }
    const doc = client.getDoc(`huddle-board:${roomId}`);
    const yMap = doc.getMap<PreviewBoardObject>("objects");

    const syncFromDoc = () => {
      if (yMap.size === 0) {
        setObjects(DEFAULT_BOARD_OBJECTS);
        return;
      }
      setObjects([...yMap.values()]);
    };

    syncFromDoc();
    yMap.observe(syncFromDoc);
    return () => yMap.unobserve(syncFromDoc);
  }, [client, roomId]);

  const setBoardObjects = React.useCallback(
    (next: readonly PreviewBoardObject[]) => {
      setObjects(next);
      if (!client || !roomId) return;
      const doc = client.getDoc(`huddle-board:${roomId}`);
      const yMap = doc.getMap<PreviewBoardObject>("objects");
      doc.transact(() => {
        const keep = new Set(next.map((item) => item.id));
        for (const key of [...yMap.keys()]) {
          if (!keep.has(key)) yMap.delete(key);
        }
        for (const item of next) {
          yMap.set(item.id, item);
        }
      }, "local");
    },
    [client, roomId],
  );

  return { objects, setBoardObjects };
}
