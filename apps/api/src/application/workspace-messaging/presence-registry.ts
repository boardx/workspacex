import { randomUUID } from "node:crypto";
import type { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";

export const WORKSPACE_PRESENCE_REGISTRY = Symbol("WorkspacePresenceRegistry");

export type WorkspacePresence = z.infer<typeof C.WorkspacePresence>;
export type HuddleSession = z.infer<typeof C.HuddleSession>;
export type HuddleParticipant = z.infer<typeof C.HuddleParticipant>;
export type HuddleTheme = z.infer<typeof C.HuddleTheme>;
export type WorkspaceMessagingEvent = z.infer<typeof C.WorkspaceMessagingEvent>;

export interface PresenceRecord {
  userId: string;
  displayName: string;
  presence: WorkspacePresence;
  statusEmoji: string | null;
  statusText: string | null;
  activeRoomId: string | null;
  lastActiveAt: string;
}

export type OrgEventListener = (orgId: string, event: WorkspaceMessagingEvent, targetUserIds?: readonly string[]) => void;

const PARTICIPANT_PALETTE = [
  "#44867c",
  "#4c5d8a",
  "#a5665e",
  "#cc9956",
  "#6b5b95",
  "#3b82f6",
  "#0d9488",
  "#d97706",
];

function colorForUser(userId: string): string {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PARTICIPANT_PALETTE[hash % PARTICIPANT_PALETTE.length]!;
}

/**
 * In-memory live registry for org-scoped Yjs presence, active huddles,
 * typing indicators, and realtime event fan-out.
 *
 * Multiple sockets/tabs per (orgId, userId) are reference-counted so closing
 * one tab does not mark a user offline while another tab stays connected.
 */
export class WorkspacePresenceRegistry {
  private readonly connections = new Map<string, Map<string, Set<string>>>(); // orgId -> userId -> Set<connId>
  private readonly records = new Map<string, Map<string, PresenceRecord>>(); // orgId -> userId -> PresenceRecord
  private readonly huddles = new Map<string, Map<string, HuddleSession>>(); // orgId -> roomId -> HuddleSession
  private readonly listeners = new Set<OrgEventListener>();

  onEvent(listener: OrgEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(orgId: string, event: WorkspaceMessagingEvent, targetUserIds?: readonly string[]): void {
    for (const listener of this.listeners) {
      try {
        listener(orgId, event, targetUserIds);
      } catch {
        // Fan-out listener failures must not break upstream mutations.
      }
    }
  }

  connect(orgId: string, userId: string, displayName: string, connId: string): PresenceRecord {
    let orgConns = this.connections.get(orgId);
    if (!orgConns) {
      orgConns = new Map();
      this.connections.set(orgId, orgConns);
    }
    let userConns = orgConns.get(userId);
    if (!userConns) {
      userConns = new Set();
      orgConns.set(userId, userConns);
    }
    userConns.add(connId);

    let orgRecords = this.records.get(orgId);
    if (!orgRecords) {
      orgRecords = new Map();
      this.records.set(orgId, orgRecords);
    }
    const existing = orgRecords.get(userId);
    const next: PresenceRecord = {
      userId,
      displayName: displayName || existing?.displayName || userId,
      presence: existing && existing.presence !== "offline" ? existing.presence : "online",
      statusEmoji: existing?.statusEmoji ?? null,
      statusText: existing?.statusText ?? null,
      activeRoomId: existing?.activeRoomId ?? null,
      lastActiveAt: new Date().toISOString(),
    };
    orgRecords.set(userId, next);
    this.emit(orgId, {
      type: "presence",
      userId,
      presence: next.presence,
      statusEmoji: next.statusEmoji,
      statusText: next.statusText,
    });
    return next;
  }

  disconnect(orgId: string, userId: string, connId: string): void {
    const orgConns = this.connections.get(orgId);
    const userConns = orgConns?.get(userId);
    if (userConns) {
      userConns.delete(connId);
      if (userConns.size > 0) return;
      orgConns?.delete(userId);
    }
    const orgRecords = this.records.get(orgId);
    const existing = orgRecords?.get(userId);
    if (existing) {
      const offline: PresenceRecord = {
        ...existing,
        presence: "offline",
        activeRoomId: null,
        lastActiveAt: new Date().toISOString(),
      };
      orgRecords!.set(userId, offline);
      this.emit(orgId, {
        type: "presence",
        userId,
        presence: "offline",
        statusEmoji: offline.statusEmoji,
        statusText: offline.statusText,
      });
    }
    // Also clean user out of any active huddles in this org if all tabs disconnected
    const orgHuddles = this.huddles.get(orgId);
    if (orgHuddles) {
      for (const [roomId, session] of orgHuddles.entries()) {
        if (session.participants.some((p) => p.userId === userId)) {
          this.leaveHuddle(orgId, roomId, userId);
        }
      }
    }
  }

  updatePresence(
    orgId: string,
    userId: string,
    displayName: string,
    patch: {
      presence: Exclude<WorkspacePresence, "offline" | "reconnecting">;
      statusEmoji?: string | null;
      statusText?: string | null;
      activeRoomId?: string | null;
    },
  ): PresenceRecord {
    let orgRecords = this.records.get(orgId);
    if (!orgRecords) {
      orgRecords = new Map();
      this.records.set(orgId, orgRecords);
    }
    const existing = orgRecords.get(userId);
    const next: PresenceRecord = {
      userId,
      displayName: displayName || existing?.displayName || userId,
      presence: patch.presence,
      statusEmoji: patch.statusEmoji !== undefined ? patch.statusEmoji : (existing?.statusEmoji ?? null),
      statusText: patch.statusText !== undefined ? patch.statusText : (existing?.statusText ?? null),
      activeRoomId: patch.activeRoomId !== undefined ? patch.activeRoomId : (existing?.activeRoomId ?? null),
      lastActiveAt: new Date().toISOString(),
    };
    orgRecords.set(userId, next);
    this.emit(orgId, {
      type: "presence",
      userId,
      presence: next.presence,
      statusEmoji: next.statusEmoji,
      statusText: next.statusText,
    });
    return next;
  }

  getPresence(orgId: string, userId: string): PresenceRecord | null {
    return this.records.get(orgId)?.get(userId) ?? null;
  }

  snapshot(orgId: string): PresenceRecord[] {
    const orgRecords = this.records.get(orgId);
    if (!orgRecords) return [];
    return [...orgRecords.values()];
  }

  startOrJoinHuddle(
    orgId: string,
    roomId: string,
    roomName: string,
    user: { userId: string; displayName: string; avatarUrl: string | null },
    options?: { title?: string; mode?: "audio" | "video" | "3d"; theme?: HuddleTheme; seatIndex?: number },
  ): HuddleSession {
    let orgHuddles = this.huddles.get(orgId);
    if (!orgHuddles) {
      orgHuddles = new Map();
      this.huddles.set(orgId, orgHuddles);
    }
    const now = new Date().toISOString();
    let session = orgHuddles.get(roomId);
    if (!session) {
      session = {
        huddleId: randomUUID(),
        roomId,
        roomName: roomName || "Huddle",
        title: options?.title?.trim() || `${roomName || "团队"} 协作讨论`,
        mode: options?.mode ?? "3d",
        theme: options?.theme ?? "warm_studio",
        active: true,
        startedByUserId: user.userId,
        startedAt: now,
        participants: [],
      };
    } else {
      session = {
        ...session,
        mode: options?.mode ?? session.mode,
        theme: options?.theme ?? session.theme,
      };
    }

    const usedSeats = new Set(session.participants.filter((p) => p.userId !== user.userId).map((p) => p.seatIndex));
    let seatIndex = options?.seatIndex ?? 0;
    if (options?.seatIndex === undefined) {
      for (let i = 0; i < 8; i++) {
        if (!usedSeats.has(i)) {
          seatIndex = i;
          break;
        }
      }
    }
    const existingParticipant = session.participants.find((p) => p.userId === user.userId);
    const participant: HuddleParticipant = existingParticipant
      ? { ...existingParticipant, displayName: user.displayName, avatarUrl: user.avatarUrl, seatIndex: options?.seatIndex ?? existingParticipant.seatIndex }
      : {
          userId: user.userId,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          color: colorForUser(user.userId),
          muted: true,
          cameraOn: false,
          screenSharing: false,
          handRaised: false,
          speaking: false,
          seatIndex,
          joinedAt: now,
        };
    const nextSession: HuddleSession = {
      ...session,
      participants: [...session.participants.filter((p) => p.userId !== user.userId), participant],
    };
    orgHuddles.set(roomId, nextSession);
    this.updatePresence(orgId, user.userId, user.displayName, { presence: "in_huddle", activeRoomId: roomId });
    this.emit(orgId, { type: "huddle-updated", roomId, huddle: nextSession });
    return nextSession;
  }

  updateHuddleParticipant(
    orgId: string,
    roomId: string,
    userId: string,
    patch: Partial<Pick<HuddleParticipant, "muted" | "cameraOn" | "screenSharing" | "handRaised" | "speaking" | "seatIndex">> & {
      mode?: "audio" | "video" | "3d";
      theme?: HuddleTheme;
    },
  ): HuddleSession | null {
    const orgHuddles = this.huddles.get(orgId);
    const session = orgHuddles?.get(roomId);
    if (!session) return null;
    const participant = session.participants.find((p) => p.userId === userId);
    if (!participant) return null;
    const updatedParticipant: HuddleParticipant = {
      ...participant,
      muted: patch.muted ?? participant.muted,
      cameraOn: patch.cameraOn ?? participant.cameraOn,
      screenSharing: patch.screenSharing ?? participant.screenSharing,
      handRaised: patch.handRaised ?? participant.handRaised,
      speaking: patch.speaking ?? participant.speaking,
      seatIndex: patch.seatIndex ?? participant.seatIndex,
    };
    const nextSession: HuddleSession = {
      ...session,
      mode: patch.mode ?? session.mode,
      theme: patch.theme ?? session.theme,
      participants: session.participants.map((p) => (p.userId === userId ? updatedParticipant : p)),
    };
    orgHuddles!.set(roomId, nextSession);
    this.emit(orgId, { type: "huddle-updated", roomId, huddle: nextSession });
    return nextSession;
  }

  leaveHuddle(orgId: string, roomId: string, userId: string): HuddleSession | null {
    const orgHuddles = this.huddles.get(orgId);
    const session = orgHuddles?.get(roomId);
    if (!session) return null;
    const remaining = session.participants.filter((p) => p.userId !== userId);
    if (remaining.length === 0) {
      orgHuddles!.delete(roomId);
      this.emit(orgId, { type: "huddle-updated", roomId, huddle: null });
    } else {
      const nextSession: HuddleSession = { ...session, participants: remaining };
      orgHuddles!.set(roomId, nextSession);
      this.emit(orgId, { type: "huddle-updated", roomId, huddle: nextSession });
    }
    const existing = this.getPresence(orgId, userId);
    if (existing && existing.presence === "in_huddle") {
      const hasConn = (this.connections.get(orgId)?.get(userId)?.size ?? 0) > 0;
      if (hasConn) {
        this.updatePresence(orgId, userId, existing.displayName, { presence: "online" });
      }
    }
    return orgHuddles!.get(roomId) ?? null;
  }

  getHuddle(orgId: string, roomId: string): HuddleSession | null {
    return this.huddles.get(orgId)?.get(roomId) ?? null;
  }

  listActiveHuddles(orgId: string): HuddleSession[] {
    const orgHuddles = this.huddles.get(orgId);
    if (!orgHuddles) return [];
    return [...orgHuddles.values()];
  }
}
