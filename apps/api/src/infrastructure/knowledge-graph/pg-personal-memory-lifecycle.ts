/**
 * PB10（issue #8947）—— `PersonalMemoryLifecyclePort` 的 Postgres 实现。
 *
 * 与 `PgKgProfile` 相同：只调用迁移 `20261231100000_pb10_personal_memory_pause_and_forget.sql`
 * 中的 SECURITY DEFINER 函数，不直接拼接或裸读任何租户表名；所有调用均在 `withTenant` 内显式绑定
 * `app.current_user_id = 登录用户`。
 */
import type { knowledgeGraph as KG } from "@repo/contracts";
import type { DatabasePort } from "../../application/ports/database.port";
import { KgHumanActionError, type KgHumanActionErrorCode } from "../../application/knowledge-graph/ports";
import type { PersonalMemoryLifecyclePort } from "../../application/knowledge-graph/profile-ports";
import type { OrgId } from "../../domain/org-id";
import { retryOnceOnDeadlock } from "./kg-deadlock-retry";

const CODES: readonly KgHumanActionErrorCode[] = [
  "KG_ACTOR_NOT_HUMAN",
  "KG_CLAIM_NOT_FOUND",
  "KG_CONTESTED_NEEDS_RESOLUTION",
  "KG_NOT_OWNER",
  "KG_SCOPE_NOT_ENABLED",
  "KG_ORG_FROZEN",
];

function translate(e: unknown): never {
  const m = e instanceof Error ? e.message : "";
  const code = CODES.find((c) => m.startsWith(c));
  if (code !== undefined) throw new KgHumanActionError(code, m);
  throw e;
}

export class PgPersonalMemoryLifecycle implements PersonalMemoryLifecyclePort {
  constructor(private readonly db: DatabasePort) {}

  async getPaused(orgId: OrgId, userId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      const r = await s.query<{ paused: boolean }>("SELECT kg_get_personal_memory_paused() AS paused");
      return Boolean(r.rows[0]?.paused);
    });
  }

  async setPaused(orgId: OrgId, userId: string, paused: boolean): Promise<boolean> {
    try {
      return await this.db.withTenant(orgId, async (s) => {
        await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
        const r = await s.query<{ paused: boolean }>(
          "SELECT kg_set_personal_memory_paused($1::boolean) AS paused",
          [paused],
        );
        return Boolean(r.rows[0]?.paused);
      });
    } catch (e) {
      return translate(e);
    }
  }

  async forget(
    orgId: OrgId,
    userId: string,
    input: { readonly actionId: string; readonly claimId: string },
  ): Promise<KG.KgForgetPersonalClaimResult> {
    try {
      const r = await retryOnceOnDeadlock(() =>
        this.db.withTenant(orgId, async (s) => {
          await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
          return s.query<{
            out: {
              claim_id: string;
              revoked_source_claim_ids: string[];
              revoked_shared_project_ids: string[];
            };
          }>("SELECT kg_forget_personal_claim($1::jsonb) AS out", [
            JSON.stringify({ action_id: input.actionId, claim_id: input.claimId }),
          ]);
        }),
      );
      const out = r.rows[0]!.out;
      return {
        claimId: out.claim_id,
        revokedSourceClaimIds: Array.isArray(out.revoked_source_claim_ids) ? out.revoked_source_claim_ids : [],
        revokedSharedProjectIds: Array.isArray(out.revoked_shared_project_ids) ? out.revoked_shared_project_ids : [],
      };
    } catch (e) {
      return translate(e);
    }
  }
}
