import { randomUUID } from "node:crypto";
import type { workspaceMessaging as C } from "@repo/contracts";
import { isMeetingGuestUser, meetingSuccessor } from "@repo/contracts/workspace-messaging";
import type { z } from "zod";
import { MeetingGuests } from "./meeting-guests";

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
type SocketSeats = Set<string>;
type MeetingConnection = { socket?: SocketSeats; expiry?: NodeJS.Timeout };
type LiveMeeting = { orgId: string; session: HuddleSession };

// Guests have access to the call, never its source chat. The reservation
// identifier stays stable because it determines the displayed meeting number.
export function projectMeeting(session: HuddleSession): HuddleSession {
  return session.standalone ? session : {
    ...session, roomId: session.huddleId, roomName: "会议", standalone: true,
  };
}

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
  readonly temporaryGuests = new MeetingGuests();
  // orgId -> userId -> socket -> attached meeting IDs (including calls hosted elsewhere).
  private readonly connections = new Map<string, Map<string, Map<string, SocketSeats>>>();
  private readonly records = new Map<string, Map<string, PresenceRecord>>(); // orgId -> userId -> PresenceRecord
  private readonly huddles = new Map<string, Map<string, HuddleSession>>(); // orgId -> roomId -> HuddleSession
  // A server-only index, never a list of meetings visible to any given user.
  private readonly meetings = new Map<string, { orgId: string; roomId: string; guests: Set<string> }>();
  private readonly listeners = new Set<OrgEventListener>();
  private meetingDeparture?: MeetingDeparture;
  private readonly meetingConnections = new Map<string, MeetingConnection>();

  onMeetingDeparture(handler: MeetingDeparture) {
    this.meetingDeparture = handler;
  }

  findMeeting(huddleId: string): LiveMeeting | undefined {
    const ref = this.meetings.get(huddleId);
    if (!ref) return;
    const session = this.getHuddle(ref.orgId, ref.roomId);
    if (session?.meeting && session.active && session.huddleId === huddleId) return { orgId: ref.orgId, session };
  }

  listLiveMeetings(): LiveMeeting[] {
    const live: LiveMeeting[] = [];
    for (const id of this.meetings.keys()) {
      const meeting = this.findMeeting(id);
      if (meeting) live.push(meeting);
    }
    return live;
  }

  isMeetingGuest(huddleId: string, userId: string): boolean {
    return this.meetings.get(huddleId)?.guests.has(userId) ?? false;
  }

  // A room membership may be revoked while a participant is on the call.
  // Keep the authenticated seat but drop the chat identity until a new join.
  detachMeetingRoom(huddleId: string, userId: string) {
    const ref = this.meetings.get(huddleId);
    const live = this.findMeeting(huddleId);
    if (!ref || !live || live.session.standalone || ref.guests.has(userId) ||
        !live.session.participants.some((p) => p.userId === userId)) return;
    ref.guests.add(userId);
    this.restorePresence(ref.orgId, userId, ref.roomId);
    this.notifyMeetingUsers(ref.orgId, live.session, [userId], false);
  }

  private meetingRoomId({ orgId, session }: LiveMeeting, socketOrg: string, userId: string): string {
    return socketOrg !== orgId || this.isMeetingGuest(session.huddleId, userId) ? session.huddleId : session.roomId;
  }

  /** A held seat without an attached socket (first join or reconnect grace)
   * must not forward offers or captions to any other session of the user. */
  mediaRoomId(live: LiveMeeting, socketOrg: string, userId: string, connId: string) {
    const bound = this.meetingConnections.get(attendanceKey(live.orgId, live.session.huddleId, userId))?.socket;
    if (!bound || this.connections.get(socketOrg)?.get(userId)?.get(connId) !== bound) return;
    return this.meetingRoomId(live, socketOrg, userId);
  }

  private unbindMeeting(orgId: string, huddleId: string, userId: string) {
    const key = attendanceKey(orgId, huddleId, userId);
    const current = this.meetingConnections.get(key);
    clearTimeout(current?.expiry);
    current?.socket?.delete(huddleId);
    this.meetingConnections.delete(key);
  }

  private trackMeeting(orgId: string, { huddleId, roomId }: HuddleSession, userId: string, socket?: SocketSeats, graceMs = 15_000) {
    this.unbindMeeting(orgId, huddleId, userId);
    const key = attendanceKey(orgId, huddleId, userId);
    if (socket) {
      this.meetingConnections.set(key, { socket });
      socket.add(huddleId);
      return;
    }
    const depart = this.meetingDeparture;
    if (!depart) return;
    const tracking: MeetingConnection = {};
    this.meetingConnections.set(key, tracking);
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
    const live = this.findMeeting(frame.huddleId);
    if (!live || this.meetingRoomId(live, orgId, userId) !== frame.roomId) return;
    const { session } = live;
    const participant = session.participants.find((p) => p.userId === userId);
    const socket = this.connections.get(orgId)?.get(userId)?.get(connId);
    if (!socket || !participant || participant.joinedAt !== frame.joinedAt) return;
    if (frame.action === "attach") {
      this.trackMeeting(live.orgId, session, userId, socket);
    } else if (socket.has(session.huddleId)) {
      this.trackMeeting(live.orgId, session, userId, undefined, 0);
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

  // Guest sockets need the attendance binding only, never presence records,
  // room subscriptions, or an organization-wide snapshot.
  connectMeetingSocket(orgId: string, userId: string, connId: string): void {
    let orgConns = this.connections.get(orgId);
    if (!orgConns) {
      orgConns = new Map();
      this.connections.set(orgId, orgConns);
    }
    let userConns = orgConns.get(userId);
    if (!userConns) {
      userConns = new Map();
      orgConns.set(userId, userConns);
    }
    if (!userConns.has(connId)) userConns.set(connId, new Set());
  }

  connect(orgId: string, userId: string, displayName: string, connId: string): PresenceRecord {
    this.connectMeetingSocket(orgId, userId, connId);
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
    const orgConns = this.connections.get(orgId);
    const userConns = orgConns?.get(userId);
    for (const id of userConns?.get(connId) ?? []) {
      const live = this.findMeeting(id);
      if (live) this.trackMeeting(live.orgId, live.session, userId);
    }
    if (userConns) {
      userConns.delete(connId);
      if (userConns.size > 0) return;
      orgConns?.delete(userId);
      if (!orgConns?.size) this.connections.delete(orgId);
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
    // A meeting alias is itself an invitation, including on a guest's socket.
    return [...orgRecords.values()].map((record) =>
      record.activeRoomId && this.findMeeting(record.activeRoomId)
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
        title: options?.title?.trim() || (options?.record !== undefined
          ? (options.mode === "video" ? "视频会议" : "语音会议")
          : `${roomName || "团队"} 协作讨论`),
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

  // The ordinary room event stays in its own organization. Only actual seats
  // receive a meeting-only view on their sockets outside that room's context.
  private notifyMeetingUsers(orgId: string, session: HuddleSession, seats: string[], ended: boolean) {
    const event = {
      type: "huddle-updated" as const, roomId: session.huddleId, huddle: ended ? null : projectMeeting(session),
    };
    const invited = session.standalone ? seats : seats.filter((id) => this.isMeetingGuest(session.huddleId, id));
    if (invited.length) this.emit(orgId, event, invited);
    for (const [other, sockets] of this.connections) {
      if (other === orgId) continue;
      const connected = seats.filter((id) => sockets.has(id));
      if (connected.length) this.emit(other, event, connected);
    }
  }

  private notifyHuddle(orgId: string, session: HuddleSession, audience?: string[], ended = false) {
    const event = { type: "huddle-updated" as const, roomId: session.roomId, huddle: ended ? null : session };
    if (!session.meeting) return this.emit(orgId, event, audience);
    const seats = session.participants.map((p) => p.userId);
    if (!session.standalone) {
      const local = (audience ?? seats).filter((id) => !this.isMeetingGuest(session.huddleId, id));
      if (local.length) this.emit(orgId, event, local);
    }
    this.notifyMeetingUsers(orgId, session, seats, ended);
  }

  publishHuddleJoin(orgId: string, nextSession: HuddleSession, user: HuddleUser, audience?: string[], asInvite = false) {
    const { roomId } = nextSession;
    let orgHuddles = this.huddles.get(orgId);
    if (!orgHuddles) {
      orgHuddles = new Map();
      this.huddles.set(orgId, orgHuddles);
    }
    orgHuddles.set(roomId, nextSession);
    // Also recover a tab that closes between its HTTP join and initial WS attach.
    if (nextSession.meeting) {
      const { huddleId } = nextSession;
      const ref = this.meetings.get(huddleId) ?? { orgId, roomId, guests: new Set<string>() };
      if (asInvite || (nextSession.standalone && user.userId !== nextSession.startedByUserId)) ref.guests.add(user.userId);
      this.meetings.set(huddleId, ref);
      this.temporaryGuests.admitted(user.userId);
      this.trackMeeting(orgId, nextSession, user.userId, undefined, 45_000);
    }
    if (!this.isMeetingGuest(nextSession.huddleId, user.userId)) {
      this.updatePresence(orgId, user.userId, user.displayName, { presence: "in_huddle", activeRoomId: roomId });
    }
    this.notifyHuddle(orgId, nextSession, audience);
    return nextSession;
  }

  publishMeetingTitle(orgId: string, live: HuddleSession, title: string, audience: string[]) {
    const next = { ...live, title };
    this.huddles.get(orgId)!.set(live.roomId, next);
    this.notifyHuddle(orgId, next, audience);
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
    if (patch.moderate) {
      const { device, targets, hostJoinedAt } = patch.moderate;
      if (!session.meeting || patch.expectedId !== session.huddleId || isMeetingGuestUser(userId) ||
          (session.hostUserId ?? session.startedByUserId) !== userId || participant.joinedAt !== hostJoinedAt) return null;
      const requested = new Map(targets.map((target) => [target.userId, target]));
      if (requested.has(userId) || requested.size !== targets.length) return null;
      // Never apply a delayed click to a replacement seat or replay a stop
      // that its owner has already seen and chosen to undo.
      let changed = false;
      const participants = session.participants.map((p) => {
        const target = requested.get(p.userId);
        if (!target || target.joinedAt !== p.joinedAt) return p;
        if (device === "mic" && !p.muted && target.version === (p.micVersion ?? 0)) {
          changed = true;
          return { ...p, muted: true, speaking: false, micVersion: target.version + 1 };
        }
        if (device === "camera" && p.cameraOn && target.version === (p.cameraVersion ?? 0)) {
          changed = true;
          return { ...p, cameraOn: false, cameraVersion: target.version + 1 };
        }
        return p;
      });
      if (!changed) return null;
      const next = { ...session, participants };
      orgHuddles!.set(roomId, next);
      this.notifyHuddle(orgId, next, audience);
      return next;
    }
    // Device updates sent before a host stop cannot re-enable that device.
    const micCurrent = (patch.micVersion ?? 0) === (participant.micVersion ?? 0);
    const cameraCurrent = (patch.cameraVersion ?? 0) === (participant.cameraVersion ?? 0);
    const updatedParticipant: HuddleParticipant = {
      ...participant,
      muted: micCurrent ? patch.muted ?? participant.muted : participant.muted,
      cameraOn: cameraCurrent ? patch.cameraOn ?? participant.cameraOn : participant.cameraOn,
      screenSharing: patch.screenSharing ?? participant.screenSharing,
      handRaised: patch.handRaised ?? participant.handRaised,
      speaking: micCurrent ? patch.speaking ?? participant.speaking : participant.speaking,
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
    this.notifyHuddle(orgId, nextSession, audience);
    return nextSession;
  }

  leaveHuddle(orgId: string, roomId: string, userId: string, audience?: string[]): HuddleSession | null {
    const orgHuddles = this.huddles.get(orgId);
    const session = orgHuddles?.get(roomId);
    if (!session) return null;
    const remaining = session.participants.filter((p) => p.userId !== userId);
    if (remaining.length === session.participants.length) return session;
    if (session.meeting) this.unbindMeeting(orgId, session.huddleId, userId);
    this.temporaryGuests.revoke(userId);
    const successor = session.meeting ? meetingSuccessor(remaining, userId) : undefined;
    if (!remaining.length || (session.meeting && !successor)) {
      this.endHuddle(orgId, roomId, audience);
      return null;
    }
    const nextSession = { ...session, participants: remaining };
    if (successor && (session.hostUserId ?? session.startedByUserId) === userId) {
      nextSession.hostUserId = successor.userId;
    }
    orgHuddles!.set(roomId, nextSession);
    if (session.meeting) this.notifyMeetingUsers(orgId, session, [userId], true);
    this.notifyHuddle(orgId, nextSession, audience);
    if (!this.meetings.get(session.huddleId)?.guests.delete(userId)) this.restorePresence(orgId, userId, roomId);
    return nextSession;
  }

  endHuddle(orgId: string, roomId: string, audience?: string[]) {
    const session = this.getHuddle(orgId, roomId);
    if (!session) return;
    this.huddles.get(orgId)!.delete(roomId);
    this.notifyHuddle(orgId, session, audience, true);
    for (const participant of session.participants) {
      this.temporaryGuests.revoke(participant.userId);
      if (session.meeting) this.unbindMeeting(orgId, session.huddleId, participant.userId);
      if (!this.isMeetingGuest(session.huddleId, participant.userId)) this.restorePresence(orgId, participant.userId, roomId);
    }
    this.meetings.delete(session.huddleId);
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
