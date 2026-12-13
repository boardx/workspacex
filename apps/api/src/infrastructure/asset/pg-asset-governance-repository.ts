/**
 * PostgreSQL-backed implementation of `AssetGovernanceRepository` (TD-012 / #8248).
 *
 * Persists uniform governance metadata across all six `AssetKind` values in the
 * tenant-scoped `asset_governance` table under `db.withTenant(orgId, ...)`.
 */
import type { AssetGovernanceRecord, AssetGovernanceRepository, AssetKind } from "../../application/asset/ports";
import type { DatabasePort } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";

interface AssetGovernanceRow {
  visibility: AssetGovernanceRecord["visibility"];
  team_ids: string[];
  editable_by: string[];
  owner_id: string;
  review_cycle: AssetGovernanceRecord["reviewCycle"];
}

function requireOrgId(orgId: OrgId | undefined, operation: string): OrgId {
  if (!orgId) {
    throw new Error(`PgAssetGovernanceRepository.${operation} requires orgId for tenant-scoped persistence`);
  }
  return orgId;
}

export class PgAssetGovernanceRepository implements AssetGovernanceRepository {
  constructor(private readonly db: DatabasePort) {}

  async get(assetKind: AssetKind, assetId: string, orgId?: OrgId): Promise<AssetGovernanceRecord | null> {
    const tenantOrgId = requireOrgId(orgId, "get");
    return this.db.withTenant(tenantOrgId, async (session) => {
      const result = await session.query<AssetGovernanceRow>(
        `SELECT visibility, team_ids, editable_by, owner_id, review_cycle
           FROM asset_governance
          WHERE org_id = $1 AND asset_kind = $2 AND asset_id = $3`,
        [tenantOrgId, assetKind, assetId],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        visibility: row.visibility,
        teamIds: [...row.team_ids],
        editableBy: [...row.editable_by],
        ownerId: row.owner_id,
        reviewCycle: row.review_cycle,
      };
    });
  }

  async set(
    assetKind: AssetKind,
    assetId: string,
    governance: AssetGovernanceRecord,
    orgId?: OrgId,
  ): Promise<void> {
    const tenantOrgId = requireOrgId(orgId, "set");
    await this.db.withTenant(tenantOrgId, async (session) => {
      await session.query(
        `INSERT INTO asset_governance (
           org_id, asset_kind, asset_id, visibility, team_ids, editable_by, owner_id, review_cycle, updated_at
         )
         VALUES ($1, $2, $3, $4, $5::text[], $6::text[], $7, $8, now())
         ON CONFLICT (org_id, asset_kind, asset_id)
         DO UPDATE SET
           visibility = EXCLUDED.visibility,
           team_ids = EXCLUDED.team_ids,
           editable_by = EXCLUDED.editable_by,
           owner_id = EXCLUDED.owner_id,
           review_cycle = EXCLUDED.review_cycle,
           updated_at = now()`,
        [
          tenantOrgId,
          assetKind,
          assetId,
          governance.visibility,
          [...governance.teamIds],
          [...governance.editableBy],
          governance.ownerId,
          governance.reviewCycle,
        ],
      );
    });
  }
}
