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
  await s.query(
    `INSERT INTO ai_catalog_publications(kind,entity_id,version_id,published_by,publisher_org_id,audience,target_org_ids) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(kind,entity_id,version_id,publisher_org_id) ${org ? "DO UPDATE SET audience=EXCLUDED.audience,target_org_ids=EXCLUDED.target_org_ids" : "DO NOTHING"}`,
    [kind, id, version, actor, org ?? "org-platform", audience, targets],
  );
}
