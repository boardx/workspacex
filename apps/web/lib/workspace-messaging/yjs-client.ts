"use client";

import * as Y from "yjs";
import { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";
import { apiWebSocketUrl } from "@/lib/api-client";

export type YjsConnectionState = "connecting" | "connected" | "reconnecting" | "offline";
export type WorkspaceMessagingEvent = z.infer<typeof C.WorkspaceMessagingEvent>;
export type WorkspaceYjsClientFrame = z.infer<typeof C.WorkspaceYjsClientFrame>;
export type LivePresenceEntry = {
  userId: string;
  displayName: string;
  presence: z.infer<typeof C.WorkspacePresence>;
  statusEmoji?: string | null;
  statusText?: string | null;
  activeRoomId?: string | null;
};

type EventListener = (event: WorkspaceMessagingEvent) => void;
type StateListener = (state: YjsConnectionState) => void;
type PresenceListener = (map: ReadonlyMap<string, LivePresenceEntry>) => void;

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * Shared Yjs + WebSocket client for Workspace Messaging, live presence,
 * realtime notifications, huddle signaling, and 3D room whiteboard/notes sync.
 */
export class WorkspaceYjsClient {
  private ws: WebSocket | null = null;
  private state: YjsConnectionState = "offline";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  private readonly docs = new Map<string, Y.Doc>();
  private readonly docCleanup = new Map<string, () => void>();
  private readonly subscribedRooms = new Map<string, number>();
  private readonly presenceMap = new Map<string, LivePresenceEntry>();

  private readonly eventListeners = new Set<EventListener>();
  private readonly stateListeners = new Set<StateListener>();
  private readonly presenceListeners = new Set<PresenceListener>();

  constructor(private readonly sessionToken: string) {}

  get connectionState(): YjsConnectionState {
    return this.state;
  }

  get presence(): ReadonlyMap<string, LivePresenceEntry> {
    return this.presenceMap;
  }

  connect(): void {
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (typeof WebSocket === "undefined") {
      this.setState("offline");
      return;
    }
    this.setState(this.reconnectAttempt === 0 ? "connecting" : "reconnecting");
    try {
      const url = apiWebSocketUrl(C.WORKSPACE_MESSAGING_YJS_SYNC.path);
      const protocols = [
        C.WORKSPACE_MESSAGING_YJS_SYNC.protocol,
        `${C.WORKSPACE_MESSAGING_YJS_SYNC.bearerSubprotocolPrefix}${this.sessionToken}`,
      ];
      const ws = new WebSocket(url, protocols);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.reconnectAttempt = 0;
        this.setState("connected");
        if (this.subscribedRooms.size > 0) {
          this.sendFrame({ type: "subscribe", roomIds: [...this.subscribedRooms.keys()] });
        }
        this.startPing();
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== "string") return;
        let parsed: WorkspaceMessagingEvent;
        try {
          parsed = C.WorkspaceMessagingEvent.parse(JSON.parse(ev.data));
        } catch {
          return;
        }
        this.handleEvent(parsed);
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.stopPing();
        if (!this.disposed) {
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // onclose will trigger backoff reconnect
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  reconnectNow(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.connect();
  }

  dispose(): void {
    this.disposed = true;
    this.stopPing();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    for (const cleanup of this.docCleanup.values()) cleanup();
    this.docCleanup.clear();
    for (const doc of this.docs.values()) doc.destroy();
    this.docs.clear();
    this.setState("offline");
  }

  getDoc(scope: string): Y.Doc {
    let doc = this.docs.get(scope);
    if (!doc) {
      doc = new Y.Doc();
      const onUpdate = (update: Uint8Array, origin: unknown) => {
        if (origin === "remote") return;
        this.sendFrame({
          type: "yjs-update",
          scope,
          updateBase64: encodeBase64(update),
        });
      };
      doc.on("update", onUpdate);
      this.docs.set(scope, doc);
      this.docCleanup.set(scope, () => doc!.off("update", onUpdate));
    }
    return doc;
  }

  subscribeRoom(roomId: string): () => void {
    // The global call and a mounted message timeline may share a room.
    const refs = this.subscribedRooms.get(roomId) ?? 0;
    this.subscribedRooms.set(roomId, refs + 1);
    if (!refs && this.ws?.readyState === WebSocket.OPEN) {
      this.sendFrame({ type: "subscribe", roomIds: [roomId] });
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = (this.subscribedRooms.get(roomId) ?? 1) - 1;
      if (remaining) {
        this.subscribedRooms.set(roomId, remaining);
        return;
      }
      this.subscribedRooms.delete(roomId);
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.sendFrame({ type: "unsubscribe", roomIds: [roomId] });
      }
    };
  }

  updatePresence(
    presence: "online" | "away" | "busy" | "dnd" | "in_huddle",
    options?: { statusEmoji?: string | null; statusText?: string | null; activeRoomId?: string | null },
  ): void {
    this.sendFrame({
      type: "presence-update",
      presence,
      statusEmoji: options?.statusEmoji,
      statusText: options?.statusText,
      activeRoomId: options?.activeRoomId,
    });
  }

  sendTyping(roomId: string, isTyping: boolean): void {
    this.sendFrame({ type: "typing", roomId, isTyping });
  }

  meetingAttendance(roomId: string, huddleId: string, joinedAt: string, action: "attach" | "leave"): void {
    this.sendFrame({ type: "meeting-attendance", roomId, huddleId, joinedAt, action });
  }

  sendHuddleSignal(
    roomId: string,
    signalType: "offer" | "answer" | "ice" | "reaction" | "seat" | "media",
    payload: Record<string, unknown>,
    targetUserId?: string,
  ): void {
    this.sendFrame({ type: "huddle-signal", roomId, targetUserId, signalType, payload });
  }

  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onPresence(listener: PresenceListener): () => void {
    this.presenceListeners.add(listener);
    return () => this.presenceListeners.delete(listener);
  }

  private sendFrame(frame: WorkspaceYjsClientFrame): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(frame));
    } catch {
      // ignore transient socket error
    }
  }

  private handleEvent(event: WorkspaceMessagingEvent): void {
    if (event.type === "presence-snapshot") {
      this.presenceMap.clear();
      for (const u of event.users) {
        this.presenceMap.set(u.userId, u);
      }
      this.notifyPresence();
    } else if (event.type === "presence") {
      const existing = this.presenceMap.get(event.userId);
      this.presenceMap.set(event.userId, {
        userId: event.userId,
        displayName: existing?.displayName ?? event.userId,
        presence: event.presence,
        statusEmoji: event.statusEmoji ?? existing?.statusEmoji ?? null,
        statusText: event.statusText ?? existing?.statusText ?? null,
        activeRoomId: existing?.activeRoomId ?? null,
      });
      this.notifyPresence();
    } else if (event.type === "yjs-sync") {
      const doc = this.getDoc(event.scope);
      try {
        Y.applyUpdate(doc, decodeBase64(event.updateBase64), "remote");
      } catch {
        // ignore corrupt update
      }
    }

    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private setState(next: YjsConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    for (const listener of this.stateListeners) listener(next);
  }

  private notifyPresence(): void {
    const snapshot = new Map(this.presenceMap);
    for (const listener of this.presenceListeners) listener(snapshot);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      this.sendFrame({ type: "ping", ts: Date.now() });
    }, 20_000);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    this.setState("reconnecting");
    const base = Math.min(15_000, 800 * 2 ** Math.min(this.reconnectAttempt, 5));
    // Add randomized jitter (0.75x - 1.25x) to avoid thundering-herd reconnect spikes
    const delay = Math.round(base * (0.75 + Math.random() * 0.5));
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}

// Per-sessionToken shared singleton so RailNotifications + Messages share one WS connection
const sharedClients = new Map<string, { client: WorkspaceYjsClient; refs: number }>();

export function acquireWorkspaceYjsClient(sessionToken: string): { client: WorkspaceYjsClient; release: () => void } {
  let entry = sharedClients.get(sessionToken);
  if (!entry) {
    const client = new WorkspaceYjsClient(sessionToken);
    client.connect();
    entry = { client, refs: 0 };
    sharedClients.set(sessionToken, entry);
  }
  entry.refs++;
  let released = false;
  return {
    client: entry.client,
    release: () => {
      if (released) return;
      released = true;
      const current = sharedClients.get(sessionToken);
      if (!current) return;
      current.refs--;
      if (current.refs <= 0) {
        current.client.dispose();
        sharedClients.delete(sessionToken);
      }
    },
  };
}
