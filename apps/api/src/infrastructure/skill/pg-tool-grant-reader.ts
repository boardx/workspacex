/**
 * Phase 20 WS04 —— 读本组织「工具 × 能力分类 × 授权」快照（`org_tool_capability_grants`，RLS 按 org_id）。
 * 一次 `withTenant`，WHERE 仍显式带 org_id（第二道防线）。
 */
import type { DatabasePort } from "../../application/ports/database.port";
import type { OrgToolCapabilityGrantStore } from "../../application/skill/work-skill-readiness";
import type { OrgId } from "../../domain/org-id";
import type {
  OrgToolCapabilityGrant,
  OrgToolCapabilityGrantDetail,
  ToolGrantState,
} from "../../domain/skill/work-skill-readiness";

interface GrantDetailRow {
  category: string;
  tool_ref: string;
  enabled: boolean;
  grant_state: ToolGrantState;
  updated_by: string;
  updated_at: Date;
}

function toDetail(r: GrantDetailRow): OrgToolCapabilityGrantDetail {
  return {
    category: r.category,
    toolRef: r.tool_ref,
    enabled: r.enabled,
    grantState: r.grant_state,
    updatedBy: r.updated_by,
    updatedAt: r.updated_at.toISOString(),
  };
}

export class PgToolGrantReader implements OrgToolCapabilityGrantStore {
  constructor(private readonly db: DatabasePort) {}

  async listForOrg(orgId: OrgId): Promise<readonly OrgToolCapabilityGrant[]> {
    return this.db.withTenant(orgId, async (session) => {
      const { rows } = await session.query<{ category: string; tool_ref: string; enabled: boolean; grant_state: ToolGrantState }>(
        `SELECT category, tool_ref, enabled, grant_state FROM org_tool_capability_grants WHERE org_id = $1`,
        [orgId],
      );
      return rows.map((r) => ({ category: r.category, toolRef: r.tool_ref, enabled: r.enabled, grant: r.grant_state }));
    });
  }

  async listDetailedForOrg(orgId: OrgId, category?: string): Promise<readonly OrgToolCapabilityGrantDetail[]> {
    return this.db.withTenant(orgId, async (session) => {
      const { rows } = category === undefined
        ? await session.query<GrantDetailRow>(
          `SELECT category, tool_ref, enabled, grant_state, updated_by, updated_at
             FROM org_tool_capability_grants
            WHERE org_id = $1
            ORDER BY category, tool_ref`,
          [orgId],
        )
        : await session.query<GrantDetailRow>(
          `SELECT category, tool_ref, enabled, grant_state, updated_by, updated_at
             FROM org_tool_capability_grants
            WHERE org_id = $1 AND category = $2
            ORDER BY category, tool_ref`,
          [orgId, category],
        );
      return rows.map(toDetail);
    });
  }

  async upsertGrant(input: {
    readonly orgId: OrgId;
    readonly category: string;
    readonly toolRef: string;
    readonly enabled: boolean;
    readonly grantState: ToolGrantState;
    readonly actorId: string;
  }): Promise<OrgToolCapabilityGrantDetail> {
    return this.db.withTenant(input.orgId, async (session) => {
      const { rows } = await session.query<GrantDetailRow>(
        `INSERT INTO org_tool_capability_grants (org_id, tool_ref, category, enabled, grant_state, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT (org_id, tool_ref, category) DO UPDATE
           SET enabled = EXCLUDED.enabled,
               grant_state = EXCLUDED.grant_state,
               updated_by = EXCLUDED.updated_by,
               updated_at = now()
         RETURNING category, tool_ref, enabled, grant_state, updated_by, updated_at`,
        [input.orgId, input.toolRef, input.category, input.enabled, input.grantState, input.actorId],
      );
      return toDetail(rows[0]!);
    });
  }

  async deleteGrant(input: {
    readonly orgId: OrgId;
    readonly category: string;
    readonly toolRef: string;
  }): Promise<boolean> {
    return this.db.withTenant(input.orgId, async (session) => {
      const result = await session.query<{ deleted: number }>(
        `DELETE FROM org_tool_capability_grants
          WHERE org_id = $1 AND category = $2 AND tool_ref = $3
          RETURNING 1 AS deleted`,
        [input.orgId, input.category, input.toolRef],
      );
      return result.rows.length > 0;
    });
  }
}
