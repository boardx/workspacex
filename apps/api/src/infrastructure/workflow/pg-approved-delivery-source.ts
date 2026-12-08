import { FilesDeliveryError, resolveVisibleFile } from "../../application/files/deliver-artifact";
import { authorize } from "../../application/identity/authorize";
import type { DatabasePort } from "../../application/ports/database.port";
import { discloseDecided, guard, isDisclosed } from "../../application/security/permission-filter";
import type { ConsultingVerification } from "../../application/workflow/consulting-verification";
import { originalDownloadable } from "../../domain/files/ingestion-visibility";
import { toOrgId } from "../../domain/org-id";

type ApprovedRow = {
  artifact_id: string;
  version_id: string;
  version_number: number;
  reviewer_id: string;
  decided_at: Date;
};

export function pgApprovedDeliverySource(
  db: DatabasePort,
  deps: Parameters<typeof resolveVisibleFile>[0],
): ConsultingVerification["approvedSource"] {
  return async (org, userId, { projectId, deliveryCode, bindingId }) => {
    const orgId = toOrgId(org);
    const project = await authorize(deps, {
      orgId, userId, projectId, object: { kind: "project", id: projectId }, action: "settings.manage",
    });
    if (!project.allowed) return null;

    const approved = await db.withTenant(orgId, async session => {
      const [row] = (await session.query<ApprovedRow>(
        `SELECT v.artifact_id, v.id AS version_id, v.version_number, r.reviewer_id, r.decided_at
           FROM project_delivery_pins p
           JOIN projects pr ON pr.id = p.project_id AND pr.org_id = p.org_id
           JOIN project_delivery_reviews r ON r.pin_id = p.id AND r.org_id = p.org_id
           JOIN artifact_versions v ON v.id = p.artifact_version_id AND v.org_id = p.org_id
          WHERE p.org_id = $1 AND p.project_id = $2 AND p.delivery_code = $3 AND p.id = $4
            AND pr.status <> 'archived' AND p.superseded_at IS NULL AND r.decision = 'accepted'`,
        [orgId, projectId, deliveryCode, bindingId],
      )).rows;
      return row ? {
        artifactId: row.artifact_id, versionId: row.version_id,
        review: guard({ kind: "artifact", id: row.artifact_id }, {
          approvedBy: row.reviewer_id, decidedAt: row.decided_at.toISOString(), version: row.version_number,
        }),
      } : null;
    });
    if (!approved) return null;

    try {
      const { version, decision } = await resolveVisibleFile(deps, {
        orgId, userId, artifactId: approved.artifactId, versionId: approved.versionId,
      });
      if (version.projectId !== projectId || !originalDownloadable(version.ingestionStatus)) return null;
      const review = discloseDecided(approved.review, decision);
      if (!isDisclosed(review)) return null;
      return {
        ...review.payload, artifactId: version.artifactId, artifactVersionId: version.versionId,
        sizeBytes: version.sizeBytes, contentHash: version.contentHash, objectKey: version.objectKey,
      };
    } catch (error) {
      if (error instanceof FilesDeliveryError && error.reasonCode === "ARTIFACT_NOT_FOUND") return null;
      throw error;
    }
  };
}
