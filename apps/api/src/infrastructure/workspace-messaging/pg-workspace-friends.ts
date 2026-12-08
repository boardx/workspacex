import { randomUUID } from "node:crypto";
import { WORKSPACE_FRIEND_SOURCE_PREFIX } from "@repo/contracts/notifications";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { NotificationPublisher } from "../../application/notifications/notification-center";
import {
  decideFriendRequest, WorkspaceFriendsError, type Colleague, type ListColleaguesIn,
  type ListFriendsIn, type Relation, type ResolveFriendIn, type WorkspaceFriends,
} from "../../application/workspace-messaging/friends";
import type { WorkspacePresenceRegistry } from "../../application/workspace-messaging/presence-registry";
import type { Principal } from "../../domain/principal";

interface PeerRow { user_id: string; display_name: string; avatar_url: string | null }
interface RelationRow extends PeerRow {
  relation_id: string;
  requester_user_id: string;
  state: Relation["state"];
  version: number;
}

const RELATION_SELECT = `SELECT f.relation_id, f.requester_user_id, f.state, f.version,
                                c.user_id, c.display_name, c.avatar_url
  FROM workspace_friendships f
  JOIN credentials c ON c.user_id = CASE WHEN f.member_low = $2 THEN f.member_high ELSE f.member_low END
 WHERE f.org_id = $1 AND $2 IN (f.member_low, f.member_high)`;

async function requireMembership(session: TenantSession, actor: Principal) {
  const members = await session.query("SELECT 1 FROM org_memberships WHERE org_id = $1 AND user_id = $2", [actor.orgId, actor.userId]);
  if (!members.rows.length) throw new WorkspaceFriendsError("NO_ORGANIZATION_ACCESS");
}

export class PgWorkspaceFriends implements WorkspaceFriends {
  constructor(
    private readonly db: DatabasePort,
    private readonly presence?: WorkspacePresenceRegistry,
    private readonly notifications?: NotificationPublisher,
  ) {}

  private colleague(orgId: string, row: PeerRow): Colleague {
    const live = this.presence?.getPresence(orgId, row.user_id);
    return {
      userId: row.user_id,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      presence: live?.presence ?? "offline",
      statusEmoji: live?.statusEmoji ?? null,
      statusText: live?.statusText ?? null,
      lastActiveAt: live?.lastActiveAt ?? null,
    };
  }

  private relation(orgId: string, row: RelationRow, actorId: string): Relation {
    return {
      relationId: row.relation_id,
      peer: this.colleague(orgId, row),
      state: row.state,
      version: row.version,
      direction: row.requester_user_id === actorId ? "outgoing" : "incoming",
    };
  }

  private async readRelation(session: TenantSession, actor: Principal, id: string): Promise<Relation> {
    const { rows } = await session.query<RelationRow>(
      `${RELATION_SELECT} AND f.relation_id = $3 FOR UPDATE OF f`,
      [actor.orgId, actor.userId, id],
    );
    if (!rows[0]) throw new WorkspaceFriendsError("RELATION_NOT_FOUND");
    return this.relation(actor.orgId, rows[0], actor.userId);
  }

  colleagues(actor: Principal, query: ListColleaguesIn) {
    const limit = query.limit ?? 30;
    return this.db.withTenant(actor.orgId, async (session) => {
      await requireMembership(session, actor);
      const { rows } = await session.query<PeerRow>(`SELECT m.user_id, c.display_name, c.avatar_url
        FROM org_memberships m JOIN credentials c ON c.user_id = m.user_id
        WHERE m.org_id = $1 AND m.user_id <> $2
          AND ($3::text IS NULL OR m.user_id COLLATE "C" > $3)
          AND strpos(lower(c.display_name), lower($4)) > 0
        ORDER BY m.user_id COLLATE "C" LIMIT $5`,
      [actor.orgId, actor.userId, query.cursor ?? null, query.query ?? "", limit + 1]);
      const items = rows.slice(0, limit).map((row) => this.colleague(actor.orgId, row));
      return { items, nextCursor: rows.length > limit ? items.at(-1)!.userId : null };
    });
  }

  list(actor: Principal, query: ListFriendsIn) {
    const limit = query.limit ?? 30;
    return this.db.withTenant(actor.orgId, async (session) => {
      await requireMembership(session, actor);
      const { rows } = await session.query<RelationRow>(`${RELATION_SELECT}
        AND ($3::text IS NULL OR f.relation_id::text > $3)
        ORDER BY f.relation_id LIMIT $4`, [actor.orgId, actor.userId, query.cursor ?? null, limit + 1]);
      const items = rows.slice(0, limit).map((row) => this.relation(actor.orgId, row, actor.userId));
      return { items, nextCursor: rows.length > limit ? items.at(-1)!.relationId : null };
    });
  }

  async request(actor: Principal, peerUserId: string) {
    if (peerUserId === actor.userId) throw new WorkspaceFriendsError("SELF_TARGET");
    const result = await this.db.withTenant(actor.orgId, async (session) => {
      const { rows: members } = await session.query<{ user_id: string }>(`SELECT user_id FROM org_memberships
        WHERE org_id = $1 AND user_id IN ($2, $3) ORDER BY user_id COLLATE "C" FOR KEY SHARE`,
      [actor.orgId, actor.userId, peerUserId]);
      if (members.length !== 2) throw new WorkspaceFriendsError("COLLEAGUE_NOT_FOUND");
      const [low, high] = members;
      const { rows } = await session.query<{ relation_id: string }>(`INSERT INTO workspace_friendships AS f
        (org_id, relation_id, member_low, member_high, requester_user_id) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (org_id, member_low, member_high) DO UPDATE
          SET requester_user_id = EXCLUDED.requester_user_id, state = 'pending', version = f.version + 1
          WHERE f.state IN ('declined', 'withdrawn')
        RETURNING relation_id`, [actor.orgId, randomUUID(), low!.user_id, high!.user_id, actor.userId]);
      const rel = rows[0]
        ? await this.readRelation(session, actor, rows[0].relation_id)
        : await (async () => {
            const existing = await session.query<RelationRow>(
              `${RELATION_SELECT} AND f.member_low = $3 AND f.member_high = $4`,
              [actor.orgId, actor.userId, low!.user_id, high!.user_id],
            );
            if (!existing.rows[0]) throw new WorkspaceFriendsError("COLLEAGUE_NOT_FOUND");
            return this.relation(actor.orgId, existing.rows[0], actor.userId);
          })();
      const actorRow = await session.query<{ display_name: string }>(
        "SELECT display_name FROM credentials WHERE user_id = $1",
        [actor.userId],
      );
      return { rel, actorName: actorRow.rows[0]?.display_name ?? actor.userId };
    });

    this.presence?.emit(
      actor.orgId,
      { type: "friendship-updated", relationId: result.rel.relationId, version: result.rel.version },
      [actor.userId, peerUserId],
    );
    if (result.rel.state === "pending" && this.notifications) {
      await this.notifications.publish({
        orgId: actor.orgId,
        userId: peerUserId,
        kind: "friend_request",
        title: `${result.actorName} 向你发送了好友申请`,
        body: "前往消息中心接受或拒绝好友申请。",
        sourceKey: `${WORKSPACE_FRIEND_SOURCE_PREFIX}${result.rel.relationId}:v${result.rel.version}:req`,
        actionable: true,
      }).catch(() => {});
    }
    return result.rel;
  }

  async resolve(actor: Principal, input: ResolveFriendIn) {
    const result = await this.db.withTenant(actor.orgId, async (session) => {
      const current = await this.readRelation(session, actor, input.relationId);
      const state = decideFriendRequest(current, input);
      await session.query(`UPDATE workspace_friendships SET state = $3, version = version + 1
        WHERE org_id = $1 AND relation_id = $2`, [actor.orgId, current.relationId, state]);
      const actorRow = await session.query<{ display_name: string }>(
        "SELECT display_name FROM credentials WHERE user_id = $1",
        [actor.userId],
      );
      return {
        updated: { ...current, state, version: current.version + 1 },
        actorName: actorRow.rows[0]?.display_name ?? actor.userId,
      };
    });

    this.presence?.emit(
      actor.orgId,
      { type: "friendship-updated", relationId: result.updated.relationId, version: result.updated.version },
      [actor.userId, result.updated.peer.userId],
    );
    if (result.updated.state === "accepted" && this.notifications) {
      await this.notifications.publish({
        orgId: actor.orgId,
        userId: result.updated.peer.userId,
        kind: "friend_request",
        title: `${result.actorName} 已接受你的好友申请`,
        body: "现在可以直接开始私聊或发起 3D 协作讨论。",
        sourceKey: `${WORKSPACE_FRIEND_SOURCE_PREFIX}${result.updated.relationId}:v${result.updated.version}:acc`,
        actionable: false,
      }).catch(() => {});
    }
    return result.updated;
  }
}
