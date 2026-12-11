import type { TenantSession } from "../../application/ports/database.port";
import type { SkillExecutionViewer } from "../../application/agent-run/ports";
import type { OrgId } from "../../domain/org-id";
import { isSkillVisibleTo, type SkillVisibilityScope } from "../../domain/skill/visibility-scope";

// File-backed skills store team visibility on their capability listing. Older
// imports without a listing retain their original org-wide default.
export const SKILL_LISTING_JOIN = `LEFT JOIN capability_listings skill_listing
  ON skill_listing.kind='skill' AND skill_listing.id=sk.id
    AND skill_listing.org_id=current_setting('app.current_org',true)`;
export const SKILL_VISIBILITY_COLUMNS =
  "COALESCE(skill_listing.scope,'org-wide') AS visibility, skill_listing.owner_team_id";

export interface SkillListingVisibility {
  visibility: SkillVisibilityScope;
  owner_team_id: string | null;
}

export function visibleSkillVersionIds(
  rows: readonly (SkillListingVisibility & { version_id: string })[],
  requesterTeamId: string | null,
): readonly string[] {
  return rows.filter(row => isSkillVisibleTo({
    visibility: row.visibility, ownerTeamId: row.owner_team_id, requesterTeamId,
  })).map(row => row.version_id);
}

/** A delegated tool uses the accepted root message author, never a model-provided actor. */
export async function skillRequesterTeam(
  session: TenantSession, orgId: OrgId, viewer?: SkillExecutionViewer,
): Promise<string | null> {
  if (!viewer) return null;
  const result = await session.query<{ team_id: string | null }>(
    `SELECT membership.team_id FROM org_memberships membership
      WHERE membership.org_id=$1 AND membership.user_id=COALESCE($2::text,(
        SELECT m.author_id FROM agent_runs r JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id
         WHERE r.org_id=$1 AND r.id=$3 AND m.author_kind='human'
      ))`,
    [orgId, typeof viewer === "string" ? viewer : null, typeof viewer === "string" ? null : viewer.parentRunId],
  );
  return result.rows[0]?.team_id ?? null;
}
