/**
 * PostgreSQL-backed implementation of `ReviewClockRepository` (TD-012 / #8248).
 *
 * Persists `ReviewClockRecord` state transitions (`active` / `pending-review` / `downgraded`)
 * in the tenant-scoped `asset_review_clocks` table under `db.withTenant(orgId, ...)`.
 */
import type { AssetKind, ReviewClockRepository } from "../../application/asset/ports";
import type { DatabasePort } from "../../application/ports/database.port";
import type { ReviewClockRecord, ReviewClockStateValue } from "../../domain/asset/asset-review-clock";
import type { OrgId } from "../../domain/org-id";

interface ReviewClockRow {
  asset_kind: string;
  asset_id: string;
  state: ReviewClockStateValue;
  published_at: Date | string | null;
  review_due_at: Date | string | null;
  downgrade_due_at: Date | string | null;
  last_reviewed_at: Date | string | null;
  last_reviewed_by: string | null;
}

function requireOrgId(orgId: OrgId | undefined, operation: string): OrgId {
  if (!orgId) {
    throw new Error(`PgReviewClockRepository.${operation} requires orgId for tenant-scoped persistence`);
  }
  return orgId;
}

function toIsoOrNull(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapRow(row: ReviewClockRow): ReviewClockRecord {
  return {
    assetKind: row.asset_kind,
    assetId: row.asset_id,
    state: row.state,
    publishedAt: toIsoOrNull(row.published_at),
    reviewDueAt: toIsoOrNull(row.review_due_at),
    downgradeDueAt: toIsoOrNull(row.downgrade_due_at),
    lastReviewedAt: toIsoOrNull(row.last_reviewed_at),
    lastReviewedBy: row.last_reviewed_by,
  };
}

export class PgReviewClockRepository implements ReviewClockRepository {
  constructor(private readonly db: DatabasePort) {}

  async get(assetKind: AssetKind, assetId: string, orgId?: OrgId): Promise<ReviewClockRecord | null> {
    const tenantOrgId = requireOrgId(orgId, "get");
    return this.db.withTenant(tenantOrgId, async (session) => {
      const result = await session.query<ReviewClockRow>(
        `SELECT asset_kind, asset_id, state, published_at, review_due_at,
                downgrade_due_at, last_reviewed_at, last_reviewed_by
           FROM asset_review_clocks
          WHERE org_id = $1 AND asset_kind = $2 AND asset_id = $3`,
        [tenantOrgId, assetKind, assetId],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    });
  }

  async save(record: ReviewClockRecord, orgId?: OrgId): Promise<void> {
    const tenantOrgId = requireOrgId(orgId, "save");
    await this.db.withTenant(tenantOrgId, async (session) => {
      await session.query(
        `INSERT INTO asset_review_clocks (
           org_id, asset_kind, asset_id, state, published_at, review_due_at,
           downgrade_due_at, last_reviewed_at, last_reviewed_by, updated_at
         )
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7::timestamptz, $8::timestamptz, $9, now())
         ON CONFLICT (org_id, asset_kind, asset_id)
         DO UPDATE SET
           state = EXCLUDED.state,
           published_at = EXCLUDED.published_at,
           review_due_at = EXCLUDED.review_due_at,
           downgrade_due_at = EXCLUDED.downgrade_due_at,
           last_reviewed_at = EXCLUDED.last_reviewed_at,
           last_reviewed_by = EXCLUDED.last_reviewed_by,
           updated_at = now()`,
        [
          tenantOrgId,
          record.assetKind,
          record.assetId,
          record.state,
          record.publishedAt,
          record.reviewDueAt,
          record.downgradeDueAt,
          record.lastReviewedAt,
          record.lastReviewedBy,
        ],
      );
    });
  }

  async listActive(orgId?: OrgId): Promise<readonly ReviewClockRecord[]> {
    const tenantOrgId = requireOrgId(orgId, "listActive");
    return this.db.withTenant(tenantOrgId, async (session) => {
      const result = await session.query<ReviewClockRow>(
        `SELECT asset_kind, asset_id, state, published_at, review_due_at,
                downgrade_due_at, last_reviewed_at, last_reviewed_by
           FROM asset_review_clocks
          WHERE org_id = $1 AND state = 'active'
          ORDER BY asset_kind, asset_id`,
        [tenantOrgId],
      );
      return result.rows.map(mapRow);
    });
  }

  async listPendingReview(orgId?: OrgId): Promise<readonly ReviewClockRecord[]> {
    const tenantOrgId = requireOrgId(orgId, "listPendingReview");
    return this.db.withTenant(tenantOrgId, async (session) => {
      const result = await session.query<ReviewClockRow>(
        `SELECT asset_kind, asset_id, state, published_at, review_due_at,
                downgrade_due_at, last_reviewed_at, last_reviewed_by
           FROM asset_review_clocks
          WHERE org_id = $1 AND state = 'pending-review'
          ORDER BY asset_kind, asset_id`,
        [tenantOrgId],
      );
      return result.rows.map(mapRow);
    });
  }
}
