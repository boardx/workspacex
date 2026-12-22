// Chat must apply the same publication check when selecting and loading a pin.
// Only the owning tenant's internal release is independent of platform verification.
// An explicit disable wins even if the underlying skill status hasn't caught up.
// Older imports may have no listing. RLS, published state and team scope still apply.
export const CHAT_SKILL_RELEASE = `(
  skill_listing.enabled IS DISTINCT FROM FALSE AND (
    ai_catalog_legacy_version_runnable('skill',sk.id,v.id) OR EXISTS (
      SELECT 1 FROM ai_catalog_publications p
       WHERE p.kind='skill' AND p.entity_id=sk.id AND p.version_id=v.id
         AND (
           (v.manifest->'work') IS NULL
           OR (v.org_id=current_setting('app.current_org',true) AND sk.org_id=v.org_id
               AND p.publisher_org_id=v.org_id AND p.audience='internal')
           OR ai_catalog_work_skill_is_verified(sk.id,v.id,v.content_digest)
         )
    )
  )
)`;
