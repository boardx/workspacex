/** Resolve a tenant's enabled version before falling back to the owner's published head. */
export const ACTIVE_AGENT_VERSION = `COALESCE((
  SELECT e.origin_version_id FROM ai_catalog_enablements e
  WHERE e.org_id=$1 AND e.kind='agent' AND e.origin_id=a.id
  ORDER BY e.enabled_at DESC, e.origin_version_id DESC LIMIT 1
), (
  SELECT p.version_id FROM ai_catalog_publications p
  WHERE p.publisher_org_id=$1 AND p.kind='agent' AND p.entity_id=a.id AND p.audience='internal'
  ORDER BY p.published_at DESC, p.version_id DESC LIMIT 1
), a.published_version_id)`;
export const PUBLISHED_AGENT_VERSION_MATCH =
  `v.id=${ACTIVE_AGENT_VERSION} AND v.agent_id=a.id AND v.org_id IS NOT DISTINCT FROM a.org_id AND v.published_at IS NOT NULL`;
export const PUBLISHED_AGENT_ENABLED = "a.status='enabled'";
export const PUBLISHED_AGENT_IN_SCOPE = `(
  catalog_release_enabled('agent',a.id,v.id)
  OR (a.org_id IS NULL AND ai_catalog_legacy_version_runnable('agent',a.id,v.id))
  OR (a.org_id=$1 AND v.id=a.published_version_id AND EXISTS (
    SELECT 1 FROM capability_listings own WHERE own.org_id=$1 AND own.kind='agent' AND own.id=a.id AND own.enabled
  ))
)`;
