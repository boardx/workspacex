/** Shared read predicate for message resolution and capability availability (aliases a/v). */
export const PUBLISHED_AGENT_VERSION_MATCH =
  "v.id=a.published_version_id AND v.agent_id=a.id AND v.org_id IS NOT DISTINCT FROM a.org_id AND v.published_at IS NOT NULL";
export const PUBLISHED_AGENT_ENABLED = "a.status='enabled'";

// RLS limits the rows visible to a member. The ledger additionally binds a
// global definition to the exact version currently offered in the catalog.
export const PUBLISHED_AGENT_IN_SCOPE = `(a.org_id=$1 OR (a.org_id IS NULL AND (
  EXISTS (SELECT 1 FROM ai_catalog_publications pub
    WHERE pub.kind='agent' AND pub.entity_id=a.id AND pub.version_id=v.id)
  OR ai_catalog_legacy_version_runnable('agent',a.id,v.id)
)))`;
