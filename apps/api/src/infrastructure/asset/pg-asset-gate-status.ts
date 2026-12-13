/**
 * PostgreSQL-backed implementation of `AssetGateStatusPort` (TD-012 / #8248).
 *
 * Reads persisted landing-gate verdicts from the tenant-scoped `asset_gate_verdicts` table
 * under `db.withTenant(orgId, ...)`. Returns `true` when at least one gate for the asset
 * currently holds a `'block'` verdict, and `false` otherwise.
 */
import type { AssetGateStatusPort, AssetKind } from "../../application/asset/ports";
import type { DatabasePort } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";

interface BlockingGateRow {
  has_blocking: boolean;
}

export class PgAssetGateStatus implements AssetGateStatusPort {
  constructor(private readonly db: DatabasePort) {}

  async hasBlockingGate(assetKind: AssetKind, assetId: string, orgId?: OrgId): Promise<boolean> {
    if (!orgId) {
      throw new Error("PgAssetGateStatus.hasBlockingGate requires orgId for tenant-scoped lookup");
    }
    return this.db.withTenant(orgId, async (session) => {
      const result = await session.query<BlockingGateRow>(
        `SELECT EXISTS (
           SELECT 1
             FROM asset_gate_verdicts
            WHERE org_id = $1
              AND asset_kind = $2
              AND asset_id = $3
              AND verdict = 'block'
         ) AS has_blocking`,
        [orgId, assetKind, assetId],
      );
      return result.rows[0]?.has_blocking ?? false;
    });
  }
}
