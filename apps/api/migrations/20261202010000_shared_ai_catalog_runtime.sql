-- Public catalog releases are read-only in consuming tenants. The existing
-- tenant policies still govern inserts, updates and deletes.
DROP POLICY IF EXISTS agents_catalog_release_read ON agents;
CREATE POLICY agents_catalog_release_read ON agents FOR SELECT USING (
  org_id = 'org-platform' AND status = 'enabled' AND publish_state = '运行中'
  AND visibility = '全组织可用'
  AND EXISTS (
    SELECT 1 FROM ai_catalog_publications p
    WHERE p.kind = 'agent' AND p.entity_id = agents.id
      AND p.version_id = agents.published_version_id
  )
);

DROP POLICY IF EXISTS agent_versions_catalog_release_read ON agent_versions;
CREATE POLICY agent_versions_catalog_release_read ON agent_versions FOR SELECT USING (
  org_id = 'org-platform' AND published_at IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM ai_catalog_publications p
    WHERE p.kind = 'agent' AND p.entity_id = agent_versions.agent_id
      AND p.version_id = agent_versions.id
  )
  AND (
    EXISTS (
      SELECT 1 FROM agents a WHERE a.org_id = 'org-platform'
        AND a.id = agent_versions.agent_id AND a.published_version_id = agent_versions.id
    )
    OR EXISTS (
      SELECT 1 FROM agent_runs r WHERE r.org_id = current_setting('app.current_org', true)
        AND r.agent_id = agent_versions.agent_id AND r.agent_version_id = agent_versions.id
    )
  )
);

-- Return only release eligibility. The function's fixed tenant setting is restored
-- on return; consuming tenants never receive the platform's evaluation records.
CREATE OR REPLACE FUNCTION ai_catalog_work_skill_is_verified(
  release_skill text, release_version text, release_digest text
) RETURNS boolean
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  previous_org text := current_setting('app.current_org', true);
  eligible boolean;
BEGIN
  PERFORM set_config('app.current_org', 'org-platform', true);
  SELECT EXISTS (
    SELECT 1 FROM public.ai_catalog_publications p
    JOIN public.skill_catalog_entries e ON e.org_id = 'org-platform' AND e.skill_id = p.entity_id
    JOIN public.skill_gate_records g ON g.org_id = e.org_id AND g.skill_id = e.skill_id
      AND g.skill_version_id = p.version_id
    WHERE p.kind = 'skill' AND p.entity_id = release_skill AND p.version_id = release_version
      AND e.channel = 'verified'
      AND g.subject_version_digest = 'sha256:' || release_digest
      AND g.status->>'subjectVersionDigest' = g.subject_version_digest
      AND g.status->>'stableId' = e.stable_id
      AND g.status->'gates' @> '[{"gate":"G5","outcome":"pass"}]'::jsonb
  ) INTO eligible;
  PERFORM set_config('app.current_org', coalesce(previous_org, ''), true);
  RETURN eligible;
END;
$$;
REVOKE ALL ON FUNCTION ai_catalog_work_skill_is_verified(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_catalog_work_skill_is_verified(text, text, text) TO app_rw;

DROP POLICY IF EXISTS skills_platform_read ON skills;
CREATE POLICY skills_platform_read ON skills FOR SELECT USING (
  org_id = 'org-platform' AND (
    NOT EXISTS (SELECT 1 FROM ai_catalog_managed m WHERE m.kind = 'skill' AND m.entity_id = skills.id)
    OR (status = 'enabled' AND EXISTS (
      SELECT 1 FROM ai_catalog_publications p WHERE p.kind = 'skill' AND p.entity_id = skills.id
    ))
  )
);

DROP POLICY IF EXISTS skill_versions_platform_read ON skill_versions;
CREATE POLICY skill_versions_platform_read ON skill_versions FOR SELECT USING (
  org_id = 'org-platform' AND (
    NOT EXISTS (SELECT 1 FROM ai_catalog_managed m WHERE m.kind = 'skill' AND m.entity_id = skill_versions.skill_id)
    OR (published
      AND ((manifest->'work') IS NULL OR ai_catalog_work_skill_is_verified(skill_id, id, content_digest))
      AND EXISTS (
        SELECT 1 FROM ai_catalog_publications p WHERE p.kind = 'skill'
          AND p.entity_id = skill_versions.skill_id AND p.version_id = skill_versions.id
      )
      AND EXISTS (
        SELECT 1 FROM skills sk WHERE sk.org_id = 'org-platform' AND sk.id = skill_versions.skill_id
          AND sk.status = 'enabled'
      ))
  )
);

DROP POLICY IF EXISTS skill_version_files_platform_read ON skill_version_files;
CREATE POLICY skill_version_files_platform_read ON skill_version_files FOR SELECT USING (
  org_id = 'org-platform' AND EXISTS (
    SELECT 1 FROM skill_versions v
    WHERE v.id = skill_version_files.version_id AND v.org_id = skill_version_files.org_id
  )
);

DROP POLICY IF EXISTS capability_listings_platform_read ON capability_listings;
CREATE POLICY capability_listings_platform_read ON capability_listings FOR SELECT USING (
  org_id = 'org-platform' AND scope = 'org-wide' AND (
    (kind = 'agent' AND enabled AND EXISTS (
      SELECT 1 FROM agents a WHERE a.org_id = 'org-platform' AND a.id = capability_listings.id
    ))
    OR (kind = 'skill' AND NOT EXISTS (
      SELECT 1 FROM ai_catalog_managed m WHERE m.kind = 'skill' AND m.entity_id = capability_listings.id
    ))
  )
);
