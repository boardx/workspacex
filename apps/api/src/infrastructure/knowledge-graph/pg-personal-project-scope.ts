/**
 * PB13（issue #8958）—— `PersonalProjectScopePort` 的 PostgreSQL 实现（表 `kg_personal_project_scopes`）。
 *
 * 读写均在 `withTenant(orgId)` + `set_config('app.current_user_id', userId, true)` 下执行，受本人私有 RLS 与
 * F22 组织冻结策略双重保护；读结果经 `guard(personalSpaceRef(userId), ...)` 出门，与 `lint-permission-paths.mjs` 完全对齐。
 */
import { KgHumanActionError } from "../../application/knowledge-graph/ports";
import type { PersonalProjectScopePort } from "../../application/knowledge-graph/personal-project-scope";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import { guard, type Guarded } from "../../application/security/permission-filter";
import type {
  PlannedProjectSelectionEntry,
  StoredProjectSelection,
} from "../../domain/knowledge-graph/personal-project-scope";
import type { OrgId } from "../../domain/org-id";
import { personalSpaceRef } from "./pg-knowledge-read";

export class PgPersonalProjectScope implements PersonalProjectScopePort {
  constructor(private readonly db: DatabasePort) {}

  private asUser<T>(
    orgId: OrgId,
    userId: string,
    fn: (s: TenantSession) => Promise<T>,
  ): Promise<T> {
    return this.db.withTenant(orgId, async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      return fn(s);
    });
  }

  async readSelections(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<ReadonlyMap<string, StoredProjectSelection>>> {
    const map = await this.asUser(orgId, userId, async (s) => {
      const r = await s.query<{
        project_id: string;
        selected: boolean;
        updated_at: Date | string;
      }>(
        `SELECT project_id, selected, updated_at
           FROM kg_personal_project_scopes
          WHERE org_id = $1 AND user_id = $2`,
        [orgId, userId],
      );
      const out = new Map<string, StoredProjectSelection>();
      for (const row of r.rows) {
        out.set(row.project_id, {
          selected: row.selected,
          updatedAt:
            row.updated_at instanceof Date
              ? row.updated_at.toISOString()
              : new Date(row.updated_at).toISOString(),
        });
      }
      return out;
    });
    return guard(personalSpaceRef(userId), map);
  }

  async writeSelections(
    orgId: OrgId,
    userId: string,
    entries: readonly PlannedProjectSelectionEntry[],
  ): Promise<void> {
    if (entries.length === 0) return;
    try {
      await this.asUser(orgId, userId, async (s) => {
        for (const entry of entries) {
          await s.query(
            `INSERT INTO kg_personal_project_scopes (org_id, user_id, project_id, selected, updated_at)
             VALUES ($1, $2, $3, $4, now())
             ON CONFLICT (org_id, user_id, project_id) DO UPDATE
               SET selected = EXCLUDED.selected,
                   updated_at = EXCLUDED.updated_at`,
            [orgId, userId, entry.projectId, entry.selected],
          );
        }
      });
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === "42501") throw new KgHumanActionError("KG_ORG_FROZEN");
      throw e;
    }
  }
}
