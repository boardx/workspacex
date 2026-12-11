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
) {
  await s.query(
    "INSERT INTO ai_catalog_publications(kind,entity_id,version_id,published_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [kind, id, version, actor],
  );
}
