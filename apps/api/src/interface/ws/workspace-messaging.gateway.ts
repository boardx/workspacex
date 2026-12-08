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
import type { Principal } from "../../domain/principal";

interface MessagingPeer {
  readonly connId: string;
  readonly ws: WebSocket;
  readonly principal: Principal;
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
  // Scoped Y.Docs per `${orgId}:${scope}` (e.g. org presence doc, room doc, huddle notes/whiteboard doc)
  const docs = new Map<string, Y.Doc>();

  function getDoc(orgId: string, scope: string): Y.Doc {
    const key = `${orgId}:${scope}`;
    let doc = docs.get(key);
    if (!doc) {
      doc = new Y.Doc();
      docs.set(key, doc);
    }
    return doc;
  }

  function send(ws: WebSocket, event: WorkspaceMessagingEvent) {
    if (ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > 2 * 1024 * 1024) {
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
      if (peer.ws.readyState !== peer.ws.OPEN) continue;
      if (peer.ws.bufferedAmount > 2 * 1024 * 1024) {
        peer.ws.close(1013, "slow client");
        continue;
      }
      peer.ws.send(frame);
    }
  }

  // Keep org-level Yjs presence doc synchronized with WorkspacePresenceRegistry
  const unsubscribeRegistry = deps.presence.onEvent((orgId, event, targetUserIds) => {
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
      const principal = await deps.principals.resolve({ authorization: `Bearer ${token}` }).catch(() => null);
      if (!principal) {
        refuse(401);
        return;
      }
      let displayName = principal.userId;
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

      wss.handleUpgrade(request, socket, head, (ws) => {
        const connId = randomUUID();
        const peer: MessagingPeer = {
          connId,
          ws,
          principal,
          displayName,
          subscribedRooms: new Set(),
          lastPongAt: Date.now(),
        };
        peers.add(peer);

        // Register presence & send initial snapshots (both structured snapshot and Yjs state)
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
              break;
            case "presence-update":
              deps.presence.updatePresence(principal.orgId, principal.userId, displayName, {
                presence: frame.presence,
                statusEmoji: frame.statusEmoji,
                statusText: frame.statusText,
                activeRoomId: frame.activeRoomId,
              });
              break;
            case "typing":
              broadcastOrg(principal.orgId, {
                type: "typing",
                roomId: frame.roomId,
                userId: principal.userId,
                displayName,
                isTyping: frame.isTyping,
              });
              break;
            case "yjs-update": {
              const updateBytes = decodeYjs(frame.updateBase64);
              const doc = getDoc(principal.orgId, frame.scope);
              try {
                Y.applyUpdate(doc, updateBytes, peer.connId);
              } catch {
                return;
              }
              const relay = JSON.stringify({
                type: "yjs-sync",
                scope: frame.scope,
                updateBase64: frame.updateBase64,
              } satisfies WorkspaceMessagingEvent);
              for (const other of peers) {
                if (other === peer || other.principal.orgId !== principal.orgId) continue;
                if (other.ws.readyState === other.ws.OPEN) other.ws.send(relay);
              }
              break;
            }
            case "huddle-signal": {
              const targets = frame.targetUserId ? [frame.targetUserId] : undefined;
              const event: WorkspaceMessagingEvent = {
                type: "huddle-signal",
                roomId: frame.roomId,
                fromUserId: principal.userId,
                signalType: frame.signalType,
                payload: frame.payload,
              };
              for (const other of peers) {
                if (other === peer || other.principal.orgId !== principal.orgId) continue;
                if (targets && !targets.includes(other.principal.userId)) continue;
                send(other.ws, event);
              }
              break;
            }
          }
        });

        ws.on("close", () => {
          peers.delete(peer);
          deps.presence.disconnect(principal.orgId, principal.userId, connId);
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
