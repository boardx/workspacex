import { randomUUID } from "node:crypto";
import type { DatabasePort } from "../../application/ports/database.port";
import { discloseDecided, guard, isDisclosed } from "../../application/security/permission-filter";
import type { SkillVersionVisibilityPort } from "../../application/skill/trial-run-async-ports";
import { decideCapabilityVisibility } from "../../domain/identity/capability-listing";
import { isOrgRole } from "../../domain/identity/roles";
import type { OrgId } from "../../domain/org-id";
import {
  SKILL_LISTING_JOIN,
  SKILL_VISIBILITY_COLUMNS,
  type SkillListingVisibility,
} from "./wave2-skill-visibility";

interface VisibilityRow extends SkillListingVisibility {
  readonly skill_id: string;
}

interface MembershipRow {
  readonly org_role: string;
  readonly team_id: string | null;
}

export class PgSkillTrialRunVisibility implements SkillVersionVisibilityPort {
  constructor(private readonly db: DatabasePort) {}

  isVersionVisible(input: {
    readonly orgId: OrgId;
    readonly actorId: string;
    readonly versionId: string;
  }): Promise<boolean> {
    return this.db.withTenant(input.orgId, async (s) => {
      if (input.actorId.trim().length > 0) {
        await s.query("SELECT set_config('app.current_user_id', $1, true)", [input.actorId]);
      }

      const membershipResult = await s.query<MembershipRow>(
        "SELECT org_role, team_id FROM org_memberships WHERE org_id = $1 AND user_id = $2",
        [input.orgId, input.actorId],
      );
      const membership = membershipResult.rows[0];
      const orgRole = membership && isOrgRole(membership.org_role) ? membership.org_role : null;
      if (orgRole === null) return false;

      const result = await s.query<VisibilityRow>(
        `SELECT sk.id AS skill_id, ${SKILL_VISIBILITY_COLUMNS}
           FROM skill_versions v
           JOIN skills sk ON sk.id = v.skill_id
           ${SKILL_LISTING_JOIN}
          WHERE v.id = $1
            AND sk.status = 'enabled'
            AND (
              (v.org_id IS NOT DISTINCT FROM NULLIF($2::text, 'org-platform'))
              OR (
                v.published
                AND (
                  ai_catalog_legacy_version_runnable('skill', sk.id, v.id)
                  OR EXISTS (
                    SELECT 1 FROM ai_catalog_publications p
                     WHERE p.kind = 'skill' AND p.entity_id = sk.id AND p.version_id = v.id
                       AND ((v.manifest->'work') IS NULL OR ai_catalog_work_skill_is_verified(sk.id, v.id, v.content_digest))
                  )
                )
              )
            )`,
        [input.versionId, input.orgId],
      );

      const row = result.rows[0];
      if (!row) return false;

      const guarded = guard({ kind: "capability", id: row.skill_id }, true);
      const decision = decideCapabilityVisibility({
        decisionId: randomUUID(),
        orgRole,
        requesterTeamId: membership?.team_id ?? null,
        scope: row.visibility,
        ownerTeamId: row.owner_team_id,
      });
      return isDisclosed(discloseDecided(guarded, decision));
    });
  }
}
