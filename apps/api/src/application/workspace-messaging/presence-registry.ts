import { randomUUID } from "node:crypto";
import type { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";

export const WORKSPACE_PRESENCE_REGISTRY = Symbol("WorkspacePresenceRegistry");

export type WorkspacePresence = z.infer<typeof C.WorkspacePresence>;
export type HuddleSession = z.infer<typeof C.HuddleSession>;
export type HuddleParticipant = z.infer<typeof C.HuddleParticipant>;
export type HuddleTheme = z.infer<typeof C.HuddleTheme>;
export type WorkspaceMessagingEvent = z.infer<typeof C.WorkspaceMessagingEvent>;
type HuddleOptions = Omit<z.infer<typeof C.operations.startOrJoinHuddle.in>, "roomId">;
type HuddleUser = Pick<HuddleParticipant, "userId" | "displayName"> & { avatarUrl: string | null };
type MeetingDeparture = (orgId: string, roomId: string, userId: string, huddleId: string, stillAbsent: () => boolean) => Promise<void>;
type MeetingAttendance = Extract<C.WorkspaceYjsClientFrame, { type: "meeting-attendance" }>;
type MeetingConnection = { connId?: string; expiry?: NodeJS.Timeout };

function attendanceKey(orgId: string, huddleId: string, userId: string) {
  return JSON.stringify([orgId, huddleId, userId]);
}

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
  private meetingDeparture?: MeetingDeparture;
  private readonly meetingConnections = new Map<string, MeetingConnection>();

  onMeetingDeparture(handler: MeetingDeparture) {
    this.meetingDeparture = handler;
  }

  private unbindMeeting(orgId: string, huddleId: string, userId: string) {
    const key = attendanceKey(orgId, huddleId, userId);
    clearTimeout(this.meetingConnections.get(key)?.expiry);
    this.meetingConnections.delete(key);
  }

  private trackMeeting(orgId: string, { huddleId, roomId }: HuddleSession, userId: string, connId?: string, graceMs = 15_000) {
    const depart = this.meetingDeparture;
    if (!depart) return;
    this.unbindMeeting(orgId, huddleId, userId);
    const key = attendanceKey(orgId, huddleId, userId);
    const tracking: MeetingConnection = { connId };
    this.meetingConnections.set(key, tracking);
    if (connId) return;
    // A reconnect or an explicit rejoin invalidates even an expiry that was
    // already queued behind another room mutation.
    const stillAbsent = () => this.meetingConnections.get(key) === tracking;
    const expire = () => {
      if (!stillAbsent()) return;
      void depart(orgId, roomId, userId, huddleId, stillAbsent).catch(() => {
        if (stillAbsent()) tracking.expiry = setTimeout(expire, 15_000).unref();
      });
    };
    if (graceMs === 0) expire();
    else tracking.expiry = setTimeout(expire, graceMs).unref();
  }

  meetingAttendance(orgId: string, userId: string, connId: string, frame: MeetingAttendance) {
    const session = this.getHuddle(orgId, frame.roomId);
    if (!session?.meeting || session.huddleId !== frame.huddleId) return;
    const participant = session.participants.find((p) => p.userId === userId);
    if (participant?.joinedAt !== frame.joinedAt || !this.connections.get(orgId)?.get(userId)?.has(connId)) return;
    if (frame.action === "attach") {
      this.trackMeeting(orgId, session, userId, connId);
    } else if (this.meetingConnections.get(attendanceKey(orgId, session.huddleId, userId))?.connId === connId) {
      this.trackMeeting(orgId, session, userId, undefined, 0);
    }
  }

  isConnected(orgId: string, userId: string) {
    return Boolean(this.connections.get(orgId)?.get(userId)?.size);
  }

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
    // Other tabs (including the notification rail) can keep this account online.
    // Only the socket attached to a specific meeting owns its seat.
    const orgHuddles = this.huddles.get(orgId);
    for (const session of orgHuddles?.values() ?? []) {
      if (!session.meeting) continue;
      const key = attendanceKey(orgId, session.huddleId, userId);
      if (this.meetingConnections.get(key)?.connId === connId) this.trackMeeting(orgId, session, userId);
    }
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
    // Legacy audio and 3D huddles retain their account-wide lifecycle.
    if (orgHuddles) {
      for (const [roomId, session] of orgHuddles.entries()) {
        if (session.meeting && this.meetingDeparture) continue;
        if (session.participants.some((p) => p.userId === userId)) this.leaveHuddle(orgId, roomId, userId);
      }
    }
  }

  updatePresence(
    orgId: string,
    userId: string,
    displayName: string,
    patch: {
      presence: Exclude<WorkspacePresence, "reconnecting">;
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
    // A standalone room UUID is the invitation. It must never appear in the
    // organization-wide snapshot, including when a participant reconnects.
    return [...orgRecords.values()].map((record) =>
      record.activeRoomId && this.getHuddle(orgId, record.activeRoomId)?.standalone
        ? { ...record, activeRoomId: null }
        : record,
    );
  }

  startOrJoinHuddle(orgId: string, roomId: string, roomName: string, user: HuddleUser, options?: HuddleOptions) {
    const session = this.prepareHuddleJoin(orgId, roomId, roomName, user, options);
    return this.publishHuddleJoin(orgId, session, user);
  }

  /** The durable meeting transaction must commit before peers are told they can send signals. */
  prepareHuddleJoin(
    orgId: string,
    roomId: string,
    roomName: string,
    user: HuddleUser,
    options?: HuddleOptions,
  ): HuddleSession {
    const now = new Date().toISOString();
    let session = this.getHuddle(orgId, roomId);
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
        ...(options?.record !== undefined && { meeting: true as const, hostUserId: user.userId }),
      };
    } else if (!session.meeting) {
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
    if (options?.record !== undefined) participant.record = options.record;
    return {
      ...session,
      participants: [...session.participants.filter((p) => p.userId !== user.userId), participant],
    };
  }

  publishHuddleJoin(orgId: string, nextSession: HuddleSession, user: HuddleUser, audience?: string[]) {
    const { roomId } = nextSession;
    let orgHuddles = this.huddles.get(orgId);
    if (!orgHuddles) {
      orgHuddles = new Map();
      this.huddles.set(orgId, orgHuddles);
    }
    orgHuddles.set(roomId, nextSession);
    // Also recover a tab that closes between its HTTP join and initial WS attach.
    if (nextSession.meeting) this.trackMeeting(orgId, nextSession, user.userId, undefined, 45_000);
    this.updatePresence(orgId, user.userId, user.displayName, { presence: "in_huddle", activeRoomId: roomId });
    this.emit(orgId, { type: "huddle-updated", roomId, huddle: nextSession }, audience);
    return nextSession;
  }

  publishMeetingTitle(orgId: string, live: HuddleSession, title: string, audience: string[]) {
    const next = { ...live, title };
    this.huddles.get(orgId)!.set(live.roomId, next);
    this.emit(orgId, { type: "huddle-updated", roomId: live.roomId, huddle: next }, audience);
    return next;
  }

  updateHuddleParticipant(
    orgId: string,
    roomId: string,
    userId: string,
    patch: Omit<z.infer<typeof C.operations.updateHuddleParticipant.in>, "roomId">,
    audience?: string[],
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
      ...(patch.record !== undefined && { record: patch.record }),
    };
    const nextSession: HuddleSession = {
      ...session,
      mode: patch.mode ?? session.mode,
      theme: patch.theme ?? session.theme,
      participants: session.participants.map((p) => (p.userId === userId ? updatedParticipant : p)),
    };
    orgHuddles!.set(roomId, nextSession);
    this.emit(orgId, { type: "huddle-updated", roomId, huddle: nextSession }, audience);
    return nextSession;
  }

  leaveHuddle(orgId: string, roomId: string, userId: string, audience?: string[]): HuddleSession | null {
    const orgHuddles = this.huddles.get(orgId);
    const session = orgHuddles?.get(roomId);
    if (!session) return null;
    const remaining = session.participants.filter((p) => p.userId !== userId);
    if (remaining.length === session.participants.length) return session;
    if (session.meeting) this.unbindMeeting(orgId, session.huddleId, userId);
    if (!remaining.length) {
      this.endHuddle(orgId, roomId, audience);
      return null;
    }
    const nextSession = { ...session, participants: remaining };
    if (session.meeting && (session.hostUserId ?? session.startedByUserId) === userId) {
      // Tied seats keep the earliest current join. The original creator is immutable.
      nextSession.hostUserId = remaining.reduce((first, p) => p.seatIndex < first.seatIndex ? p : first).userId;
    }
    orgHuddles!.set(roomId, nextSession);
    if (session.standalone) {
      // Other tabs of the departing user should remove the invitation from
      // their live lists, not retain a roster they no longer receive updates for.
      this.emit(orgId, { type: "huddle-updated", roomId, huddle: null }, [userId]);
      audience = audience?.filter((id) => id !== userId) ?? remaining.map((p) => p.userId);
    }
    this.emit(orgId, { type: "huddle-updated", roomId, huddle: nextSession }, audience);
    this.restorePresence(orgId, userId, roomId);
    return nextSession;
  }

  endHuddle(orgId: string, roomId: string, audience?: string[]) {
    const session = this.getHuddle(orgId, roomId);
    if (!session) return;
    this.huddles.get(orgId)!.delete(roomId);
    this.emit(orgId, { type: "huddle-updated", roomId, huddle: null }, audience);
    for (const participant of session.participants) {
      if (session.meeting) this.unbindMeeting(orgId, session.huddleId, participant.userId);
      this.restorePresence(orgId, participant.userId, roomId);
    }
  }

  private restorePresence(orgId: string, userId: string, roomId: string) {
    const existing = this.getPresence(orgId, userId);
    if (existing?.presence === "in_huddle" && existing.activeRoomId === roomId) {
      this.updatePresence(orgId, userId, existing.displayName, {
        presence: this.isConnected(orgId, userId) ? "online" : "offline",
        activeRoomId: null,
      });
    }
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
