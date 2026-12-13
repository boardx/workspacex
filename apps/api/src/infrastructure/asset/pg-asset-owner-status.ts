/**
 * PostgreSQL-backed implementation of `AssetOwnerStatusPort` (TD-012 / #8248).
 *
 * Checks active organization membership in `org_memberships` inside `db.withTenant(orgId, ...)`.
 * In this identity model, removing or deactivating an organization member deletes their
 * `org_memberships` row; absence of a membership row for `(orgId, ownerId)` means the owner
 * is no longer active in the organization.
 */
import type { AssetOwnerStatusPort } from "../../application/asset/ports";
import type { DatabasePort } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";

interface OwnerActiveRow {
  is_active: boolean;
}

export class PgAssetOwnerStatus implements AssetOwnerStatusPort {
  constructor(private readonly db: DatabasePort) {}

  async isOwnerDeactivated(ownerId: string, orgId?: OrgId): Promise<boolean> {
    if (!orgId) {
      throw new Error("PgAssetOwnerStatus.isOwnerDeactivated requires orgId for tenant-scoped lookup");
    }
    return this.db.withTenant(orgId, async (session) => {
      const result = await session.query<OwnerActiveRow>(
        `SELECT EXISTS (
           SELECT 1
             FROM org_memberships
            WHERE org_id = $1 AND user_id = $2
         ) AS is_active`,
        [orgId, ownerId],
      );
      return !(result.rows[0]?.is_active ?? false);
    });
  }
}
