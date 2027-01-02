import { VoiceRoom } from "../../application/workspace-messaging/meeting-voice-router";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import * as Y from "yjs";
import {
  WORKSPACE_MESSAGING_YJS_SYNC,
  WorkspaceYjsClientFrame,
  type WorkspaceMessagingEvent,
} from "@repo/contracts/workspace-messaging";
import type { PrincipalResolverPort } from "../../application/ports/principal-resolver.port";
import type { DatabasePort } from "../../application/ports/database.port";
import type { WorkspacePresenceRegistry } from "../../application/workspace-messaging/presence-registry";
import { isMeetingGuestToken, type GuestSeat } from "../../application/workspace-messaging/meeting-guests";
import type { Principal } from "../../domain/principal";

interface MessagingPeer {
  readonly connId: string;
  readonly ws: WebSocket;
  readonly principal: Principal;
  readonly guest?: GuestSeat;
  readonly displayName: string;
  readonly subscribedRooms: Set<string>;
  lastPongAt: number;
}

export interface WorkspaceMessagingGatewayDeps {
  readonly principals: PrincipalResolverPort;
  readonly db: DatabasePort;
  readonly presence: WorkspacePresenceRegistry;
}

function encodeYjs(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function decodeYjs(base64: string): Uint8Array {
  return new Uint8Array(Buffer.from(base64, "base64"));
}

/**
 * Yjs-backed WebSocket gateway for Workspace Messaging, Presence, Typing,
 * Real-Time Notifications, and 3D/Zoom Huddle signaling.
 *
 * Mounts on `/messaging/yjs` using the same `PrincipalResolverPort` bearer
 * subprotocol pattern as `whiteboard.gateway.ts`.
 */
const MAX_BUFFERED_BYTES = 2 * 1024 * 1024;
export const MAX_ROOM_DOCS = 256;
const SPATIAL_COORD_LIMIT = 25;

export function extractRoomIdFromDocKey(scope: string): string | null {
  if (scope.startsWith("room:")) {
    const rest = scope.slice("room:".length);
    return rest.split(":")[0] || null;
  }
  if (scope.startsWith("huddle:")) {
    const rest = scope.slice("huddle:".length);
    return rest.split(":")[0] || null;
  }
  return null;
}

export function sanitizeHuddlePayload(
  signalType: string,
  payload: Record<string, unknown>,
): Record<string, unknown> | null {
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (typeof val === "number") {
      if (!Number.isFinite(val)) {
        if (signalType === "seat" && (key === "x" || key === "z" || key === "yaw")) {
          return null;
        }
        continue;
      }
      if (signalType === "seat" && (key === "x" || key === "z")) {
        clean[key] = Math.max(-SPATIAL_COORD_LIMIT, Math.min(SPATIAL_COORD_LIMIT, val));
      } else if (signalType === "seat" && key === "yaw") {
        clean[key] = Math.atan2(Math.sin(val), Math.cos(val));
      } else {
        clean[key] = val;
      }
    } else if (signalType === "reaction" && key === "emoji" && typeof val === "string") {
      clean[key] = val.slice(0, 12);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

export function attachWorkspaceMessagingGateway(
  server: Server,
  deps: WorkspaceMessagingGatewayDeps,
): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: WORKSPACE_MESSAGING_YJS_SYNC.inboundFrameBytes,
    perMessageDeflate: false,
    handleProtocols: (protocols) =>
      protocols.has(WORKSPACE_MESSAGING_YJS_SYNC.protocol)
        ? WORKSPACE_MESSAGING_YJS_SYNC.protocol
        : false,
  });

  const peers = new Set<MessagingPeer>();
  const voiceRooms = new Map<string, VoiceRoom>();
  function pruneVoiceRoom(id: string, socket?: string) {
    const room = voiceRooms.get(id);
    room?.remove(socket);
    if (room?.empty) voiceRooms.delete(id);
  }
  // Scoped Y.Docs per `${orgId}:${scope}` (e.g. org presence doc, room doc, huddle notes/whiteboard doc)
  const docs = new Map<string, Y.Doc>();

  function getDoc(orgId: string, scope: string): Y.Doc {
    const key = `${orgId}:${scope}`;
    let doc = docs.get(key);
    if (!doc) {
      if (docs.size >= MAX_ROOM_DOCS) {
        for (const [existingKey, existingDoc] of docs.entries()) {
          if (existingKey.endsWith(":org:presence")) continue;
          existingDoc.destroy();
          docs.delete(existingKey);
          if (docs.size < MAX_ROOM_DOCS) break;
        }
      }
      doc = new Y.Doc();
      docs.set(key, doc);
    }
    return doc;
  }

  function evictIdleDocs(orgId: string, candidateRoomIds: Iterable<string>) {
    for (const roomId of candidateRoomIds) {
      let stillReferenced = false;
      for (const p of peers) {
        if (p.principal.orgId === orgId && p.subscribedRooms.has(roomId)) {
          stillReferenced = true;
          break;
        }
      }
      if (!stillReferenced) {
        const prefix = `${orgId}:room:${roomId}`;
        for (const [key, doc] of docs.entries()) {
          if (key === prefix || key.startsWith(`${prefix}:`) || key === `${orgId}:huddle:${roomId}`) {
            doc.destroy();
            docs.delete(key);
          }
        }
      }
    }
  }

  function send(ws: WebSocket, event: WorkspaceMessagingEvent) {
    if (ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      ws.close(1013, "slow client");
      return;
    }
    ws.send(JSON.stringify(event));
  }

  function broadcastOrg(orgId: string, event: WorkspaceMessagingEvent, targetUserIds?: readonly string[]) {
    const targets = targetUserIds ? new Set(targetUserIds) : null;
    const frame = JSON.stringify(event);
    for (const peer of peers) {
      if (peer.principal.orgId !== orgId) continue;
      if (targets && !targets.has(peer.principal.userId)) continue;
      if (peer.guest && (!targets || event.type !== "huddle-updated" ||
          event.roomId !== peer.guest.guestMeetingId || (event.huddle && !event.huddle.standalone))) continue;
      if (peer.ws.readyState !== peer.ws.OPEN) continue;
      if (peer.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        peer.ws.close(1013, "slow client");
        continue;
      }
      peer.ws.send(frame);
      if (peer.guest && event.type === "huddle-updated" && !event.huddle) peer.ws.close(1000, "meeting ended");
    }
  }

  // Keep org-level Yjs presence doc synchronized with WorkspacePresenceRegistry
  const unsubscribeRegistry = deps.presence.onEvent((orgId, event, targetUserIds) => {
    if (event.type === "huddle-updated") pruneVoiceRoom(event.huddle?.huddleId ?? event.roomId);
    if (event.type === "presence") {
      const presenceDoc = getDoc(orgId, "org:presence");
      const presenceMap = presenceDoc.getMap<Record<string, unknown>>("presence");
      const update = Y.encodeStateAsUpdate(presenceDoc);
      presenceDoc.transact(() => {
        presenceMap.set(event.userId, {
          userId: event.userId,
          presence: event.presence,
          statusEmoji: event.statusEmoji ?? null,
          statusText: event.statusText ?? null,
          updatedAt: Date.now(),
        });
      });
      const diff = Y.encodeStateAsUpdate(presenceDoc, Y.encodeStateVectorFromUpdate(update));
      if (diff.byteLength > 2) {
        broadcastOrg(orgId, { type: "yjs-sync", scope: "org:presence", updateBase64: encodeYjs(diff) });
      }
    }
    broadcastOrg(orgId, event, targetUserIds);
  });

  // Periodic heartbeat to evict dead sockets
  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const peer of peers) {
      if (now - peer.lastPongAt > WORKSPACE_MESSAGING_YJS_SYNC.presenceTtlMs * 2) {
        peer.ws.terminate();
        continue;
      }
      if (peer.ws.readyState === peer.ws.OPEN) {
        peer.ws.ping();
      }
    }
  }, 15_000);
  heartbeatTimer.unref?.();

  const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== WORKSPACE_MESSAGING_YJS_SYNC.path) return;

    const refuse = (status: number) => {
      if (socket.destroyed) return;
      socket.write(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };

    const offered = String(request.headers["sec-websocket-protocol"] ?? "")
      .split(",")
      .map((s) => s.trim());
    const credential = offered.find((s) => s.startsWith(WORKSPACE_MESSAGING_YJS_SYNC.bearerSubprotocolPrefix));
    if (!credential || !offered.includes(WORKSPACE_MESSAGING_YJS_SYNC.protocol)) {
      refuse(401);
      return;
    }

    const token = credential.slice(WORKSPACE_MESSAGING_YJS_SYNC.bearerSubprotocolPrefix.length);
    void (async () => {
      const temporary = isMeetingGuestToken(token);
      const guest = temporary ? deps.presence.temporaryGuests.resolve(token, "seat") : undefined;
      const principal = temporary
        ? guest
        : await deps.principals.resolve({ authorization: `Bearer ${token}` }).catch(() => null);
      if (!principal) {
        refuse(401);
        return;
      }
      let displayName = guest?.displayName ?? principal.userId;
      if (!guest) {
        try {
          displayName = await deps.db.withTenant(principal.orgId, async (session) => {
            const { rows } = await session.query<{ display_name: string }>(
              "SELECT display_name FROM credentials WHERE user_id = $1",
              [principal.userId],
            );
            return rows[0]?.display_name ?? principal.userId;
          });
        } catch {
          // fallback to userId
        }
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        const connId = randomUUID();
        const peer: MessagingPeer = {
          connId,
          ws,
          principal,
          guest,
          displayName,
          subscribedRooms: new Set(),
          lastPongAt: Date.now(),
        };
        peers.add(peer);

        if (guest) {
          deps.presence.connectMeetingSocket(principal.orgId, principal.userId, connId);
        } else {
          deps.presence.connect(principal.orgId, principal.userId, displayName, connId);
          const snapshot = deps.presence.snapshot(principal.orgId);
          send(ws, {
            type: "presence-snapshot",
            users: snapshot.map((r) => ({
              userId: r.userId,
              displayName: r.displayName,
              presence: r.presence,
              statusEmoji: r.statusEmoji,
              statusText: r.statusText,
              activeRoomId: r.activeRoomId,
            })),
          });
          const presenceDoc = getDoc(principal.orgId, "org:presence");
          send(ws, {
            type: "yjs-sync",
            scope: "org:presence",
            updateBase64: encodeYjs(Y.encodeStateAsUpdate(presenceDoc)),
          });
        }

        ws.on("pong", () => {
          peer.lastPongAt = Date.now();
        });

        ws.on("message", (raw, isBinary) => {
          if (isBinary) {
            ws.close(1003, "text frames only");
            return;
          }
          let frame: WorkspaceYjsClientFrame;
          try {
            frame = WorkspaceYjsClientFrame.parse(JSON.parse(raw.toString()));
          } catch {
            return;
          }
          peer.lastPongAt = Date.now();

          if (guest) {
            const id = guest.guestMeetingId;
            if (!deps.presence.temporaryGuests.resolve(token, "seat", id)) {
              ws.close(1008, "guest pass expired");
              return;
            }
            if (frame.type !== "ping" &&
                !(frame.type === "meeting-attendance" && frame.huddleId === id && frame.roomId === id) &&
                !(frame.type === "huddle-signal" && frame.roomId === id && frame.signalType === "media" &&
                  frame.payload.meetingId === id && !("gridHuddleId" in frame.payload))) return;
          }
          switch (frame.type) {
            case "ping":
              send(ws, { type: "pong", ts: frame.ts });
              break;
            case "subscribe":
              for (const roomId of frame.roomIds) {
                peer.subscribedRooms.add(roomId);
                const roomDoc = getDoc(principal.orgId, `room:${roomId}`);
                send(ws, {
                  type: "yjs-sync",
                  scope: `room:${roomId}`,
                  updateBase64: encodeYjs(Y.encodeStateAsUpdate(roomDoc)),
                });
              }
              break;
            case "unsubscribe":
              for (const roomId of frame.roomIds) {
                peer.subscribedRooms.delete(roomId);
              }
              evictIdleDocs(principal.orgId, frame.roomIds);
              break;
            case "presence-update":
              deps.presence.updatePresence(principal.orgId, principal.userId, displayName, {
                presence: frame.presence,
                statusEmoji: frame.statusEmoji,
                statusText: frame.statusText,
                activeRoomId: frame.activeRoomId,
              });
              break;
            case "typing": {
              const typingEvent: WorkspaceMessagingEvent = {
                type: "typing",
                roomId: frame.roomId,
                userId: principal.userId,
                displayName,
                isTyping: frame.isTyping,
              };
              for (const other of peers) {
                if (other === peer || other.guest || other.principal.orgId !== principal.orgId) continue;
                if (!other.subscribedRooms.has(frame.roomId)) continue;
                send(other.ws, typingEvent);
              }
              break;
            }
            case "yjs-update": {
              const updateBytes = decodeYjs(frame.updateBase64);
              const doc = getDoc(principal.orgId, frame.scope);
              try {
                Y.applyUpdate(doc, updateBytes, peer.connId);
              } catch {
                return;
              }
              const scopedRoomId = extractRoomIdFromDocKey(frame.scope);
              const relay = JSON.stringify({
                type: "yjs-sync",
                scope: frame.scope,
                updateBase64: frame.updateBase64,
              } satisfies WorkspaceMessagingEvent);
              for (const other of peers) {
                if (other === peer || other.guest || other.principal.orgId !== principal.orgId) continue;
                if (scopedRoomId && !other.subscribedRooms.has(scopedRoomId)) continue;
                if (other.ws.readyState !== other.ws.OPEN) continue;
                if (other.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
                  other.ws.close(1013, "slow client");
                  continue;
                }
                other.ws.send(relay);
              }
              break;
            }
            case "meeting-attendance":
              deps.presence.meetingAttendance(principal.orgId, principal.userId, connId, frame);
              pruneVoiceRoom(frame.huddleId);
              break;
            case "huddle-signal": {
              if ("gridHuddleId" in frame.payload) {
                const { targetUserId } = frame;
                if (!targetUserId || targetUserId === principal.userId) break;
                const huddle = deps.presence.getHuddle(principal.orgId, frame.roomId);
                if (
                  !huddle?.active ||
                  huddle.huddleId !== frame.payload.gridHuddleId ||
                  !huddle.participants.some((p) => p.userId === principal.userId) ||
                  !huddle.participants.some((p) => p.userId === targetUserId)
                ) break;
              }
              const sanitized = sanitizeHuddlePayload(frame.signalType, frame.payload);
              if (!sanitized) break;
              // Only the addressed media protocol may cross organizations.
              // Both sender and recipient need a seat in this exact live call.
              if (frame.signalType === "media") {
                if (typeof sanitized.meetingId !== "string" || "gridHuddleId" in sanitized) break;
                const live = deps.presence.findMeeting(sanitized.meetingId);
                if (!live || frame.roomId !== deps.presence.mediaRoomId(live, principal.orgId, principal.userId, connId)) break;
                const sender = live.session.participants.find((p) => p.userId === principal.userId);
                // Never relay a peer-supplied plan, including via the legacy signaling path.
                // Device meetings isolate the voice plan from addressed video signaling.
                // Only authenticated seats of a video meeting can use the latter.
                const directVideo = sanitized.directVideo === true;
                if (directVideo && (!live.session.distributedVoice || live.session.mode !== "video" ||
                    !sender || sanitized.joinedAt !== sender.joinedAt || sanitized.audio !== false ||
                    sanitized.relayOnly || typeof sanitized.screen !== "boolean" ||
                    !["ready", "ack", "ice", "offer", "answer", "state"].includes(String(sanitized.action)))) break;
                if (live.session.distributedVoice && !directVideo) {
                  const data = sanitized.packet;
                  if (!sender || sanitized.action !== "voice-v1" || !data || typeof data !== "object" ||
                      Array.isArray(data) || frame.targetUserId || sanitized.joinedAt !== sender.joinedAt) break;
                  const meetingId = live.session.huddleId;
                  const joinedAt = sender.joinedAt;
                  const currentRoom = () => {
                    const now = deps.presence.findMeeting(meetingId);
                    if (!now?.session.distributedVoice || !now.session.participants.some(
                      p => p.userId === principal.userId && p.joinedAt === joinedAt)) return;
                    return deps.presence.mediaRoomId(now, principal.orgId, principal.userId, connId);
                  };
                  let room = voiceRooms.get(meetingId);
                  const packet = data as Record<string, unknown>;
                  if (packet.type === "leave") {
                    room?.remove(connId);
                  } else {
                    if (!room && packet.type === "join") {
                      room = new VoiceRoom(10, live.session.mode === "video");
                      voiceRooms.set(meetingId, room);
                    }
                    room?.handle(connId, packet, response => {
                      const alias = currentRoom();
                      if (alias) send(ws, {
                        type: "huddle-signal", signalType: "media", roomId: alias,
                        fromUserId: principal.userId,
                        payload: { action: "voice-v1", meetingId, joinedAt, packet: response },
                      });
                    }, () => !!currentRoom(), principal.userId,
                    () => !!deps.presence.findMeeting(meetingId)?.session.participants.some(
                      p => p.userId === principal.userId && p.joinedAt === joinedAt),
                    live.session.participants.length === 2);
                  }
                  if (room?.empty) voiceRooms.delete(meetingId);
                  break;
                }
                if (sanitized.action === "voice-v1") break;
                if (
                  !frame.targetUserId || frame.targetUserId === principal.userId ||
                  !sender ||
                  !live.session.participants.some((p) => p.userId === frame.targetUserId)
                ) break;
                if (sanitized.action === "caption" && (
                  !sender.record || typeof sanitized.text !== "string" || sanitized.text.length > 500
                )) break;
                for (const other of peers) {
                  if (other.principal.userId !== frame.targetUserId) continue;
                  if (other.guest && other.guest.guestMeetingId !== live.session.huddleId) continue;
                  const roomId = deps.presence.mediaRoomId(live, other.principal.orgId, other.principal.userId, other.connId);
                  if (!roomId) continue;
                  send(other.ws, {
                    type: "huddle-signal", roomId, fromUserId: principal.userId, signalType: "media", payload: sanitized,
                  });
                }
                break;
              }
              // Neither the source room nor its user-scoped alias may fall
              // through to legacy same-organization signaling during a meeting.
              if ("meetingId" in sanitized || deps.presence.getHuddle(principal.orgId, frame.roomId)?.meeting ||
                deps.presence.findMeeting(frame.roomId)) break;
              const targets = frame.targetUserId ? [frame.targetUserId] : undefined;
              const event: WorkspaceMessagingEvent = {
                type: "huddle-signal",
                roomId: frame.roomId,
                fromUserId: principal.userId,
                signalType: frame.signalType,
                payload: sanitized,
              };
              for (const other of peers) {
                if (other === peer || other.guest || other.principal.orgId !== principal.orgId) continue;
                if (targets) {
                  if (!targets.includes(other.principal.userId)) continue;
                } else if (!other.subscribedRooms.has(frame.roomId)) {
                  continue;
                }
                send(other.ws, event);
              }
              break;
            }
          }
        });

        ws.on("close", () => {
          const prevRooms = Array.from(peer.subscribedRooms);
          peers.delete(peer);
          for (const [id, room] of voiceRooms) {
            if (room.park(connId)) {
              setTimeout(() => { if (voiceRooms.get(id) === room) pruneVoiceRoom(id); }, 8100).unref();
            } else pruneVoiceRoom(id, connId);
          }
          deps.presence.disconnect(principal.orgId, principal.userId, connId);
          if (prevRooms.length > 0) {
            evictIdleDocs(principal.orgId, prevRooms);
          }
        });
      });
    })();
  };

  server.on("upgrade", upgrade);
  wss.on("close", () => {
    clearInterval(heartbeatTimer);
    unsubscribeRegistry();
    server.off("upgrade", upgrade);
  });

  return wss;
}
