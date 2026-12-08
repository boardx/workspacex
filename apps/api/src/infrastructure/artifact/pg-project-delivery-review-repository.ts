import { guard } from "../../application/security/permission-filter";
import type { DeliveryReviewRepository } from "../../application/files/project-delivery-reviews";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";

type Scope = Parameters<DeliveryReviewRepository["list"]>[0];
type ReviewRow = {
  id: string;
  artifact_id: string;
  version_id: string;
  title: string;
  version_number: number;
  reviewer_id: string;
  requested_by: string;
  requested_at: Date;
  decision: "accepted" | "changes_requested" | null;
  note: string | null;
  decided_at: Date | null;
};
const reviewQuery = `SELECT p.id, v.artifact_id, v.id AS version_id, a.title, v.version_number,
  r.reviewer_id, r.requested_by, r.requested_at, r.decision, r.note, r.decided_at
  FROM project_delivery_pins p
  JOIN project_delivery_reviews r ON r.pin_id = p.id AND r.org_id = p.org_id
  JOIN artifact_versions v ON v.id = p.artifact_version_id AND v.org_id = p.org_id
  JOIN artifacts a ON a.id = v.artifact_id AND a.org_id = p.org_id AND a.project_id = p.project_id
  WHERE p.org_id = $1 AND p.project_id = $2 AND p.delivery_code = $3`;

function view(row: ReviewRow) {
  return {
    bindingId: row.id, artifactTitle: row.title, artifactVersion: row.version_number,
    reviewerId: row.reviewer_id, requestedBy: row.requested_by, requestedAt: row.requested_at.toISOString(),
    decision: row.decision, note: row.note, decidedAt: row.decided_at?.toISOString() ?? null,
  };
}

export class PgProjectDeliveryReviewRepository implements DeliveryReviewRepository {
  constructor(private readonly db: DatabasePort) {}

  async list(scope: Scope) {
    return this.db.withTenant(scope.orgId, async session => {
      const { rows } = await session.query<ReviewRow>(
        reviewQuery + " ORDER BY r.requested_at DESC, p.id DESC LIMIT 50",
        [scope.orgId, scope.projectId, scope.deliveryCode],
      );
      return rows.map(row => ({
        source: { artifactId: row.artifact_id, versionId: row.version_id },
        protectedReview: guard({ kind: "artifact", id: row.artifact_id }, view(row)),
      }));
    });
  }

  async findPinSource(scope: Parameters<DeliveryReviewRepository["findPinSource"]>[0]) {
    return this.db.withTenant(scope.orgId, async session => {
      const [source] = (await session.query<{ artifactId: string; versionId: string }>(
        `SELECT v.artifact_id AS "artifactId", v.id AS "versionId"
           FROM project_delivery_pins p
           JOIN artifact_versions v ON v.id = p.artifact_version_id AND v.org_id = p.org_id
           JOIN artifacts a ON a.id = v.artifact_id AND a.org_id = p.org_id AND a.project_id = p.project_id
          WHERE p.org_id = $1 AND p.project_id = $2 AND p.delivery_code = $3 AND p.id = $4`,
        [scope.orgId, scope.projectId, scope.deliveryCode, scope.bindingId],
      )).rows;
      return source ?? null;
    });
  }

  async request(input: Parameters<DeliveryReviewRepository["request"]>[0]) {
    return this.db.withTenant(input.orgId, async session => {
      if (!await this.lockProject(session, input)) return "missing";
      if (!await this.isActive(session, input)) return "changed";
      if (!await this.isReviewer(session, input, input.reviewerId)) return "missing";
      await session.query(
        `INSERT INTO project_delivery_reviews (pin_id,org_id,reviewer_id,requested_by)
         VALUES ($1,$2,$3,$4) ON CONFLICT (pin_id) DO NOTHING`,
        [input.bindingId, input.orgId, input.reviewerId, input.userId],
      );
      const row = await this.getReview(session, input);
      if (!row || row.reviewer_id !== input.reviewerId || row.requested_by !== input.userId) return "changed";
      return guard({ kind: "artifact", id: row.artifact_id }, view(row));
    });
  }

  async decide(input: Parameters<DeliveryReviewRepository["decide"]>[0]) {
    return this.db.withTenant(input.orgId, async session => {
      if (!await this.lockProject(session, input)) return "missing";
      const row = await this.getReview(session, input);
      if (!row || row.reviewer_id !== input.userId || !await this.isReviewer(session, input, input.userId)) return "missing";
      if (!await this.isActive(session, input)) return "changed";
      if (row.decision !== null) return row.decision === input.decision && row.note === (input.note ?? null) ? guard({ kind: "artifact", id: row.artifact_id }, view(row)) : "changed";
      const [updated] = (await session.query<Pick<ReviewRow, "decision" | "note" | "decided_at">>(
        `UPDATE project_delivery_reviews SET decision=$3, note=$4, decided_at=now()
          WHERE pin_id=$1 AND org_id=$2 AND decision IS NULL RETURNING decision, note, decided_at`,
        [input.bindingId, input.orgId, input.decision, input.note ?? null],
      )).rows;
      return updated ? guard({ kind: "artifact", id: row.artifact_id }, view({ ...row, ...updated })) : "changed";
    });
  }

  private async lockProject(session: TenantSession, scope: Scope) {
    // Match the pin writer's general-project lock, so requesting/deciding cannot race a replacement.
    const { rows } = await session.query(
      `SELECT g.id FROM general_projects g JOIN projects p ON p.id = g.id AND p.org_id = g.org_id
        WHERE g.id = $1 AND g.org_id = $2 AND p.status <> 'archived' FOR UPDATE OF g, p`,
      [scope.projectId, scope.orgId],
    );
    return rows.length > 0;
  }

  private async isActive(session: TenantSession, scope: Scope & { bindingId: string }) {
    const { rows } = await session.query(
      `SELECT id FROM project_delivery_pins
        WHERE org_id=$1 AND project_id=$2 AND delivery_code=$3 AND id=$4 AND superseded_at IS NULL`,
      [scope.orgId, scope.projectId, scope.deliveryCode, scope.bindingId],
    );
    return rows.length > 0;
  }

  private async isReviewer(session: TenantSession, scope: Scope, reviewerId: string) {
    const { rows } = await session.query(
      `SELECT m.user_id FROM general_project_members m
        JOIN org_memberships o ON o.org_id = m.org_id AND o.user_id = m.user_id
        WHERE m.org_id=$1 AND m.project_id=$2 AND m.user_id=$3 AND m.role='collaborator'`,
      [scope.orgId, scope.projectId, reviewerId],
    );
    return rows.length > 0;
  }

  private async getReview(session: TenantSession, scope: Scope & { bindingId: string }) {
    const [row] = (await session.query<ReviewRow>(reviewQuery + " AND p.id = $4",
      [scope.orgId, scope.projectId, scope.deliveryCode, scope.bindingId],
    )).rows;
    return row;
  }
}
