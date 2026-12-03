/**
 * `ProjectTagsRepository` 的 PostgreSQL 实现（F185，2026-08-16 delta）。
 *
 * 同 `pg-project-archive-repository.ts` 的形状：读容器是否存在 + 在同一个事务内写，
 * 不拆成两次仓储调用。整体替换 = 同一事务里 `DELETE` 旧集合 + `INSERT` 新集合，
 * 不是逐条 diff——标签没有「改这一条」的操作。
 *
 * ⚠ 独立文件、独立白名单条目（`lint-permission-paths.mjs`）：这是一个 WRITE 路径 +
 *   一条把调用者刚写的内容原样回显的 `RETURNING`，同 `pg-project-repository.ts`
 *   （F117）「echo of the caller's own request」那条豁免同型——它不披露任何人的
 *   内容，只把这个组织的 `lead`/`admin` 刚提交的标签集合报回给他自己。
 */
import type { DatabasePort } from "../../application/ports/database.port";
import type { ProjectTagsRepository, UpdateProjectTagsOutcome } from "../../application/project/ports";
import type { OrgId } from "../../domain/org-id";
import type { SampleProjectLookup } from "../../application/project/sample-project/ensure-sample-project";

export class PgProjectTagsRepository implements ProjectTagsRepository, SampleProjectLookup {
  constructor(private readonly db: DatabasePort) {}

  /**
   * backlog E2：`ensureSampleProject` 的幂等判据。只回一个 id（不回名字/内容），且只被
   * 系统种子路径调用（组织创建时 + 补种脚本），不是面向用户的读出口——同文件那条
   * 豁免的「不披露任何人的内容」论证不变。表仍恰好是 `project_tags`。
   */
  async findProjectIdByTag(orgId: OrgId, tag: string): Promise<string | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ project_id: string }>(
        `SELECT project_id FROM project_tags WHERE org_id = $1 AND tag = $2 ORDER BY created_at ASC LIMIT 1`,
        [orgId, tag],
      );
      return r.rows[0]?.project_id ?? null;
    });
  }

  async renameActiveProject(orgId: OrgId, projectId: string, name: string): Promise<{ id: string; name: string } | null> {
    return this.db.withTenant(orgId, async (session) => {
      const result = await session.query<{ id: string; name: string }>(
        `UPDATE projects AS p SET name = $3
          FROM organizations AS o
          WHERE p.id = $1 AND p.org_id = $2 AND p.status = 'active'
            AND o.id = p.org_id AND o.status = 'active'
          RETURNING p.id, p.name`,
        [projectId, orgId, name],
      );
      return result.rows[0] ?? null;
    });
  }

  async updateTags(orgId: OrgId, projectId: string, tags: readonly string[]): Promise<UpdateProjectTagsOutcome> {
    return this.db.withTenant(orgId, async (s) => {
      // 锁住容器行：与并发的 archive/unarchive 序列化，且顺带确认它属于这个组织
      // （复合外键 `(project_id, org_id) REFERENCES projects (id, org_id)` 已经保证
      // `project_tags` 不会跨租户挂错行，这里只是先判「存在吗」）。
      const found = await s.query<{ id: string }>(
        `SELECT id FROM projects WHERE id = $1 AND org_id = $2 FOR UPDATE`,
        [projectId, orgId],
      );
      if (found.rows[0] === undefined) return { kind: "not-found" };

      // Compare the sets while holding the project row lock. Replaying an unchanged set must not
      // promote the project, and a rejected tag write must still roll back the timestamp.
      const deduped = [...new Set(tags)];
      const previous = await s.query<{ tag: string }>(
        `SELECT tag FROM project_tags WHERE project_id = $1 AND org_id = $2`, [projectId, orgId],
      );
      const next = new Set(deduped);
      const changed = previous.rows.length !== next.size || previous.rows.some(({ tag }) => !next.has(tag));

      await s.query(`DELETE FROM project_tags WHERE project_id = $1`, [projectId]);
      if (deduped.length > 0) {
        const values = deduped.map((_, i) => `($1, $2, $${i + 3})`).join(", ");
        await s.query(
          `INSERT INTO project_tags (project_id, org_id, tag) VALUES ${values}`,
          [projectId, orgId, ...deduped],
        );
      }

      if (changed) {
        await s.query(
          `INSERT INTO project_list_recency (project_id, org_id, updated_at) VALUES ($1, $2, clock_timestamp())
           ON CONFLICT (project_id) DO UPDATE SET updated_at = EXCLUDED.updated_at`,
          [projectId, orgId],
        );
      }
      return { kind: "updated", projectId, tags: deduped };
    });
  }
}
