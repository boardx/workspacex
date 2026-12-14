-- Allow tenant-scoped internal publications in ai_catalog_publications without
-- requiring 'org-platform' to exist in organizations, and cascade-delete them
-- when their publishing organization is deleted.
ALTER TABLE ai_catalog_publications
  DROP CONSTRAINT IF EXISTS ai_catalog_publications_org_id_check;

ALTER TABLE ai_catalog_publications
  ADD CONSTRAINT ai_catalog_publications_org_id_check
    CHECK (org_id = publisher_org_id OR org_id = 'org-platform');

ALTER TABLE ai_catalog_publications
  DROP CONSTRAINT IF EXISTS ai_catalog_publications_publisher_org_id_fkey,
  ADD CONSTRAINT ai_catalog_publications_publisher_org_id_fkey
    FOREIGN KEY (publisher_org_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- Keep platform-wide write policy strictly scoped to org-platform even when
-- internal publications store org_id = publisher_org_id.
DROP POLICY IF EXISTS ai_catalog_public_write ON ai_catalog_publications;
CREATE POLICY ai_catalog_public_write ON ai_catalog_publications FOR ALL
  USING (org_id = 'org-platform' AND current_setting('app.current_org', true) = 'org-platform')
  WITH CHECK (org_id = 'org-platform' AND current_setting('app.current_org', true) = 'org-platform');

-- Allow tenant members and workflow resolvers to read tenant-owned Work Skill
-- versions that have an internal publication in their own organization;
-- platform-owned Work Skills (org_id IS NULL) still require platform verification.
ALTER POLICY skill_versions_platform_read ON skill_versions USING (
  published
  AND (
    (manifest->'work') IS NULL
    OR org_id = current_setting('app.current_org', true)
    OR ai_catalog_work_skill_is_verified(skill_id, id, content_digest)
  )
  AND catalog_release_enabled('skill', skill_id, id)
  AND EXISTS (SELECT 1 FROM skills s WHERE s.id = skill_versions.skill_id AND s.status = 'enabled')
);

-- Restore parent-organization ON DELETE CASCADE cleanup for tenant-owned immutable
-- versions (platform-owned rows with org_id IS NULL remain strictly immutable).
CREATE OR REPLACE FUNCTION wave2_skill_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.org_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.org_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'published Skill versions and files are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION wave2_agent_version_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.org_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.org_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'published Agent versions are immutable';
END;
$$ LANGUAGE plpgsql;
