import { toOrgId } from "../../domain/org-id";
import type { DatabasePort } from "../../application/ports/database.port";
import { newUserId } from "../../domain/auth/registration";
import { insertPersonalLocalOrg, newLocalOrgId } from "../identity/pg-identity-repository";

export function findOrCreateWechatAccount(db: DatabasePort, unionId: string, displayName: string) {
  const orgId = newLocalOrgId();
  return db.withTenant(toOrgId(orgId), async (s) => {
    const created = await s.query<{ user_id: string }>(
      `INSERT INTO credentials (user_id, wechat_unionid, display_name)
       VALUES ($1, $2, $3) ON CONFLICT (wechat_unionid) DO NOTHING RETURNING user_id`,
      [newUserId(), unionId, displayName],
    );
    const userId = created.rows[0]?.user_id;
    if (userId) {
      await insertPersonalLocalOrg(s, { orgId, userId, displayName });
      return userId;
    }
    const existing = await s.query<{ user_id: string }>(
      "SELECT user_id FROM credentials WHERE wechat_unionid = $1", [unionId],
    );
    if (!existing.rows[0]) throw new Error("Missing WeChat account");
    return existing.rows[0].user_id;
  });
}
