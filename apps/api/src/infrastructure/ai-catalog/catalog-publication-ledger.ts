import type { TenantSession } from "../../application/ports/database.port";

export async function catalogMarkManaged(
  s: TenantSession,
  kind: string,
  id: string,
) {
  await s.query(
    "INSERT INTO ai_catalog_managed(kind,entity_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    [kind, id],
  );
}
export async function catalogMarkPublished(
  s: TenantSession,
  kind: string,
  id: string,
  version: string,
  actor: string,
  org?: string,
  audience: "all" | "organizations" | "internal" = "all",
  targets: string[] = [],
) {
  if (kind === "agent" && audience !== "internal") {
    const result = await s.query<{ allowed: boolean }>(
      `SELECT NOT EXISTS (
         SELECT 1 FROM unnest(agent_version.skill_version_ids) AS pin(version_id)
         WHERE NOT EXISTS (
           SELECT 1 FROM ai_catalog_publications release
           JOIN skill_versions sv ON sv.id=release.version_id AND sv.skill_id=release.entity_id
           JOIN skills sk ON sk.id=sv.skill_id
           WHERE release.kind='skill' AND release.version_id=pin.version_id AND release.publisher_org_id='org-platform'
             AND sv.published AND sk.status='enabled'
             AND (sv.manifest->'work' IS NULL OR ai_catalog_work_skill_is_verified(sk.id,sv.id,sv.content_digest))
             AND (release.audience='all' OR ($3::text='organizations' AND release.audience='organizations' AND $4::text[] <@ release.target_org_ids))
         )
       ) AS allowed FROM agent_versions agent_version
       WHERE agent_version.id=$2 AND agent_version.agent_id=$1 AND agent_version.published_at IS NOT NULL`,
      [id, version, audience, targets],
    );
    if (!result.rows[0]?.allowed)
      throw new Error("CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION");
  }
  const publisherOrg = org ?? "org-platform";
  // A single recovery transaction can publish the old and current versions.
  // now() would tie both releases and leave org offers sorted by random UUID.
  await s.query(
    `INSERT INTO ai_catalog_publications(org_id,kind,entity_id,version_id,published_by,publisher_org_id,audience,target_org_ids,published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,statement_timestamp()) ON CONFLICT(kind,entity_id,version_id,publisher_org_id) ${org ? "DO UPDATE SET audience=EXCLUDED.audience,target_org_ids=EXCLUDED.target_org_ids" : "DO NOTHING"}`,
    [publisherOrg, kind, id, version, actor, publisherOrg, audience, targets],
  );
}
