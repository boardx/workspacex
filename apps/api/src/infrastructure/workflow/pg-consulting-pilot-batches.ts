import { randomUUID } from "node:crypto";
import { authorize, type AuthorizeDeps } from "../../application/identity/authorize";
import { discloseDecided, guard, isDisclosed } from "../../application/security/permission-filter";
import type { DatabasePort } from "../../application/ports/database.port";
import type { ConsultingPilotBatchScope, ConsultingPilotBatchWriter } from "../../application/workflow/consulting-pilot";
import { toOrgId } from "../../domain/org-id";

type BatchRow = {
  id: string;
  origin_run_id: string;
  opened_at: Date;
  artifact_version_id: string;
  source_sha256: string;
};

function receipt(input: ConsultingPilotBatchScope, row: BatchRow) {
  return {
    projectId: input.projectId, bindingId: input.bindingId, deliveryCode: input.deliveryCode,
    queue: input.queue, sampleLimit: input.sampleLimit, batchId: row.id, originRunId: row.origin_run_id,
    approvedBy: input.approvedBy, artifactVersionId: row.artifact_version_id, sourceSha256: row.source_sha256,
    openedAt: row.opened_at.toISOString(), environment: "isolated" as const,
  };
}

export class PgConsultingPilotBatches implements ConsultingPilotBatchWriter {
  constructor(private readonly db: DatabasePort, private readonly auth: AuthorizeDeps) {}

  async recover(input: ConsultingPilotBatchScope) {
    const orgId = toOrgId(input.orgId);
    const ref = { kind: "project", id: input.projectId } as const;
    const allowed = await authorize(this.auth, {
      orgId, userId: input.initiatorId, projectId: input.projectId, object: ref, action: "settings.manage",
    });
    if (!allowed.allowed) return null;
    const result = await this.db.withTenant(orgId, async session => {
      const [row] = (await session.query<BatchRow>(`
        SELECT id, origin_run_id, opened_at, artifact_version_id, source_sha256 FROM consulting_pilot_batches
         WHERE org_id = $1 AND project_id = $2 AND pin_id = $3 AND origin_run_id = $4
           AND approved_by = $5 AND queue = $6 AND sample_limit = $7`,
      [input.orgId, input.projectId, input.bindingId, input.runId, input.approvedBy, input.queue, input.sampleLimit])).rows;
      return row ? guard(ref, receipt(input, row)) : null;
    });
    if (!result) return null;
    const view = discloseDecided(result, allowed);
    return isDisclosed(view) ? view.payload : null;
  }

  async open(input: Parameters<ConsultingPilotBatchWriter["open"]>[0]) {
    const orgId = toOrgId(input.orgId);
    const ref = { kind: "project", id: input.projectId } as const;
    const allowed = await authorize(this.auth, {
      orgId, userId: input.initiatorId, projectId: input.projectId, object: ref, action: "settings.manage",
    });
    if (!allowed.allowed) return null;
    const result = await this.db.withTenant(orgId, async session => {
      // Serialize with delivery repinning and project archival before rechecking authorization.
      const active = await session.query(`
        SELECT g.id FROM general_projects g JOIN projects p ON p.id = g.id AND p.org_id = g.org_id
         WHERE g.org_id = $1 AND g.id = $2 AND p.status <> 'archived'
         FOR UPDATE OF g, p`, [input.orgId, input.projectId]);
      if (active.rows.length === 0) return null;
      const allowed = await session.query(`
        SELECT pin.id
          FROM project_delivery_pins pin
          JOIN project_delivery_reviews r ON r.org_id = pin.org_id AND r.pin_id = pin.id
          JOIN general_project_members reviewer ON reviewer.org_id = pin.org_id
            AND reviewer.project_id = pin.project_id AND reviewer.user_id = r.reviewer_id
          JOIN general_project_members owner ON owner.org_id = pin.org_id
            AND owner.project_id = pin.project_id AND owner.user_id = $7
          JOIN org_memberships m ON m.org_id = reviewer.org_id AND m.user_id = reviewer.user_id
          JOIN org_memberships actor ON actor.org_id = owner.org_id AND actor.user_id = owner.user_id
         WHERE pin.org_id = $1 AND pin.project_id = $2 AND pin.id = $3 AND pin.superseded_at IS NULL
           AND pin.delivery_code = $4 AND pin.artifact_version_id = $5
           AND r.decision = 'accepted' AND r.reviewer_id = $6 AND reviewer.role = 'collaborator' AND owner.role = 'owner'`,
      [input.orgId, input.projectId, input.bindingId, input.deliveryCode, input.artifactVersionId, input.approvedBy, input.initiatorId]);
      if (allowed.rows.length === 0) return null;

      const [inserted] = (await session.query<BatchRow>(`
        INSERT INTO consulting_pilot_batches (
          id, org_id, project_id, pin_id, origin_run_id, queue, sample_limit, approved_by, artifact_version_id, source_sha256
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT (org_id, project_id, pin_id) DO NOTHING
        RETURNING id, origin_run_id, opened_at, artifact_version_id, source_sha256`,
      [randomUUID(), input.orgId, input.projectId, input.bindingId, input.runId, input.queue,
       input.sampleLimit, input.approvedBy, input.artifactVersionId, input.sourceSha256])).rows;
      return inserted ? guard(ref, receipt(input, inserted)) : null;
    });
    if (!result) return this.recover(input);
    const view = discloseDecided(result, allowed);
    return isDisclosed(view) ? view.payload : null;
  }
}
