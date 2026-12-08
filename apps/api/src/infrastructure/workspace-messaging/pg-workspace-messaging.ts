import { randomUUID } from "node:crypto";
import type { workspaceMessaging as C } from "@repo/contracts";
import { WORKSPACE_HUDDLE_SOURCE_PREFIX, WORKSPACE_MESSAGE_SOURCE_PREFIX } from "@repo/contracts/notifications";
import type { z } from "zod";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { NotificationPublisher } from "../../application/notifications/notification-center";
import {
  slugifyChannelName,
  WorkspaceMessagingError,
  type WorkspaceMessaging,
} from "../../application/workspace-messaging/messaging";
import type { WorkspacePresenceRegistry } from "../../application/workspace-messaging/presence-registry";
import type { Principal } from "../../domain/principal";

interface MessageRow {
  message_id: string;
  room_id: string;
  author_user_id: string;
  author_display_name: string | null;
  author_avatar_url: string | null;
  sequence: number;
  text: string;
  parent_message_id: string | null;
  mentioned_user_ids: string[] | null;
  attachments: unknown;
  created_at: Date;
  edited_at: Date | null;
  deleted_at: Date | null;
  pinned_at: Date | null;
  pinned_by_user_id: string | null;
  reply_count?: string | number;
  last_reply_at?: Date | null;
  saved?: boolean;
  room_name?: string | null;
}

interface ReactionRow {
  message_id: string;
  emoji: string;
  user_id: string;
}

interface MemberRow {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  role: "owner" | "member";
  joined_at: Date;
}

interface RoomRow {
  room_id: string;
  kind: "direct" | "public_channel" | "private_channel" | "collaboration";
  slug: string | null;
  name: string;
  topic: string;
  description: string;
  archived: boolean;
  created_at: Date;
  member_count: string | number;
  is_member: boolean;
  notification_mode: "all" | "mentions" | "muted" | null;
  unread_count: string | number;
}

function groupReactions(rows: ReactionRow[]): Map<string, z.infer<typeof C.MessageReactionSummary>[]> {
  const byMsg = new Map<string, Map<string, string[]>>();
  for (const row of rows) {
    let emojiMap = byMsg.get(row.message_id);
    if (!emojiMap) {
      emojiMap = new Map();
      byMsg.set(row.message_id, emojiMap);
    }
    let users = emojiMap.get(row.emoji);
    if (!users) {
      users = [];
      emojiMap.set(row.emoji, users);
    }
    users.push(row.user_id);
  }
  const result = new Map<string, z.infer<typeof C.MessageReactionSummary>[]>();
  for (const [msgId, emojiMap] of byMsg.entries()) {
    result.set(
      msgId,
      [...emojiMap.entries()].map(([emoji, userIds]) => ({ emoji, count: userIds.length, userIds })),
    );
  }
  return result;
}

function projectMessage(
  row: MessageRow,
  reactions?: z.infer<typeof C.MessageReactionSummary>[],
): z.infer<typeof C.WorkspaceMessage> {
  const attachments = Array.isArray(row.attachments) ? row.attachments : [];
  return {
    messageId: row.message_id,
    roomId: row.room_id,
    authorUserId: row.author_user_id,
    authorDisplayName: row.author_display_name ?? row.author_user_id,
    authorAvatarUrl: row.author_avatar_url ?? null,
    sequence: row.sequence,
    text: row.deleted_at ? "[消息已撤回]" : row.text,
    createdAt: row.created_at.toISOString(),
    editedAt: row.edited_at ? row.edited_at.toISOString() : null,
    deletedAt: row.deleted_at ? row.deleted_at.toISOString() : null,
    parentMessageId: row.parent_message_id ?? null,
    replyCount: row.reply_count !== undefined ? Number(row.reply_count) : 0,
    lastReplyAt: row.last_reply_at ? row.last_reply_at.toISOString() : null,
    pinnedAt: row.pinned_at ? row.pinned_at.toISOString() : null,
    pinnedByUserId: row.pinned_by_user_id ?? null,
    mentionedUserIds: row.mentioned_user_ids ?? [],
    reactions: reactions ?? [],
    attachments: attachments as z.infer<typeof C.MessageAttachmentCard>[],
    saved: Boolean(row.saved),
  };
}

export class PgWorkspaceMessaging implements WorkspaceMessaging {
  constructor(
    private readonly db: DatabasePort,
    private readonly presence: WorkspacePresenceRegistry,
    private readonly notifications?: NotificationPublisher,
  ) {}

  private colleagueWithPresence(orgId: string, userId: string, displayName: string, avatarUrl: string | null) {
    const live = this.presence.getPresence(orgId, userId);
    return {
      userId,
      displayName,
      avatarUrl,
      presence: live?.presence ?? ("offline" as const),
      statusEmoji: live?.statusEmoji ?? null,
      statusText: live?.statusText ?? null,
      lastActiveAt: live?.lastActiveAt ?? null,
    };
  }

  private async requireMembership(session: TenantSession, actor: Principal) {
    const { rows } = await session.query(
      "SELECT 1 FROM org_memberships WHERE org_id = $1 AND user_id = $2",
      [actor.orgId, actor.userId],
    );
    if (!rows.length) throw new WorkspaceMessagingError("NO_ORGANIZATION_ACCESS");
  }

  private async requireRoomAccess(session: TenantSession, actor: Principal, roomId: string) {
    const { rows } = await session.query<{
      room_id: string;
      kind: RoomRow["kind"];
      name: string;
      role: "owner" | "member" | null;
      archived: boolean;
    }>(
      `SELECT r.room_id, r.kind, r.name, r.archived, m.role
         FROM workspace_rooms r
         LEFT JOIN workspace_room_members m
           ON m.org_id = r.org_id AND m.room_id = r.room_id AND m.user_id = $3
        WHERE r.org_id = $1 AND r.room_id = $2`,
      [actor.orgId, roomId, actor.userId],
    );
    const row = rows[0];
    if (!row) throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
    if (!row.role && row.kind !== "public_channel") {
      throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
    }
    return row;
  }

  private async loadReactionsForMessages(session: TenantSession, orgId: string, roomId: string, messageIds: string[]) {
    if (messageIds.length === 0) return new Map<string, z.infer<typeof C.MessageReactionSummary>[]>();
    const { rows } = await session.query<ReactionRow>(
      `SELECT message_id, emoji, user_id
         FROM workspace_message_reactions
        WHERE org_id = $1 AND room_id = $2 AND message_id = ANY($3::uuid[])
        ORDER BY created_at ASC`,
      [orgId, roomId, messageIds],
    );
    return groupReactions(rows);
  }

  private async loadLastMessage(session: TenantSession, orgId: string, roomId: string) {
    const { rows } = await session.query<MessageRow>(
      `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
              c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
              m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
              m.pinned_at, m.pinned_by_user_id
         FROM workspace_messages m
         LEFT JOIN credentials c ON c.user_id = m.author_user_id
        WHERE m.org_id = $1 AND m.room_id = $2 AND m.parent_message_id IS NULL
        ORDER BY m.sequence DESC LIMIT 1`,
      [orgId, roomId],
    );
    return rows[0] ? projectMessage(rows[0]) : null;
  }

  async isRoomMember(actor: Principal, roomId: string): Promise<boolean> {
    return this.db.withTenant(actor.orgId, async (session) => {
      const { rows } = await session.query(
        `SELECT 1 FROM workspace_rooms r
           LEFT JOIN workspace_room_members m
             ON m.org_id = r.org_id AND m.room_id = r.room_id AND m.user_id = $3
          WHERE r.org_id = $1 AND r.room_id = $2 AND (m.user_id IS NOT NULL OR r.kind = 'public_channel')`,
        [actor.orgId, roomId, actor.userId],
      );
      return rows.length > 0;
    });
  }

  async listDirectRooms(actor: Principal, query: z.infer<typeof C.operations.listDirectRooms.in>) {
    const limit = query.limit ?? 50;
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireMembership(session, actor);
      const { rows } = await session.query<{
        room_id: string;
        peer_user_id: string;
        display_name: string;
        avatar_url: string | null;
        notification_mode: "all" | "mentions" | "muted";
        unread_count: string;
      }>(
        `SELECT r.room_id,
                CASE WHEN r.direct_low = $2 THEN r.direct_high ELSE r.direct_low END AS peer_user_id,
                c.display_name,
                c.avatar_url,
                COALESCE(m.notification_mode, 'all') AS notification_mode,
                COALESCE((
                  SELECT count(*) FROM workspace_messages msg
                  WHERE msg.org_id = r.org_id AND msg.room_id = r.room_id
                    AND msg.parent_message_id IS NULL
                    AND msg.author_user_id <> $2
                    AND msg.sequence > COALESCE(rd.through_sequence, 0)
                ), 0)::text AS unread_count
           FROM workspace_rooms r
           JOIN workspace_room_members m ON m.org_id = r.org_id AND m.room_id = r.room_id AND m.user_id = $2
           JOIN credentials c ON c.user_id = CASE WHEN r.direct_low = $2 THEN r.direct_high ELSE r.direct_low END
           LEFT JOIN workspace_room_reads rd ON rd.org_id = r.org_id AND rd.room_id = r.room_id AND rd.user_id = $2
          WHERE r.org_id = $1 AND r.kind = 'direct'
            AND ($3::text IS NULL OR r.room_id::text > $3)
          ORDER BY r.created_at DESC, r.room_id
          LIMIT $4`,
        [actor.orgId, actor.userId, query.cursor ?? null, limit + 1],
      );

      const sliced = rows.slice(0, limit);
      const items = await Promise.all(
        sliced.map(async (row) => {
          const lastMessage = await this.loadLastMessage(session, actor.orgId, row.room_id);
          const huddle = this.presence.getHuddle(actor.orgId, row.room_id);
          return {
            roomId: row.room_id,
            peer: this.colleagueWithPresence(actor.orgId, row.peer_user_id, row.display_name, row.avatar_url),
            lastMessage,
            unreadCount: Number(row.unread_count ?? 0),
            notificationMode: row.notification_mode,
            activeHuddleCount: huddle?.participants.length ?? 0,
          };
        }),
      );
      items.sort((a, b) => {
        const ta = a.lastMessage ? Date.parse(a.lastMessage.createdAt) : 0;
        const tb = b.lastMessage ? Date.parse(b.lastMessage.createdAt) : 0;
        return tb - ta;
      });
      const totalUnread = items.reduce((acc, item) => acc + item.unreadCount, 0);
      return {
        items,
        nextCursor: rows.length > limit ? sliced.at(-1)!.room_id : null,
        totalUnread,
      };
    });
  }

  async openDirectRoom(actor: Principal, peerUserId: string) {
    if (peerUserId === actor.userId) throw new WorkspaceMessagingError("SELF_TARGET");
    return this.db.withTenant(actor.orgId, async (session) => {
      const { rows: members } = await session.query<{ user_id: string; display_name: string; avatar_url: string | null }>(
        `SELECT m.user_id, c.display_name, c.avatar_url
           FROM org_memberships m
           JOIN credentials c ON c.user_id = m.user_id
          WHERE m.org_id = $1 AND m.user_id IN ($2, $3)
          ORDER BY m.user_id COLLATE "C"`,
        [actor.orgId, actor.userId, peerUserId],
      );
      if (members.length !== 2) throw new WorkspaceMessagingError("COLLEAGUE_NOT_FOUND");
      const [low, high] = members;
      const peer = members.find((m) => m.user_id === peerUserId)!;

      const existing = await session.query<{ room_id: string }>(
        `SELECT room_id FROM workspace_rooms
          WHERE org_id = $1 AND kind = 'direct' AND direct_low = $2 AND direct_high = $3`,
        [actor.orgId, low!.user_id, high!.user_id],
      );
      let roomId = existing.rows[0]?.room_id;
      if (!roomId) {
        roomId = randomUUID();
        const inserted = await session.query<{ room_id: string }>(
          `INSERT INTO workspace_rooms (org_id, room_id, kind, name, direct_low, direct_high, created_by_user_id)
           VALUES ($1, $2, 'direct', '', $3, $4, $5)
           ON CONFLICT (org_id, direct_low, direct_high) WHERE kind = 'direct' DO UPDATE SET name = workspace_rooms.name
           RETURNING room_id`,
          [actor.orgId, roomId, low!.user_id, high!.user_id, actor.userId],
        );
        roomId = inserted.rows[0]!.room_id;
        await session.query(
          `INSERT INTO workspace_room_members (org_id, room_id, user_id, role)
           VALUES ($1, $2, $3, 'member'), ($1, $2, $4, 'member')
           ON CONFLICT DO NOTHING`,
          [actor.orgId, roomId, low!.user_id, high!.user_id],
        );
      }
      return {
        roomId,
        peer: this.colleagueWithPresence(actor.orgId, peer.user_id, peer.display_name, peer.avatar_url),
      };
    });
  }

  async listChannels(actor: Principal, query: z.infer<typeof C.operations.listChannels.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireMembership(session, actor);
      const { rows } = await session.query<RoomRow>(
        `SELECT r.room_id, r.kind, r.slug, r.name, r.topic, r.description, r.archived, r.created_at,
                (SELECT count(*) FROM workspace_room_members mm WHERE mm.org_id = r.org_id AND mm.room_id = r.room_id) AS member_count,
                (me.user_id IS NOT NULL) AS is_member,
                me.notification_mode,
                COALESCE((
                  SELECT count(*) FROM workspace_messages msg
                  WHERE msg.org_id = r.org_id AND msg.room_id = r.room_id
                    AND msg.parent_message_id IS NULL
                    AND msg.author_user_id <> $2
                    AND msg.sequence > COALESCE(rd.through_sequence, 0)
                ), 0) AS unread_count
           FROM workspace_rooms r
           LEFT JOIN workspace_room_members me ON me.org_id = r.org_id AND me.room_id = r.room_id AND me.user_id = $2
           LEFT JOIN workspace_room_reads rd ON rd.org_id = r.org_id AND rd.room_id = r.room_id AND rd.user_id = $2
          WHERE r.org_id = $1
            AND r.kind IN ('public_channel', 'private_channel')
            AND ($3::boolean OR NOT r.archived)
            AND (me.user_id IS NOT NULL OR ($4::boolean AND r.kind = 'public_channel'))
          ORDER BY r.name ASC`,
        [actor.orgId, actor.userId, Boolean(query.includeArchived), Boolean(query.includeAllPublic)],
      );

      const items = await Promise.all(
        rows.map(async (row) => {
          const lastMessage = row.is_member ? await this.loadLastMessage(session, actor.orgId, row.room_id) : null;
          const huddle = this.presence.getHuddle(actor.orgId, row.room_id);
          return {
            roomId: row.room_id,
            kind: row.kind as "public_channel" | "private_channel",
            slug: row.slug ?? slugifyChannelName(row.name),
            name: row.name,
            topic: row.topic,
            description: row.description,
            archived: row.archived,
            memberCount: Number(row.member_count ?? 0),
            isMember: Boolean(row.is_member),
            notificationMode: (row.notification_mode ?? "all") as "all" | "mentions" | "muted",
            lastMessage,
            unreadCount: row.is_member ? Number(row.unread_count ?? 0) : 0,
            activeHuddleCount: huddle?.participants.length ?? 0,
            createdAt: row.created_at.toISOString(),
          };
        }),
      );
      const totalUnread = items.reduce((acc, ch) => acc + ch.unreadCount, 0);
      return { items, totalUnread };
    });
  }

  async createChannel(actor: Principal, input: z.infer<typeof C.operations.createChannel.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireMembership(session, actor);
      const slug = slugifyChannelName(input.name);
      const conflict = await session.query(
        `SELECT 1 FROM workspace_rooms
          WHERE org_id = $1 AND kind IN ('public_channel', 'private_channel') AND lower(slug) = lower($2)`,
        [actor.orgId, slug],
      );
      if (conflict.rows.length > 0) throw new WorkspaceMessagingError("CHANNEL_NAME_CONFLICT");

      const roomId = randomUUID();
      const { rows } = await session.query<{ created_at: Date }>(
        `INSERT INTO workspace_rooms (org_id, room_id, kind, slug, name, topic, description, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING created_at`,
        [actor.orgId, roomId, input.kind, slug, input.name.trim(), input.topic ?? "", input.description ?? "", actor.userId],
      );

      await session.query(
        `INSERT INTO workspace_room_members (org_id, room_id, user_id, role)
         VALUES ($1, $2, $3, 'owner') ON CONFLICT DO NOTHING`,
        [actor.orgId, roomId, actor.userId],
      );

      const invitees = (input.memberUserIds ?? []).filter((id) => id !== actor.userId);
      for (const uid of invitees) {
        await session.query(
          `INSERT INTO workspace_room_members (org_id, room_id, user_id, role)
           SELECT $1, $2, m.user_id, 'member' FROM org_memberships m
            WHERE m.org_id = $1 AND m.user_id = $3
           ON CONFLICT DO NOTHING`,
          [actor.orgId, roomId, uid],
        );
      }

      const memberCountRes = await session.query<{ n: string }>(
        "SELECT count(*)::text AS n FROM workspace_room_members WHERE org_id = $1 AND room_id = $2",
        [actor.orgId, roomId],
      );

      return {
        roomId,
        kind: input.kind,
        slug,
        name: input.name.trim(),
        topic: input.topic ?? "",
        description: input.description ?? "",
        archived: false,
        memberCount: Number(memberCountRes.rows[0]?.n ?? 1),
        isMember: true,
        notificationMode: "all" as const,
        lastMessage: null,
        unreadCount: 0,
        activeHuddleCount: 0,
        createdAt: rows[0]!.created_at.toISOString(),
      };
    });
  }

  async updateChannel(actor: Principal, input: z.infer<typeof C.operations.updateChannel.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      const access = await this.requireRoomAccess(session, actor, input.roomId);
      if (!access.role) throw new WorkspaceMessagingError("FORBIDDEN");
      const nextSlug = input.name ? slugifyChannelName(input.name) : undefined;
      await session.query(
        `UPDATE workspace_rooms
            SET name = COALESCE($3, name),
                slug = COALESCE($4, slug),
                topic = COALESCE($5, topic),
                description = COALESCE($6, description),
                archived = COALESCE($7, archived)
          WHERE org_id = $1 AND room_id = $2`,
        [actor.orgId, input.roomId, input.name ?? null, nextSlug ?? null, input.topic ?? null, input.description ?? null, input.archived ?? null],
      );
      const list = await this.listChannels(actor, { includeAllPublic: true, includeArchived: true });
      const found = list.items.find((c) => c.roomId === input.roomId);
      if (!found) throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
      return found;
    });
  }

  async joinChannel(actor: Principal, roomId: string) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireMembership(session, actor);
      const { rows } = await session.query<{ kind: RoomRow["kind"] }>(
        "SELECT kind FROM workspace_rooms WHERE org_id = $1 AND room_id = $2",
        [actor.orgId, roomId],
      );
      if (!rows[0]) throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
      if (rows[0].kind !== "public_channel") throw new WorkspaceMessagingError("FORBIDDEN");
      await session.query(
        `INSERT INTO workspace_room_members (org_id, room_id, user_id, role)
         VALUES ($1, $2, $3, 'member') ON CONFLICT DO NOTHING`,
        [actor.orgId, roomId, actor.userId],
      );
      const list = await this.listChannels(actor, { includeAllPublic: true, includeArchived: true });
      const found = list.items.find((c) => c.roomId === roomId);
      if (!found) throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
      return found;
    });
  }

  async leaveChannel(actor: Principal, roomId: string): Promise<{ ok: true }> {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, roomId);
      await session.query(
        "DELETE FROM workspace_room_members WHERE org_id = $1 AND room_id = $2 AND user_id = $3",
        [actor.orgId, roomId, actor.userId],
      );
      return { ok: true };
    });
  }

  async listChannelMembers(actor: Principal, roomId: string) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, roomId);
      const { rows } = await session.query<MemberRow>(
        `SELECT m.user_id, c.display_name, c.avatar_url, m.role, m.joined_at
           FROM workspace_room_members m
           JOIN credentials c ON c.user_id = m.user_id
          WHERE m.org_id = $1 AND m.room_id = $2
          ORDER BY (m.role = 'owner') DESC, c.display_name ASC`,
        [actor.orgId, roomId],
      );
      return {
        items: rows.map((r) => ({
          userId: r.user_id,
          displayName: r.display_name,
          avatarUrl: r.avatar_url,
          presence: this.presence.getPresence(actor.orgId, r.user_id)?.presence ?? ("offline" as const),
          role: r.role,
          joinedAt: r.joined_at.toISOString(),
        })),
      };
    });
  }

  async inviteChannelMember(actor: Principal, input: z.infer<typeof C.operations.inviteChannelMember.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      const access = await this.requireRoomAccess(session, actor, input.roomId);
      if (!access.role) throw new WorkspaceMessagingError("FORBIDDEN");
      const { rows: target } = await session.query<{ user_id: string; display_name: string; avatar_url: string | null }>(
        `SELECT m.user_id, c.display_name, c.avatar_url
           FROM org_memberships m JOIN credentials c ON c.user_id = m.user_id
          WHERE m.org_id = $1 AND m.user_id = $2`,
        [actor.orgId, input.userId],
      );
      if (!target[0]) throw new WorkspaceMessagingError("COLLEAGUE_NOT_FOUND");
      const { rows } = await session.query<{ joined_at: Date }>(
        `INSERT INTO workspace_room_members (org_id, room_id, user_id, role)
         VALUES ($1, $2, $3, 'member')
         ON CONFLICT (org_id, room_id, user_id) DO UPDATE SET role = workspace_room_members.role
         RETURNING joined_at`,
        [actor.orgId, input.roomId, input.userId],
      );
      return {
        userId: target[0].user_id,
        displayName: target[0].display_name,
        avatarUrl: target[0].avatar_url,
        presence: this.presence.getPresence(actor.orgId, target[0].user_id)?.presence ?? ("offline" as const),
        role: "member" as const,
        joinedAt: rows[0]!.joined_at.toISOString(),
      };
    });
  }

  async setRoomNotificationMode(actor: Principal, input: z.infer<typeof C.operations.setRoomNotificationMode.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      await session.query(
        `UPDATE workspace_room_members SET notification_mode = $4
          WHERE org_id = $1 AND room_id = $2 AND user_id = $3`,
        [actor.orgId, input.roomId, actor.userId, input.mode],
      );
      return { roomId: input.roomId, mode: input.mode };
    });
  }

  async listMessages(actor: Principal, query: z.infer<typeof C.operations.listMessages.in>) {
    const limit = query.limit ?? 50;
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, query.roomId);
      const isAfter = "afterSequence" in query;
      const parentId = query.parentMessageId ?? null;
      const pinnedOnly = !isAfter && Boolean(query.pinnedOnly);

      const { rows } = await session.query<MessageRow>(
        `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
                c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
                m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
                m.pinned_at, m.pinned_by_user_id,
                (SELECT count(*) FROM workspace_messages rep WHERE rep.org_id = m.org_id AND rep.room_id = m.room_id AND rep.parent_message_id = m.message_id) AS reply_count,
                (SELECT max(rep.created_at) FROM workspace_messages rep WHERE rep.org_id = m.org_id AND rep.room_id = m.room_id AND rep.parent_message_id = m.message_id) AS last_reply_at,
                (sv.message_id IS NOT NULL) AS saved
           FROM workspace_messages m
           LEFT JOIN credentials c ON c.user_id = m.author_user_id
           LEFT JOIN workspace_saved_messages sv ON sv.org_id = m.org_id AND sv.user_id = $3 AND sv.room_id = m.room_id AND sv.message_id = m.message_id
          WHERE m.org_id = $1 AND m.room_id = $2
            AND (($4::uuid IS NULL AND m.parent_message_id IS NULL) OR m.parent_message_id = $4::uuid)
            AND ($5::boolean = false OR m.pinned_at IS NOT NULL)
            AND ($6::int IS NULL OR m.sequence > $6::int)
            AND ($7::int IS NULL OR m.sequence < $7::int)
          ORDER BY m.sequence ${isAfter ? "ASC" : "DESC"}
          LIMIT $8`,
        [
          actor.orgId,
          query.roomId,
          actor.userId,
          parentId,
          pinnedOnly,
          isAfter ? query.afterSequence : null,
          !isAfter ? (query.beforeSequence ?? null) : null,
          limit + 1,
        ],
      );

      const hasMore = rows.length > limit;
      const sliced = rows.slice(0, limit);
      if (!isAfter) sliced.reverse();
      const reactionMap = await this.loadReactionsForMessages(
        session,
        actor.orgId,
        query.roomId,
        sliced.map((r) => r.message_id),
      );
      return {
        items: sliced.map((r) => projectMessage(r, reactionMap.get(r.message_id))),
        hasMore,
      };
    });
  }

  async sendMessage(actor: Principal, input: z.infer<typeof C.operations.sendMessage.in>) {
    const result = await this.db.withTenant(actor.orgId, async (session) => {
      const access = await this.requireRoomAccess(session, actor, input.roomId);

      // Auto-join public channel when posting
      if (!access.role && access.kind === "public_channel") {
        await session.query(
          `INSERT INTO workspace_room_members (org_id, room_id, user_id, role)
           VALUES ($1, $2, $3, 'member') ON CONFLICT DO NOTHING`,
          [actor.orgId, input.roomId, actor.userId],
        );
      }

      // Idempotent clientMessageId check
      const existing = await session.query<MessageRow>(
        `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
                c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
                m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
                m.pinned_at, m.pinned_by_user_id
           FROM workspace_messages m
           LEFT JOIN credentials c ON c.user_id = m.author_user_id
          WHERE m.org_id = $1 AND m.room_id = $2 AND m.author_user_id = $3 AND m.client_message_id = $4`,
        [actor.orgId, input.roomId, actor.userId, input.clientMessageId],
      );
      if (existing.rows[0]) {
        return { message: projectMessage(existing.rows[0]), roomName: access.name, roomKind: access.kind, recipients: [] as { userId: string; notificationMode: string }[], duplicate: true };
      }

      // Lock room row to allocate monotonic sequence
      await session.query(
        "SELECT 1 FROM workspace_rooms WHERE org_id = $1 AND room_id = $2 FOR UPDATE",
        [actor.orgId, input.roomId],
      );
      const seqRes = await session.query<{ next_seq: number }>(
        "SELECT COALESCE(MAX(sequence), 0) + 1 AS next_seq FROM workspace_messages WHERE org_id = $1 AND room_id = $2",
        [actor.orgId, input.roomId],
      );
      const sequence = Number(seqRes.rows[0]?.next_seq ?? 1);
      const messageId = randomUUID();

      const inserted = await session.query<{ created_at: Date }>(
        `INSERT INTO workspace_messages
           (org_id, room_id, message_id, client_message_id, author_user_id, sequence, text, parent_message_id, mentioned_user_ids, attachments)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
         RETURNING created_at`,
        [
          actor.orgId,
          input.roomId,
          messageId,
          input.clientMessageId,
          actor.userId,
          sequence,
          input.text,
          input.parentMessageId ?? null,
          input.mentionedUserIds ?? [],
          JSON.stringify(input.attachments ?? []),
        ],
      );

      // Advance author's own read watermark
      await session.query(
        `INSERT INTO workspace_room_reads (org_id, room_id, user_id, through_sequence, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (org_id, room_id, user_id) DO UPDATE
           SET through_sequence = GREATEST(workspace_room_reads.through_sequence, EXCLUDED.through_sequence), updated_at = now()`,
        [actor.orgId, input.roomId, actor.userId, sequence],
      );

      const authorRes = await session.query<{ display_name: string; avatar_url: string | null }>(
        "SELECT display_name, avatar_url FROM credentials WHERE user_id = $1",
        [actor.userId],
      );
      const authorDisplayName = authorRes.rows[0]?.display_name ?? actor.userId;
      const authorAvatarUrl = authorRes.rows[0]?.avatar_url ?? null;

      const membersRes = await session.query<{ user_id: string; notification_mode: string }>(
        `SELECT user_id, notification_mode FROM workspace_room_members
          WHERE org_id = $1 AND room_id = $2 AND user_id <> $3`,
        [actor.orgId, input.roomId, actor.userId],
      );

      const message: z.infer<typeof C.WorkspaceMessage> = {
        messageId,
        roomId: input.roomId,
        authorUserId: actor.userId,
        authorDisplayName,
        authorAvatarUrl,
        sequence,
        text: input.text,
        createdAt: inserted.rows[0]!.created_at.toISOString(),
        editedAt: null,
        deletedAt: null,
        parentMessageId: input.parentMessageId ?? null,
        replyCount: 0,
        lastReplyAt: null,
        pinnedAt: null,
        pinnedByUserId: null,
        mentionedUserIds: input.mentionedUserIds ?? [],
        reactions: [],
        attachments: input.attachments ?? [],
        saved: false,
      };

      return {
        message,
        roomName: access.name,
        roomKind: access.kind,
        recipients: membersRes.rows.map((r) => ({ userId: r.user_id, notificationMode: r.notification_mode })),
        duplicate: false,
      };
    });

    if (!result.duplicate) {
      this.presence.emit(actor.orgId, {
        type: "message-committed",
        roomId: input.roomId,
        throughSequence: result.message.sequence,
      });

      if (this.notifications) {
        const mentionedSet = new Set(input.mentionedUserIds ?? []);
        const preview = input.text.length > 140 ? `${input.text.slice(0, 140)}…` : input.text;
        const senderName = result.message.authorDisplayName ?? actor.userId;
        for (const recipient of result.recipients) {
          if (recipient.notificationMode === "muted") continue;
          const isMentioned = mentionedSet.has(recipient.userId);
          if (recipient.notificationMode === "mentions" && !isMentioned) continue;
          const isDirect = result.roomKind === "direct";
          if (!isDirect && !isMentioned && recipient.notificationMode !== "all") continue;
          await this.notifications.publish({
            orgId: actor.orgId,
            userId: recipient.userId,
            kind: isMentioned ? "mention" : "message",
            title: isMentioned
              ? `${senderName} 在 ${result.roomName ? `#${result.roomName}` : "私聊"} 中提及了你`
              : isDirect
                ? `${senderName} 发来一条新消息`
                : `#${result.roomName} · ${senderName}`,
            body: preview,
            sourceKey: `${WORKSPACE_MESSAGE_SOURCE_PREFIX}${input.roomId}:${result.message.messageId}:${recipient.userId}`,
            actionable: false,
          }).catch(() => {});
        }
      }
    }

    return result.message;
  }

  async editMessage(actor: Principal, input: z.infer<typeof C.operations.editMessage.in>) {
    const updated = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const { rows } = await session.query<{ author_user_id: string }>(
        "SELECT author_user_id FROM workspace_messages WHERE org_id = $1 AND room_id = $2 AND message_id = $3 AND deleted_at IS NULL",
        [actor.orgId, input.roomId, input.messageId],
      );
      if (!rows[0]) throw new WorkspaceMessagingError("MESSAGE_NOT_FOUND");
      if (rows[0].author_user_id !== actor.userId) throw new WorkspaceMessagingError("FORBIDDEN");

      await session.query(
        "UPDATE workspace_messages SET text = $4, edited_at = now() WHERE org_id = $1 AND room_id = $2 AND message_id = $3",
        [actor.orgId, input.roomId, input.messageId, input.text],
      );
      const refreshed = await session.query<MessageRow>(
        `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
                c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
                m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
                m.pinned_at, m.pinned_by_user_id
           FROM workspace_messages m LEFT JOIN credentials c ON c.user_id = m.author_user_id
          WHERE m.org_id = $1 AND m.room_id = $2 AND m.message_id = $3`,
        [actor.orgId, input.roomId, input.messageId],
      );
      const reactions = await this.loadReactionsForMessages(session, actor.orgId, input.roomId, [input.messageId]);
      return projectMessage(refreshed.rows[0]!, reactions.get(input.messageId));
    });
    this.presence.emit(actor.orgId, { type: "message-updated", roomId: input.roomId, messageId: input.messageId, action: "edited" });
    return updated;
  }

  async deleteMessage(actor: Principal, input: z.infer<typeof C.operations.deleteMessage.in>) {
    const updated = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const { rows } = await session.query<{ author_user_id: string }>(
        "SELECT author_user_id FROM workspace_messages WHERE org_id = $1 AND room_id = $2 AND message_id = $3",
        [actor.orgId, input.roomId, input.messageId],
      );
      if (!rows[0]) throw new WorkspaceMessagingError("MESSAGE_NOT_FOUND");
      if (rows[0].author_user_id !== actor.userId) throw new WorkspaceMessagingError("FORBIDDEN");

      await session.query(
        "UPDATE workspace_messages SET deleted_at = now(), pinned_at = NULL WHERE org_id = $1 AND room_id = $2 AND message_id = $3",
        [actor.orgId, input.roomId, input.messageId],
      );
      const refreshed = await session.query<MessageRow>(
        `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
                c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
                m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
                m.pinned_at, m.pinned_by_user_id
           FROM workspace_messages m LEFT JOIN credentials c ON c.user_id = m.author_user_id
          WHERE m.org_id = $1 AND m.room_id = $2 AND m.message_id = $3`,
        [actor.orgId, input.roomId, input.messageId],
      );
      return projectMessage(refreshed.rows[0]!);
    });
    this.presence.emit(actor.orgId, { type: "message-updated", roomId: input.roomId, messageId: input.messageId, action: "deleted" });
    return updated;
  }

  async toggleReaction(actor: Principal, input: z.infer<typeof C.operations.toggleReaction.in>) {
    const reactions = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const exists = await session.query(
        "SELECT 1 FROM workspace_messages WHERE org_id = $1 AND room_id = $2 AND message_id = $3",
        [actor.orgId, input.roomId, input.messageId],
      );
      if (!exists.rows.length) throw new WorkspaceMessagingError("MESSAGE_NOT_FOUND");

      const deleted = await session.query<{ emoji: string }>(
        `DELETE FROM workspace_message_reactions
          WHERE org_id = $1 AND room_id = $2 AND message_id = $3 AND user_id = $4 AND emoji = $5
         RETURNING emoji`,
        [actor.orgId, input.roomId, input.messageId, actor.userId, input.emoji],
      );
      if (!deleted.rows.length) {
        await session.query(
          `INSERT INTO workspace_message_reactions (org_id, room_id, message_id, user_id, emoji)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
          [actor.orgId, input.roomId, input.messageId, actor.userId, input.emoji],
        );
      }
      const map = await this.loadReactionsForMessages(session, actor.orgId, input.roomId, [input.messageId]);
      return map.get(input.messageId) ?? [];
    });
    this.presence.emit(actor.orgId, { type: "message-updated", roomId: input.roomId, messageId: input.messageId, action: "reaction" });
    return { messageId: input.messageId, reactions };
  }

  async pinMessage(actor: Principal, input: z.infer<typeof C.operations.pinMessage.in>) {
    const updated = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const exists = await session.query(
        "SELECT 1 FROM workspace_messages WHERE org_id = $1 AND room_id = $2 AND message_id = $3 AND deleted_at IS NULL",
        [actor.orgId, input.roomId, input.messageId],
      );
      if (!exists.rows.length) throw new WorkspaceMessagingError("MESSAGE_NOT_FOUND");
      await session.query(
        `UPDATE workspace_messages
            SET pinned_at = CASE WHEN $4 THEN now() ELSE NULL END,
                pinned_by_user_id = CASE WHEN $4 THEN $5 ELSE NULL END
          WHERE org_id = $1 AND room_id = $2 AND message_id = $3`,
        [actor.orgId, input.roomId, input.messageId, input.pinned, actor.userId],
      );
      const refreshed = await session.query<MessageRow>(
        `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
                c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
                m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
                m.pinned_at, m.pinned_by_user_id
           FROM workspace_messages m LEFT JOIN credentials c ON c.user_id = m.author_user_id
          WHERE m.org_id = $1 AND m.room_id = $2 AND m.message_id = $3`,
        [actor.orgId, input.roomId, input.messageId],
      );
      const reactions = await this.loadReactionsForMessages(session, actor.orgId, input.roomId, [input.messageId]);
      return projectMessage(refreshed.rows[0]!, reactions.get(input.messageId));
    });
    this.presence.emit(actor.orgId, {
      type: "message-updated",
      roomId: input.roomId,
      messageId: input.messageId,
      action: input.pinned ? "pinned" : "unpinned",
    });
    return updated;
  }

  async toggleSaveMessage(actor: Principal, input: z.infer<typeof C.operations.toggleSaveMessage.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const exists = await session.query(
        "SELECT 1 FROM workspace_messages WHERE org_id = $1 AND room_id = $2 AND message_id = $3",
        [actor.orgId, input.roomId, input.messageId],
      );
      if (!exists.rows.length) throw new WorkspaceMessagingError("MESSAGE_NOT_FOUND");
      if (input.saved) {
        await session.query(
          `INSERT INTO workspace_saved_messages (org_id, user_id, room_id, message_id)
           VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          [actor.orgId, actor.userId, input.roomId, input.messageId],
        );
      } else {
        await session.query(
          "DELETE FROM workspace_saved_messages WHERE org_id = $1 AND user_id = $2 AND room_id = $3 AND message_id = $4",
          [actor.orgId, actor.userId, input.roomId, input.messageId],
        );
      }
      return { messageId: input.messageId, saved: input.saved };
    });
  }

  async listSavedMessages(actor: Principal, limit = 50) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireMembership(session, actor);
      const { rows } = await session.query<MessageRow>(
        `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
                c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
                m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
                m.pinned_at, m.pinned_by_user_id, true AS saved
           FROM workspace_saved_messages sv
           JOIN workspace_messages m ON m.org_id = sv.org_id AND m.room_id = sv.room_id AND m.message_id = sv.message_id
           LEFT JOIN credentials c ON c.user_id = m.author_user_id
          WHERE sv.org_id = $1 AND sv.user_id = $2
          ORDER BY sv.saved_at DESC LIMIT $3`,
        [actor.orgId, actor.userId, limit],
      );
      return { items: rows.map((r) => projectMessage(r)) };
    });
  }

  async searchMessages(actor: Principal, query: z.infer<typeof C.operations.searchMessages.in>) {
    const limit = query.limit ?? 30;
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireMembership(session, actor);
      const { rows } = await session.query<MessageRow>(
        `SELECT m.message_id, m.room_id, m.author_user_id, c.display_name AS author_display_name,
                c.avatar_url AS author_avatar_url, m.sequence, m.text, m.parent_message_id,
                m.mentioned_user_ids, m.attachments, m.created_at, m.edited_at, m.deleted_at,
                m.pinned_at, m.pinned_by_user_id, r.name AS room_name
           FROM workspace_messages m
           JOIN workspace_rooms r ON r.org_id = m.org_id AND r.room_id = m.room_id
           JOIN workspace_room_members mem ON mem.org_id = r.org_id AND mem.room_id = r.room_id AND mem.user_id = $2
           LEFT JOIN credentials c ON c.user_id = m.author_user_id
          WHERE m.org_id = $1 AND m.deleted_at IS NULL
            AND ($3::uuid IS NULL OR m.room_id = $3::uuid)
            AND strpos(lower(m.text), lower($4)) > 0
          ORDER BY m.created_at DESC
          LIMIT $5`,
        [actor.orgId, actor.userId, query.roomId ?? null, query.query, limit],
      );
      return {
        items: rows.map((r) => ({ ...projectMessage(r), roomName: r.room_name ?? undefined })),
      };
    });
  }

  async markRead(actor: Principal, input: z.infer<typeof C.operations.markRead.in>) {
    const state = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const maxRes = await session.query<{ max_seq: number }>(
        "SELECT COALESCE(MAX(sequence), 0) AS max_seq FROM workspace_messages WHERE org_id = $1 AND room_id = $2",
        [actor.orgId, input.roomId],
      );
      const maxSeq = Number(maxRes.rows[0]?.max_seq ?? 0);
      if (input.throughSequence > maxSeq) {
        throw new WorkspaceMessagingError("SEQUENCE_OUT_OF_RANGE");
      }
      await session.query(
        `INSERT INTO workspace_room_reads (org_id, room_id, user_id, through_sequence, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (org_id, room_id, user_id) DO UPDATE
           SET through_sequence = GREATEST(workspace_room_reads.through_sequence, EXCLUDED.through_sequence), updated_at = now()`,
        [actor.orgId, input.roomId, actor.userId, input.throughSequence],
      );
      const unreadRoomRes = await session.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM workspace_messages
          WHERE org_id = $1 AND room_id = $2 AND parent_message_id IS NULL
            AND author_user_id <> $3 AND sequence > $4`,
        [actor.orgId, input.roomId, actor.userId, input.throughSequence],
      );
      const totalUnreadRes = await session.query<{ n: string }>(
        `SELECT count(*)::text AS n
           FROM workspace_messages msg
           JOIN workspace_room_members m ON m.org_id = msg.org_id AND m.room_id = msg.room_id AND m.user_id = $2
           LEFT JOIN workspace_room_reads rd ON rd.org_id = msg.org_id AND rd.room_id = msg.room_id AND rd.user_id = $2
          WHERE msg.org_id = $1 AND msg.parent_message_id IS NULL
            AND msg.author_user_id <> $2
            AND msg.sequence > COALESCE(rd.through_sequence, 0)`,
        [actor.orgId, actor.userId],
      );
      return {
        throughSequence: input.throughSequence,
        unreadCount: Number(unreadRoomRes.rows[0]?.n ?? 0),
        totalUnread: Number(totalUnreadRes.rows[0]?.n ?? 0),
      };
    });
    this.presence.emit(actor.orgId, { type: "read-updated", roomId: input.roomId, state }, [actor.userId]);
    return state;
  }

  async startOrJoinHuddle(actor: Principal, input: z.infer<typeof C.operations.startOrJoinHuddle.in>) {
    const meta = await this.db.withTenant(actor.orgId, async (session) => {
      const access = await this.requireRoomAccess(session, actor, input.roomId);
      const userRes = await session.query<{ display_name: string; avatar_url: string | null }>(
        "SELECT display_name, avatar_url FROM credentials WHERE user_id = $1",
        [actor.userId],
      );
      const membersRes = await session.query<{ user_id: string }>(
        "SELECT user_id FROM workspace_room_members WHERE org_id = $1 AND room_id = $2 AND user_id <> $3",
        [actor.orgId, input.roomId, actor.userId],
      );
      return {
        roomName: access.name || "私聊讨论室",
        displayName: userRes.rows[0]?.display_name ?? actor.userId,
        avatarUrl: userRes.rows[0]?.avatar_url ?? null,
        otherMembers: membersRes.rows.map((r) => r.user_id),
      };
    });

    const existed = Boolean(this.presence.getHuddle(actor.orgId, input.roomId));
    const session = this.presence.startOrJoinHuddle(
      actor.orgId,
      input.roomId,
      meta.roomName,
      { userId: actor.userId, displayName: meta.displayName, avatarUrl: meta.avatarUrl },
      { title: input.title, mode: input.mode, theme: input.theme, seatIndex: input.seatIndex },
    );

    if (!existed && this.notifications) {
      for (const uid of meta.otherMembers) {
        await this.notifications.publish({
          orgId: actor.orgId,
          userId: uid,
          kind: "huddle",
          title: `${meta.displayName} 发起了 ${session.mode === "3d" ? "3D 空间会议" : "Huddle 语音会议"}`,
          body: `${meta.roomName} · 点击立即加入`,
          sourceKey: `${WORKSPACE_HUDDLE_SOURCE_PREFIX}${input.roomId}:${session.huddleId}:${uid}`,
          actionable: true,
        }).catch(() => {});
      }
    }
    return session;
  }

  async updateHuddleParticipant(actor: Principal, input: z.infer<typeof C.operations.updateHuddleParticipant.in>) {
    const updated = this.presence.updateHuddleParticipant(actor.orgId, input.roomId, actor.userId, {
      muted: input.muted,
      cameraOn: input.cameraOn,
      screenSharing: input.screenSharing,
      handRaised: input.handRaised,
      speaking: input.speaking,
      seatIndex: input.seatIndex,
      mode: input.mode,
      theme: input.theme,
    });
    if (!updated) throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
    return updated;
  }

  async leaveHuddle(actor: Principal, roomId: string) {
    const huddle = this.presence.leaveHuddle(actor.orgId, roomId, actor.userId);
    return { roomId, huddle };
  }

  async listActiveHuddles(actor: Principal) {
    await this.db.withTenant(actor.orgId, (session) => this.requireMembership(session, actor));
    return { items: this.presence.listActiveHuddles(actor.orgId) };
  }
}
