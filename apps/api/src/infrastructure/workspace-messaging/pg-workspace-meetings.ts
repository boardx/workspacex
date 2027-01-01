import { randomUUID } from "node:crypto";
import type { workspaceMessaging as C } from "@repo/contracts";
import { InMemoryRateLimiter } from "../system/in-memory-rate-limiter";
import { meetingDigits, meetingSuccessor, MEETING_FINALIZATION_MS } from "@repo/contracts/workspace-messaging";
import { WORKSPACE_HUDDLE_SOURCE_PREFIX } from "@repo/contracts/notifications";
import type { z } from "zod";
import type { NotificationPublisher } from "../../application/notifications/notification-center";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import { WorkspaceMessagingError } from "../../application/workspace-messaging/messaging";
import { guestSeat } from "../../application/workspace-messaging/meeting-guests";
import { projectMeeting, type WorkspacePresenceRegistry } from "../../application/workspace-messaging/presence-registry";
import { toOrgId } from "../../domain/org-id";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { issueMeetingIceServers } from "./meeting-ice";
import { hashMeetingPassword, requireMeetingPassword } from "./meeting-password";

interface MeetingRow {
  linked: boolean;
  plan_id: string | null;
  huddle_id: string;
  room_id: string | null;
  title: string;
  started_by_user_id: string;
  started_at: Date;
  ended_at: Date | null;
  left_at: Date | null;
  participants: C.MeetingSummary["participants"];
}

// Attendance belongs to the account. Room membership only controls whether
// the response may include a link back to the original conversation.
const meetingScope = `
  FROM workspace_meetings m
  JOIN workspace_meeting_participants me ON me.org_id = m.org_id AND me.huddle_id = m.huddle_id AND me.user_id = $2
  LEFT JOIN workspace_room_members rm ON rm.org_id = m.org_id AND rm.room_id = m.room_id AND rm.user_id = me.user_id
 WHERE m.org_id = $1`;

const selectMeeting = `
  SELECT rm.user_id IS NOT NULL AS linked, m.huddle_id, m.room_id, m.title, m.plan_id, m.started_by_user_id, m.started_at, m.ended_at, me.left_at,
         (SELECT jsonb_agg(jsonb_build_object('userId', p.user_id, 'displayName', p.display_name)
                  ORDER BY p.joined_at, p.user_id)
            FROM workspace_meeting_participants p
           WHERE p.org_id = m.org_id AND p.huddle_id = m.huddle_id) AS participants
  ${meetingScope}`;

function summary(row: MeetingRow, registryStartedAt: number, live: C.HuddleSession | null): C.MeetingSummary {
  // After an unexpected process exit there is no authoritative end timestamp.
  // Keep its history readable without inventing a duration or re-opening uploads.
  const interrupted = !row.ended_at && row.started_at.getTime() < registryStartedAt && live?.huddleId !== row.huddle_id;
  return {
    huddleId: row.huddle_id, roomId: row.room_id ?? row.huddle_id, title: row.title,
    ...(row.room_id === null && { standalone: true as const }),
    ...(row.plan_id && { planId: row.plan_id }),
    startedByUserId: row.started_by_user_id,
    startedAt: row.started_at.toISOString(), endedAt: row.ended_at?.toISOString() ?? null,
    ...(interrupted && { interrupted: true as const }),
    participants: row.participants,
  };
}

function leftInstantCall(row: MeetingRow, report: C.MeetingSummary) {
  return report.standalone && row.left_at !== null && !report.endedAt && !report.interrupted;
}

async function roomAudience(tx: TenantSession, orgId: string, roomId: string, live?: C.HuddleSession | null) {
  // Only the original room audience can receive chat context. The registry
  // separately projects the live call to each meeting-only attendee.
  const { rows } = await tx.query<{ user_id: string }>(
    live?.standalone
      ? "SELECT user_id FROM workspace_meeting_participants WHERE org_id = $1 AND huddle_id = $2 AND left_at IS NULL"
      : "SELECT user_id FROM workspace_room_members WHERE org_id = $1 AND room_id = $2",
    [orgId, roomId],
  );
  return rows.map((m) => m.user_id);
}

function missing(): never {
  throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
}

async function meetingIdentity(tx: TenantSession, userId: string) {
  const { rows } = await tx.query<{ display_name: string; avatar_url: string | null }>(
    "SELECT display_name, avatar_url FROM credentials WHERE user_id = $1", [userId],
  );
  return rows[0];
}

type PlanRow = Omit<C.MeetingPlan, "startsAt" | "roomId"> & { startsAt: Date; roomId: string | null };
const planFields = `
  p.plan_id AS "planId", p.room_id AS "roomId", p.created_by_user_id AS "createdByUserId",
  p.title, p.starts_at AS "startsAt", p.duration_minutes AS "durationMinutes", p.note,
  p.password_hash IS NOT NULL AS "passwordRequired"`;
const planScope = `
  FROM workspace_meeting_plans p
 WHERE ((p.room_id IS NULL AND p.created_by_user_id = $2) OR
        (p.org_id = $1 AND EXISTS (
          SELECT 1 FROM workspace_rooms r
            JOIN workspace_room_members viewer ON viewer.org_id = r.org_id AND viewer.room_id = r.room_id
           WHERE r.org_id = p.org_id AND r.room_id = p.room_id AND NOT r.archived AND viewer.user_id = $2
        )))`;

function projectPlan(row: PlanRow): C.MeetingPlan {
  const { planId, roomId, title, startsAt, durationMinutes, note, createdByUserId } = row;
  return {
    planId, roomId: roomId ?? planId, title, startsAt: startsAt.toISOString(), durationMinutes, note, createdByUserId,
    ...(roomId === null && { standalone: true as const }),
    ...(row.passwordRequired && { passwordRequired: true }),
  };
}

async function planViewer(tx: TenantSession, actor: Principal) {
  assertPrincipal(actor);
  if (guestSeat(actor)) missing();
  await tx.query("SELECT set_config('app.meeting_plan_user_id', $1, true)", [actor.userId]);
}

// This row lock serializes cancellation, edits and starting a reservation.
// A consumed plan cannot be used to create another live meeting.
async function ownedPlan(tx: TenantSession, actor: Principal, planId: string, roomId: string | null) {
  const { rows } = await tx.query<PlanRow & { password_hash: string | null }>(
    `SELECT ${planFields}, p.password_hash ${planScope} AND p.org_id = $1 AND p.plan_id = $3 FOR UPDATE OF p`,
    [actor.orgId, actor.userId, planId],
  );
  const plan = rows[0];
  if (!plan || roomId !== plan.roomId) missing();
  if (plan.createdByUserId !== actor.userId) throw new WorkspaceMessagingError("FORBIDDEN");
  return plan;
}

async function removePlan(tx: TenantSession, actor: Principal, planId: string) {
  const { rows } = await tx.query(
    "DELETE FROM workspace_meeting_plans WHERE org_id = $1 AND plan_id = $2 AND created_by_user_id = $3 RETURNING plan_id",
    [actor.orgId, planId, actor.userId],
  );
  if (!rows.length) missing();
}

/** Live media is scoped to the existing process-local huddle registry. Only
 * explicit meeting joins create durable rows. No transcripts enter Yjs. */
export class PgWorkspaceMeetings {
  private readonly registryStartedAt = Date.now();
  // The active call registry and the lookup budget share the same process lifetime.
  private readonly numberLookups = new InMemoryRateLimiter({ now: () => new Date() }, 60_000, 8);
  private readonly guestLinks = new InMemoryRateLimiter({ now: () => new Date() }, 60_000, 90);
  private readonly mutations = new Map<string, Promise<void>>();

  constructor(
    protected readonly db: DatabasePort,
    protected readonly presence: WorkspacePresenceRegistry,
    protected readonly notifications?: NotificationPublisher,
  ) {
    presence.onMeetingDeparture(async (orgId, roomId, userId, huddleId, stillAbsent) => {
      await this.depart({ orgId: toOrgId(orgId), userId }, roomId, huddleId, undefined, stillAbsent);
    });
  }

  // Keep prepare -> transaction commit -> live broadcast atomic with respect to
  // the next join/leave. A failing mutation must not poison the room's queue.
  private async mutate<T>(actor: Principal, roomId: string, work: () => Promise<T>): Promise<T> {
    const key = `${actor.orgId}:${roomId}`;
    const next = (this.mutations.get(key) ?? Promise.resolve()).then(work);
    const tail = next.then(() => undefined, () => undefined);
    this.mutations.set(key, tail);
    try {
      return await next;
    } finally {
      if (this.mutations.get(key) === tail) this.mutations.delete(key);
    }
  }

  async listMeetingPlans(actor: Principal) {
    return this.db.withTenant(actor.orgId, async (tx) => {
      await planViewer(tx, actor);
      const { rows } = await tx.query<PlanRow>(
        `SELECT ${planFields} ${planScope}
           AND p.starts_at + p.duration_minutes * interval '1 minute' > now()
         ORDER BY p.starts_at, p.plan_id`,
        [actor.orgId, actor.userId],
      );
      return { items: rows.map(projectPlan) };
    });
  }

  // Resolve the immutable storage partition from a visible reservation, not
  // client input. Cross-partition reads can only match this account's own plans.
  private planTarget(actor: Principal, planId: string) {
    return this.db.withTenant(actor.orgId, async (tx) => {
      await planViewer(tx, actor);
      const { rows } = await tx.query<{ org_id: string; room_id: string | null }>(
        `SELECT p.org_id, p.room_id ${planScope} AND p.plan_id = $3`,
        [actor.orgId, actor.userId, planId],
      );
      const plan = rows[0];
      if (!plan) missing();
      return { owner: { userId: actor.userId, orgId: toOrgId(plan.org_id) }, roomId: plan.room_id };
    });
  }

  createMeetingPlan(actor: Principal, input: C.MeetingPlanInput) {
    return this.savePlan(actor, input, input.roomId ?? null);
  }

  async updateMeetingPlan(actor: Principal, input: z.infer<typeof C.operations.updateMeetingPlan.in>) {
    const { owner, roomId } = await this.planTarget(actor, input.planId);
    if (input.roomId && input.roomId !== (roomId ?? input.planId)) missing();
    return this.savePlan(owner, input, roomId, input.planId);
  }

  private savePlan(actor: Principal, input: C.MeetingPlanInput, roomId: string | null, planId?: string) {
    const { orgId, userId } = actor;
    const { title, startsAt, durationMinutes, note } = input;
    return this.db.withTenant(orgId, async (tx) => {
      await planViewer(tx, actor);
      // Serialize overlapping bookings even on an empty calendar. Personal
      // bookings share one calendar across the account's workspaces.
      if (roomId === null) {
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('meeting-plan:' || $1, 0))", [userId]);
      } else {
        const member = await tx.query(
          `SELECT 1 FROM workspace_rooms r
             JOIN workspace_room_members viewer ON viewer.org_id = r.org_id AND viewer.room_id = r.room_id
            WHERE r.org_id = $1 AND r.room_id = $2 AND viewer.user_id = $3 AND NOT r.archived
            FOR NO KEY UPDATE OF r FOR SHARE OF viewer`,
          [orgId, roomId, userId],
        );
        if (!member.rows.length) missing();
      }
      const existing = planId ? await ownedPlan(tx, actor, planId, roomId) : null;
      if (Date.parse(startsAt) <= Date.now()) throw new WorkspaceMessagingError("MEETING_PLAN_PAST");
      const conflict = await tx.query(
        `SELECT 1 FROM workspace_meeting_plans
          WHERE ((org_id = $1 AND room_id = $2) OR ($2::uuid IS NULL AND room_id IS NULL AND created_by_user_id = $6))
            AND plan_id IS DISTINCT FROM $3::uuid
            AND starts_at < $4::timestamptz + $5::integer * interval '1 minute'
            AND starts_at + duration_minutes * interval '1 minute' > $4::timestamptz LIMIT 1`,
        [orgId, roomId, planId ?? null, startsAt, durationMinutes, userId],
      );
      if (conflict.rows.length) throw new WorkspaceMessagingError("MEETING_PLAN_CONFLICT");
      const hash = input.password === undefined ? existing?.password_hash ?? null : await hashMeetingPassword(input.password);
      const values = [orgId, roomId, userId, title, startsAt, durationMinutes, note, hash];
      const { rows } = planId
        ? await tx.query<PlanRow>(
            `UPDATE workspace_meeting_plans p SET title = $4, starts_at = $5, duration_minutes = $6, note = $7, password_hash = $8
              WHERE org_id = $1 AND room_id IS NOT DISTINCT FROM $2 AND created_by_user_id = $3 AND plan_id = $9
              RETURNING ${planFields}`, [...values, planId],
          )
        : await tx.query<PlanRow>(
            `INSERT INTO workspace_meeting_plans AS p (org_id, room_id, created_by_user_id, title, starts_at, duration_minutes, note, password_hash)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${planFields}`, values,
          );
      if (!rows[0]) missing();
      return projectPlan(rows[0]);
    });
  }

  async cancelMeetingPlan(actor: Principal, planId: string) {
    const { owner, roomId } = await this.planTarget(actor, planId);
    return this.db.withTenant(owner.orgId, async (tx) => {
      await planViewer(tx, owner);
      await ownedPlan(tx, owner, planId, roomId);
      await removePlan(tx, owner, planId);
      return { ok: true as const };
    });
  }

  async startInstantMeeting(actor: Principal, input: z.infer<typeof C.operations.startInstantMeeting.in>) {
    // Only the server can allocate a signaling key. A regular join can never
    // create or resurrect a standalone meeting, even with a valid old link.
    if (input.planId) {
      const { owner, roomId } = await this.planTarget(actor, input.planId);
      if (roomId !== null) missing();
      return this.join(owner, { ...input, roomId: input.planId, createOnly: true }, true, actor.orgId);
    }
    return this.join(actor, { ...input, roomId: randomUUID(), createOnly: true }, true);
  }

  async meetingIceServers(actor: Principal, { huddleId, joinedAt }: z.infer<typeof C.operations.meetingIceServers.in>) {
    assertPrincipal(actor);
    const guest = guestSeat(actor);
    if (guest && guest.guestMeetingId !== huddleId) missing();
    const live = this.presence.findMeeting(huddleId);
    if (!live?.session.participants.some(p => p.userId === actor.userId && p.joinedAt === joinedAt)) missing();
    if (live.session.distributedVoice) missing();
    return issueMeetingIceServers(huddleId, actor.userId, joinedAt);
  }

  async resolveInstantMeeting(actor: Principal, code: string) {
    assertPrincipal(actor);
    const budget = await this.numberLookups.hit(actor.userId);
    if (!budget.allowed) throw new WorkspaceMessagingError("MEETING_LOOKUP_LIMIT");
    return this.previewNumber(code);
  }

  private previewNumber(code: string) {
    const matches = this.presence.listLiveMeetings().filter(({ session: s }) =>
      s.active && s.meeting && meetingDigits(s.planId ?? s.huddleId) === code,
    );
    if (matches.length > 1) throw new WorkspaceMessagingError("MEETING_PLAN_CONFLICT");
    const live = matches[0]?.session;
    if (!live) missing();
    return { ...projectMeeting(live), participants: [] };
  }

  async previewInstantMeeting(actor: Principal, huddleId: string) {
    assertPrincipal(actor);
    return this.previewLive(huddleId);
  }

  private previewLive(huddleId: string) {
    const live = this.presence.findMeeting(huddleId)?.session;
    if (!live?.active || !live.meeting || live.huddleId !== huddleId) missing();
    return { ...projectMeeting(live), participants: [] };
  }

  async createMeetingGuest(peer: string, input: z.infer<typeof C.operations.createMeetingGuest.in>) {
    // A shared office may open the same high-entropy invite in many browsers.
    // Number searches get the tighter budget, independent of browser storage.
    const limiter = "code" in input ? this.numberLookups : this.guestLinks;
    if (!(await limiter.hit("guest-ip:" + peer)).allowed) throw new WorkspaceMessagingError("MEETING_LOOKUP_LIMIT");
    const preview = "code" in input ? this.previewNumber(input.code) : this.previewLive(input.huddleId);
    return this.presence.temporaryGuests.issue(preview, peer);
  }

  // The alias is always the exact live meeting UUID. It never names a chat
  // room. Resolve only on the server and recheck the UUID inside the queue.
  private routeMeeting(actor: Principal, roomId: string, expectedId?: string) {
    assertPrincipal(actor);
    const guest = guestSeat(actor);
    if (guest && (roomId !== guest.guestMeetingId || expectedId !== guest.guestMeetingId)) missing();
    if (expectedId && expectedId === roomId) {
      const route = this.presence.findMeeting(expectedId);
      if (!route?.session.meeting || !route.session.active) missing();
      return { owner: { ...actor, orgId: toOrgId(route.orgId) }, roomId: route.session.roomId, invited: true };
    }
    return { owner: actor, roomId, invited: false };
  }

  startOrJoinHuddle(actor: Principal, input: z.infer<typeof C.operations.startOrJoinHuddle.in>) {
    return this.join(actor, input, false);
  }

  private async join(
    actor: Principal,
    input: z.infer<typeof C.operations.startOrJoinHuddle.in>,
    createInstant: boolean,
    activeOrg = actor.orgId,
  ) {
    const { password, ...options } = input;
    const { expectedId, record, planId, createOnly } = options;
    const guest = guestSeat(actor);
    if (guest && (createInstant || record !== false || input.theme || input.seatIndex !== undefined)) {
      throw new WorkspaceMessagingError("FORBIDDEN");
    }
    const { owner, roomId, invited } = this.routeMeeting(actor, input.roomId, expectedId);
    const { orgId, userId } = owner;
    const meeting = record !== undefined;
    if (invited && (!meeting || planId || createOnly)) missing();
    const result = await this.mutate(owner, roomId, async () => {
      const current = this.presence.getHuddle(orgId, roomId);
      if ((planId || createOnly) && !meeting) missing();
      if (expectedId && current?.huddleId !== expectedId) missing();
      if (meeting && input.mode !== "video" && input.mode !== "audio") missing();
      if (current && Boolean(current.meeting) !== meeting) missing();
      if (current?.standalone && (!expectedId || planId || createOnly)) missing();
      // Require explicit support before admitting a client that might publish camera video.
      if (!createInstant && !!current?.avatarV2 !== !!input.avatarV2) missing();
      if (!createInstant && !!current?.distributedVoice !== !!input.distributedVoice) missing();
      if (input.distributedVoice && (input.record !== false || planId || input.avatarV2 ||
          (!createInstant && (!current?.standalone || current.mode !== input.mode)))) missing();

      const joined = await this.db.withTenant(orgId, async (tx) => {
        const standalone = createInstant || current?.standalone;
        const room = standalone || invited
          ? { name: "会议", kind: "instant", ...(guest
              ? { display_name: guest.displayName, avatar_url: null }
              : await meetingIdentity(tx, userId)) }
          : (await tx.query<{ name: string; kind: string; display_name: string; avatar_url: string | null }>(
              `SELECT r.name, r.kind, c.display_name, c.avatar_url
                 FROM workspace_rooms r
                 LEFT JOIN credentials c ON c.user_id = $3
                WHERE r.org_id = $1 AND r.room_id = $2 AND NOT r.archived`, [orgId, roomId, userId],
            )).rows[0];
        if (!room) missing();
        const audience = createInstant ? [userId] : await roomAudience(tx, orgId, roomId, current);
        if (!audience.includes(userId) && !(invited && !standalone)) {
          if (!standalone && (meeting || room.kind !== "public_channel")) missing();
          audience.push(userId);
        }
        if (current && (createOnly || (planId && planId !== current.planId))) {
          throw new WorkspaceMessagingError("MEETING_PLAN_CONFLICT");
        }
        // WS transport recovery does not call join again. A second explicit join
        // must not overwrite the active device's recording consent or media state.
        if (meeting && current?.participants.some((p) => p.userId === userId)) {
          throw new WorkspaceMessagingError("MEETING_ALREADY_JOINED");
        }
        // Every explicit admission, including a room member joining without
        // an invitation alias, goes through this check before obtaining a seat.
        if (current?.passwordRequired) {
          const { rows } = await tx.query<{ password_hash: string | null }>(
            `SELECT password_hash FROM workspace_meetings WHERE org_id = $1 AND huddle_id = $2 AND ended_at IS NULL`,
            [orgId, current.huddleId],
          );
          const hash = rows[0]?.password_hash;
          if (hash == null) missing();
          const key = guest ? this.presence.temporaryGuests.passwordKey(userId) : userId;
          try {
            await requireMeetingPassword(hash, password, current.huddleId, key);
          } catch (error) {
            if (guest) this.presence.temporaryGuests.retryPassword(userId);
            throw error;
          }
        }
        const user = { userId, displayName: room.display_name || userId, avatarUrl: room.avatar_url ?? null };
        // Keep account presence and room notifications on the original identity.
        const seat = meeting && input.meetingDisplayName ? { ...user, displayName: input.meetingDisplayName } : user;
        const next = this.presence.prepareHuddleJoin(orgId, roomId, room.name || "私聊讨论室", seat, options);
        if (meeting) {
          if (!current) {
            let hash: string | null;
            if (createInstant) {
              next.huddleId = roomId;
              next.standalone = true;
              if (input.avatarV2 && !planId) next.avatarV2 = true;
              if (input.distributedVoice) next.distributedVoice = true;
            }
            if (planId) {
              await planViewer(tx, actor);
              const plan = await ownedPlan(tx, actor, planId, createInstant ? null : roomId);
              if (plan.startsAt.getTime() + plan.durationMinutes * 60_000 <= Date.now()) {
                throw new WorkspaceMessagingError("MEETING_PLAN_PAST");
              }
              await removePlan(tx, actor, planId);
              next.planId = plan.planId;
              next.title = plan.title;
              hash = plan.password_hash;
            } else {
              hash = await hashMeetingPassword(password);
            }
            if (hash !== null) next.passwordRequired = true;
            await tx.query(
              `INSERT INTO workspace_meetings (org_id, huddle_id, room_id, title, started_by_user_id, started_at, plan_id, password_hash)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
              [orgId, next.huddleId, standalone ? null : roomId, next.title, userId, next.startedAt, next.planId ?? null, hash],
            );
          }
          await tx.query(
            `INSERT INTO workspace_meeting_participants (org_id, huddle_id, user_id, display_name, recording_allowed, joined_at)
             VALUES ($1, $2, $3, $4, $5, now())
             ON CONFLICT (org_id, huddle_id, user_id) DO UPDATE
             SET display_name = EXCLUDED.display_name, recording_allowed = EXCLUDED.recording_allowed, left_at = NULL`,
            [orgId, next.huddleId, userId, seat.displayName, record],
          );
        }
        return { next, user, audience };
      });
      // A personal booking may have been made before switching organizations.
      // Never publish the account's current presence in that old partition.
      this.presence.publishHuddleJoin(orgId, joined.next, joined.user, joined.audience, invited || activeOrg !== orgId);
      return { ...joined, started: !current };
    });

    const { next, started, user, audience } = result;
    if (started && !next.standalone && this.notifications) {
      const kind = next.mode === "3d" ? "3D 空间会议" : next.mode === "video" ? "视频会议" : "语音会议";
      for (const uid of audience) {
        if (uid === userId) continue;
        await this.notifications.publish({
          orgId, userId: uid, kind: "huddle", title: `${user.displayName} 发起了 ${kind}`,
          body: `${next.roomName} · 点击立即加入`,
          sourceKey: `${WORKSPACE_HUDDLE_SOURCE_PREFIX}${roomId}:${next.huddleId}:${uid}`,
          actionable: true,
        }).catch(() => {});
      }
    }
    return invited ? projectMeeting(next) : next;
  }

  // The bearer changes organization before the browser receives its new
  // identity. Accept the old channel address for an existing seat only.
  // Joining still requires the invitation alias or normal room membership.
  private routeSeat(actor: Principal, roomId: string, expectedId?: string) {
    if (guestSeat(actor)) return this.routeMeeting(actor, roomId, expectedId);
    if (expectedId && expectedId !== roomId) {
      const live = this.presence.findMeeting(expectedId);
      if (live && live.orgId !== actor.orgId && live.session.roomId === roomId &&
          live.session.participants.some((p) => p.userId === actor.userId)) {
        return this.routeMeeting(actor, expectedId, expectedId);
      }
    }
    return this.routeMeeting(actor, roomId, expectedId);
  }

  async updateHuddleParticipant(actor: Principal, input: z.infer<typeof C.operations.updateHuddleParticipant.in>) {
    const { expectedId, record } = input;
    if (guestSeat(actor) && (input.moderate || record !== undefined || input.seatIndex !== undefined)) {
      throw new WorkspaceMessagingError("FORBIDDEN");
    }
    const { owner, roomId, invited } = this.routeSeat(actor, input.roomId, expectedId);
    const { orgId, userId } = owner;
    return this.mutate(owner, roomId, async () => {
      const current = this.presence.getHuddle(orgId, roomId);
      const seat = current?.participants.find((p) => p.userId === userId);
      if (!current || !seat || (input.expectedJoinedAt && input.expectedJoinedAt !== seat.joinedAt)) missing();
      if (current.meeting ? expectedId !== current.huddleId || input.mode || input.theme : expectedId || record !== undefined) missing();
      if (current.distributedVoice && (record || (current.mode !== "video" && (input.cameraOn || input.screenSharing)))) {
        throw new WorkspaceMessagingError("FORBIDDEN");
      }
      if (input.moderate && (!current.meeting || (current.hostUserId ?? current.startedByUserId) !== userId ||
          input.moderate.hostJoinedAt !== seat.joinedAt || record !== undefined)) {
        throw new WorkspaceMessagingError("FORBIDDEN");
      }
      const audience = await this.db.withTenant(orgId, async (tx) => {
        const members = await roomAudience(tx, orgId, roomId, current);
        if (record !== undefined) {
          await tx.query(
            `UPDATE workspace_meeting_participants SET recording_allowed = $4
              WHERE org_id = $1 AND huddle_id = $2 AND user_id = $3 AND left_at IS NULL`,
            [orgId, current.huddleId, userId, record],
          );
        }
        return members;
      });
      if (current.meeting && !audience.includes(userId)) this.presence.detachMeetingRoom(current.huddleId, userId);
      const next = this.presence.updateHuddleParticipant(orgId, roomId, userId, input, audience) ?? missing();
      return invited || this.presence.isMeetingGuest(current.huddleId, userId) ? projectMeeting(next) : next;
    });
  }

  leaveHuddle(actor: Principal, roomId: string, expectedId?: string, expectedJoinedAt?: string) {
    // A retry after a successful final departure has no live route.
    if (expectedId === roomId && !this.presence.findMeeting(roomId)) return Promise.resolve({ roomId, huddle: null });
    const route = this.routeSeat(actor, roomId, expectedId);
    return this.depart(route.owner, route.roomId, expectedId, expectedJoinedAt)
      .then((result) => route.invited ? { roomId, huddle: null } : result);
  }

  private depart(actor: Principal, roomId: string, expectedId?: string, expectedJoinedAt?: string, stillAbsent?: () => boolean) {
    const { orgId, userId } = actor;
    return this.mutate(actor, roomId, async () => {
      const current = this.presence.getHuddle(orgId, roomId);
      if (!current || (stillAbsent && !stillAbsent())) return { roomId, huddle: null };
      if (current.meeting ? expectedId !== current.huddleId : expectedId !== undefined) missing();
      const participant = current.participants.find((p) => p.userId === userId);
      if (!participant || (expectedJoinedAt && participant.joinedAt !== expectedJoinedAt)) return { roomId, huddle: null };
      const audience = await this.db.withTenant(orgId, async (tx) => {
        if (current.meeting) {
          if (!meetingSuccessor(current.participants, userId)) {
            await tx.query("UPDATE workspace_meetings SET ended_at = now(), password_hash = NULL WHERE org_id = $1 AND huddle_id = $2 AND ended_at IS NULL",
              [orgId, current.huddleId]);
          } else {
            await tx.query(
              "UPDATE workspace_meeting_participants SET left_at = now() WHERE org_id = $1 AND huddle_id = $2 AND user_id = $3",
              [orgId, current.huddleId, userId],
            );
          }
        }
        return roomAudience(tx, orgId, roomId, current);
      });
      const huddle = this.presence.leaveHuddle(orgId, roomId, userId, audience);
      return { roomId, huddle: audience.includes(userId) ? huddle : null };
    });
  }

  async listActiveHuddles(actor: Principal) {
    const rooms = await this.db.withTenant(actor.orgId, async (tx) => {
      const { rows } = await tx.query<{ room_id: string }>(
        "SELECT room_id FROM workspace_room_members WHERE org_id = $1 AND user_id = $2",
        [actor.orgId, actor.userId],
      );
      return new Set(rows.map((m) => m.room_id));
    });
    const items = this.presence.listActiveHuddles(actor.orgId).filter((s) =>
      !s.standalone && rooms.has(s.roomId) && !this.presence.isMeetingGuest(s.huddleId, actor.userId),
    );
    for (const { orgId, session } of this.presence.listLiveMeetings()) {
      if (!session.participants.some((p) => p.userId === actor.userId)) continue;
      if (session.standalone || orgId !== actor.orgId || !rooms.has(session.roomId) ||
          this.presence.isMeetingGuest(session.huddleId, actor.userId)) items.push(projectMeeting(session));
    }
    return { items };
  }

  // The original storage partition is discovered from this user's own seats,
  // never from a client-supplied organization. Read the report under normal
  // tenant RLS and recheck the same attendee, including for ended calls.
  private attendancePartitions(actor: Principal, huddleId?: string) {
    assertPrincipal(actor);
    if (guestSeat(actor)) missing();
    return this.db.withTenant(actor.orgId, async (tx) => {
      await tx.query("SELECT set_config('app.meeting_user_id', $1, true)", [actor.userId]);
      const { rows } = await tx.query<{ org_id: string }>(
        `SELECT org_id FROM workspace_meeting_participants
          WHERE user_id = $1 AND ($2::uuid IS NULL OR huddle_id = $2)
          GROUP BY org_id ORDER BY max(joined_at) DESC LIMIT 100`, [actor.userId, huddleId ?? null],
      );
      await tx.query("SELECT set_config('app.meeting_user_id', '', true)");
      return rows.map((r) => toOrgId(r.org_id));
    });
  }

  private async attendancePartition(actor: Principal, huddleId: string) {
    const partitions = await this.attendancePartitions(actor, huddleId);
    if (partitions.length !== 1 || !partitions[0]) missing();
    return partitions[0];
  }

  private reportFor(actor: Principal, orgId: string, row: MeetingRow) {
    const route = this.presence.findMeeting(row.huddle_id);
    const live = route?.orgId === orgId ? route.session : null;
    if (live && !row.linked) this.presence.detachMeetingRoom(row.huddle_id, actor.userId);
    const personal = !row.linked || orgId !== actor.orgId || this.presence.isMeetingGuest(row.huddle_id, actor.userId);
    const report = summary(personal ? { ...row, room_id: null } : row, this.registryStartedAt, live);
    const session = !row.ended_at && live?.huddleId === row.huddle_id ? (personal ? projectMeeting(live) : live) : null;
    return { report, session };
  }

  async listMeetings(actor: Principal, roomId?: string) {
    const items: C.MeetingSummary[] = [];
    for (const orgId of await this.attendancePartitions(actor)) {
      const rows = await this.db.withTenant(orgId, async (tx) => (await tx.query<MeetingRow>(
        `${selectMeeting} AND ($3::uuid IS NULL OR m.room_id = $3 OR m.huddle_id = $3) ORDER BY m.started_at DESC LIMIT 100`,
        [orgId, actor.userId, roomId ?? null],
      )).rows);
      for (const row of rows) {
        const { report } = this.reportFor(actor, orgId, row);
        if ((!roomId || report.roomId === roomId) && !leftInstantCall(row, report)) items.push(report);
      }
    }
    return { items: items.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 100) };
  }

  async getMeeting(actor: Principal, huddleId: string, after = 0): Promise<C.MeetingDetail> {
    const guest = guestSeat(actor);
    if (guest) {
      // Never perform a history or transcript read for a temporary seat.
      const live = this.presence.findMeeting(huddleId)?.session;
      if (guest.guestMeetingId !== huddleId || !live?.participants.some((p) => p.userId === actor.userId)) missing();
      const session = projectMeeting(live);
      return {
        huddleId, roomId: huddleId, standalone: true, title: session.title,
        ...(session.planId && { planId: session.planId }),
        startedByUserId: session.startedByUserId, startedAt: session.startedAt, endedAt: null, session,
        participants: session.participants.map(({ userId, displayName }) => ({ userId, displayName })),
        segments: [],
      };
    }
    const orgId = await this.attendancePartition(actor, huddleId);
    return this.db.withTenant(orgId, async (tx) => {
      // Serialize the two reads with this attendee's departure. Do not return
      // segments committed after a leave that raced an in-flight poll.
      const { rows } = await tx.query<MeetingRow>(`${selectMeeting} AND m.huddle_id = $3 FOR SHARE OF me`,
        [orgId, actor.userId, huddleId]);
      const meeting = rows[0];
      if (!meeting) missing();
      const { report, session } = this.reportFor(actor, orgId, meeting);
      if (leftInstantCall(meeting, report)) {
        // The caller may be confirming an exit after a lost HTTP response.
        // Only explicit rejoin or finalization restores access to the report.
        return { ...report, session: null, participants: [], segments: [] };
      }
      const { rows: segments } = await tx.query<C.MeetingSegment>(
        `SELECT s.segment_id AS "segmentId", s.user_id AS "userId", p.display_name AS "displayName",
                s.sequence, s.start_ms AS "startMs", s.end_ms AS "endMs", s.text
           FROM workspace_meeting_segments s
           JOIN workspace_meeting_participants p USING (org_id, huddle_id, user_id)
          WHERE s.org_id = $1 AND s.huddle_id = $2 AND s.sequence > $3
          ORDER BY s.start_ms, s.sequence`, [orgId, huddleId, after],
      );
      return { ...report, session, segments };
    });
  }

  async appendMeetingSegment(actor: Principal, input: z.infer<typeof C.operations.appendMeetingSegment.in>): Promise<C.MeetingSegment> {
    const { userId } = actor;
    const { huddleId, segmentId, startMs, endMs, text } = input;
    const orgId = await this.attendancePartition(actor, huddleId);
    return this.db.withTenant(orgId, async (tx) => {
      // Serialize appends on the meeting row. A cursor can never skip an earlier
      // uncommitted phrase, even if two speakers finish at the same moment.
      const { rows } = await tx.query<{ room_id: string; display_name: string; allowed: boolean; ended_at: Date | null }>(
        `SELECT COALESCE(m.room_id, m.huddle_id) AS room_id, me.display_name, m.ended_at,
                (me.recording_allowed AND me.left_at IS NULL AND
                 (m.ended_at IS NULL OR now() < m.ended_at + $4 * interval '1 millisecond')) AS allowed
           ${meetingScope} AND m.huddle_id = $3 FOR UPDATE OF m, me`,
        [orgId, userId, huddleId, MEETING_FINALIZATION_MS],
      );
      const member = rows[0];
      if (!member) missing();
      const phrase = { segmentId, startMs, endMs, text, userId, displayName: member.display_name };
      const { rows: prior } = await tx.query<{ sequence: number; start_ms: number; end_ms: number; text: string }>(
        `SELECT sequence, start_ms, end_ms, text FROM workspace_meeting_segments
          WHERE org_id = $1 AND huddle_id = $2 AND user_id = $3 AND segment_id = $4`, [orgId, huddleId, userId, segmentId],
      );
      const saved = prior[0];
      if (saved) {
        if (saved.start_ms !== startMs || saved.end_ms !== endMs || saved.text !== text) {
          throw new WorkspaceMessagingError("MESSAGE_ID_CONFLICT");
        }
        return { ...phrase, sequence: saved.sequence };
      }
      const live = this.presence.findMeeting(huddleId)?.session;
      if (!member.allowed || (!member.ended_at && (live?.huddleId !== huddleId || !live.participants.some((p) => p.userId === userId)))) {
        throw new WorkspaceMessagingError("FORBIDDEN");
      }
      const { rows: inserted } = await tx.query<{ sequence: number }>(
        `INSERT INTO workspace_meeting_segments (org_id, huddle_id, user_id, segment_id, start_ms, end_ms, text, sequence)
         VALUES ($1, $2, $3, $4, $5, $6, $7,
                 (SELECT COALESCE(MAX(sequence), 0) + 1 FROM workspace_meeting_segments WHERE org_id = $1 AND huddle_id = $2))
         RETURNING sequence`, [orgId, huddleId, userId, segmentId, startMs, endMs, text],
      );
      return { ...phrase, sequence: inserted[0]!.sequence };
    });
  }

  private meetingRoom(actor: Principal, huddleId: string) {
    const { orgId, userId } = actor;
    return this.db.withTenant(orgId, async (tx) => {
      const { rows } = await tx.query<{ room_id: string }>(
        `SELECT COALESCE(m.room_id, m.huddle_id) AS room_id ${meetingScope} AND m.huddle_id = $3`, [orgId, userId, huddleId],
      );
      if (!rows[0]) missing();
      const route = this.presence.findMeeting(huddleId);
      return route?.orgId === orgId ? route.session.roomId : rows[0].room_id;
    });
  }

  async renameMeeting(actor: Principal, { huddleId, title }: z.infer<typeof C.operations.renameMeeting.in>) {
    const orgId = await this.attendancePartition(actor, huddleId);
    const owner = { orgId, userId: actor.userId };
    const { userId } = actor;
    const roomId = await this.meetingRoom(owner, huddleId);
    return this.mutate(owner, roomId, async () => {
      // Check the host after queued departures and only publish to this exact
      // meeting. The same room may already be hosting another discussion.
      const current = this.presence.getHuddle(orgId, roomId);
      const live = current?.huddleId === huddleId ? current : null;
      const audience = await this.db.withTenant(orgId, async (tx) => {
        const { rows } = await tx.query<Pick<MeetingRow, "started_by_user_id" | "ended_at">>(
          `SELECT m.started_by_user_id, m.ended_at ${meetingScope} AND m.huddle_id = $3 FOR UPDATE OF m`,
          [orgId, userId, huddleId],
        );
        const meeting = rows[0];
        if (!meeting || (!live && !meeting.ended_at)) missing();
        if ((live?.hostUserId ?? meeting.started_by_user_id) !== userId) throw new WorkspaceMessagingError("FORBIDDEN");
        await tx.query("UPDATE workspace_meetings SET title = $3 WHERE org_id = $1 AND huddle_id = $2", [orgId, huddleId, title]);
        return live ? roomAudience(tx, orgId, roomId, live) : [];
      });
      if (live) this.presence.publishMeetingTitle(orgId, live, title, audience);
      return { title };
    });
  }

  async endMeeting(actor: Principal, huddleId: string) {
    const orgId = await this.attendancePartition(actor, huddleId);
    const owner = { orgId, userId: actor.userId };
    const { userId } = actor;
    const roomId = await this.meetingRoom(owner, huddleId);
    await this.mutate(owner, roomId, async () => {
      const live = this.presence.getHuddle(orgId, roomId);
      if (live?.huddleId !== huddleId) return;
      // A concurrent leave can transfer host control while this request is queued.
      if ((live.hostUserId ?? live.startedByUserId) !== userId) throw new WorkspaceMessagingError("FORBIDDEN");
      const audience = await this.db.withTenant(orgId, async (tx) => {
        await tx.query(
          "UPDATE workspace_meetings SET ended_at = now(), password_hash = NULL WHERE org_id = $1 AND huddle_id = $2 AND ended_at IS NULL",
          [orgId, huddleId],
        );
        return roomAudience(tx, orgId, roomId, live);
      });
      this.presence.endHuddle(orgId, roomId, audience);
    });
    return this.getMeeting(actor, huddleId);
  }
}
