import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { SkillVersionResolverPort } from "../../application/workflow/workflow-ports";
import { toOrgId } from "../../domain/org-id";

/** Existing instances retain their tenant catalog coordinate after deprecation.
 * A tenant entry reserves its stable ID even if its pinned version is unavailable.
 */
export async function workflowSkillVersion(
  session: TenantSession, orgId: string, stableId: string, version: string, allowDeprecated: boolean,
): Promise<{ id: string; semantic_label: string } | null> {
  const { rows } = await session.query<{ id: string; semantic_label: string }>(
    `WITH tenant_entry AS (
       SELECT skill_id,channel FROM skill_catalog_entries WHERE org_id=$1 AND stable_id=$2
     )
     SELECT v.id,v.semantic_label FROM skill_versions v JOIN skills sk ON sk.id=v.skill_id
     WHERE ((v.org_id IS NULL AND sk.org_id IS NULL) OR (v.org_id=$1 AND sk.org_id=$1))
       AND v.semantic_label=$3 AND v.published AND sk.status='enabled'
       AND (
         EXISTS (SELECT 1 FROM tenant_entry e WHERE e.skill_id=sk.id AND ($4 OR e.channel <> 'deprecated'))
         OR (NOT EXISTS (SELECT 1 FROM tenant_entry) AND v.manifest#>>'{work,stableId}'=$2)
       )
       AND (
         (EXISTS (SELECT 1 FROM tenant_entry e WHERE e.skill_id=sk.id)
          AND (v.org_id=$1 OR ai_catalog_legacy_version_runnable('skill',sk.id,v.id)))
         OR (EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind='skill'
                       AND p.entity_id=sk.id AND p.version_id=v.id)
             AND (v.manifest->'work' IS NULL OR v.org_id=$1 OR ai_catalog_work_skill_is_verified(sk.id,v.id,v.content_digest)))
       )
     LIMIT 2`,
    [orgId, stableId, version, allowDeprecated],
  );
  return rows.length === 1 ? rows[0]! : null;
}

export class PgSkillCatalogVersionResolver implements SkillVersionResolverPort {
  constructor(private readonly db: DatabasePort) {}

  resolve(orgId: string, stableId: string, versionRange: string): Promise<string | null> {
    return this.db.withTenant(toOrgId(orgId), async session =>
      (await workflowSkillVersion(session, orgId, stableId, versionRange, false))?.semantic_label ?? null,
    );
  }
}
