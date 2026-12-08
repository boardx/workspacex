import { randomUUID } from "node:crypto";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import {
  decideFriendRequest, WorkspaceFriendsError, type Colleague, type ListColleaguesIn,
  type ListFriendsIn, type Relation, type ResolveFriendIn, type WorkspaceFriends,
} from "../../application/workspace-messaging/friends";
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

function colleague(row: PeerRow): Colleague {
  return { userId: row.user_id, displayName: row.display_name, avatarUrl: row.avatar_url, presence: "offline" };
}

function relation(row: RelationRow, actorId: string): Relation {
  return {
    relationId: row.relation_id, peer: colleague(row), state: row.state, version: row.version,
    direction: row.requester_user_id === actorId ? "outgoing" : "incoming",
  };
}

async function requireMembership(session: TenantSession, actor: Principal) {
  const members = await session.query("SELECT 1 FROM org_memberships WHERE org_id = $1 AND user_id = $2", [actor.orgId, actor.userId]);
  if (!members.rows.length) throw new WorkspaceFriendsError("NO_ORGANIZATION_ACCESS");
}

async function readRelation(session: TenantSession, actor: Principal, id: string): Promise<Relation> {
  const { rows } = await session.query<RelationRow>(`${RELATION_SELECT} AND f.relation_id = $3 FOR UPDATE OF f`, [actor.orgId, actor.userId, id]);
  if (!rows[0]) throw new WorkspaceFriendsError("RELATION_NOT_FOUND");
  return relation(rows[0], actor.userId);
}

export class PgWorkspaceFriends implements WorkspaceFriends {
  constructor(private readonly db: DatabasePort) {}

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
      const items = rows.slice(0, limit).map(colleague);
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
      const items = rows.slice(0, limit).map((row) => relation(row, actor.userId));
      return { items, nextCursor: rows.length > limit ? items.at(-1)!.relationId : null };
    });
  }

  request(actor: Principal, peerUserId: string) {
    if (peerUserId === actor.userId) throw new WorkspaceFriendsError("SELF_TARGET");
    return this.db.withTenant(actor.orgId, async (session) => {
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
      if (rows[0]) return readRelation(session, actor, rows[0].relation_id);
      // The conflicting INSERT waited for the canonical relation. A separate
      // statement observes it even when the first request was concurrent.
      const existing = await session.query<RelationRow>(`${RELATION_SELECT}
        AND f.member_low = $3 AND f.member_high = $4`, [actor.orgId, actor.userId, low!.user_id, high!.user_id]);
      if (!existing.rows[0]) throw new WorkspaceFriendsError("COLLEAGUE_NOT_FOUND");
      return relation(existing.rows[0], actor.userId);
    });
  }

  resolve(actor: Principal, input: ResolveFriendIn) {
    return this.db.withTenant(actor.orgId, async (session) => {
      const current = await readRelation(session, actor, input.relationId);
      const state = decideFriendRequest(current, input);
      await session.query(`UPDATE workspace_friendships SET state = $3, version = version + 1
        WHERE org_id = $1 AND relation_id = $2`, [actor.orgId, current.relationId, state]);
      return { ...current, state, version: current.version + 1 };
    });
  }
}
