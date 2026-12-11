-- The migration runner wraps this file in one transaction. Lock before replacing
-- FKs or temporarily lifting FORCE RLS for the table owner's backfill.
LOCK TABLE agents, agent_versions, skills, skill_versions, skill_version_files,
  skill_contracts, skill_contract_versions
  IN ACCESS EXCLUSIVE MODE;

CREATE UNIQUE INDEX IF NOT EXISTS catalog_contract_version_number ON skill_contract_versions(skill_id,version_number);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_agent_version_parent ON agent_versions(id, agent_id);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_skill_version_parent ON skill_versions(id, skill_id);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_agent_version_label ON agent_versions(agent_id, semantic_label);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_skill_version_label ON skill_versions(skill_id, semantic_label);

-- Installations may have different subsets of the legacy referencing tables.
-- Keep the FK name, column pairing, ON DELETE/UPDATE, and deferral semantics.
DO $$
DECLARE fk record;
BEGIN
  FOR fk IN
    SELECT conrelid::regclass AS child, conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE contype = 'f'
      AND confrelid IN ('agents'::regclass, 'agent_versions'::regclass, 'skills'::regclass, 'skill_versions'::regclass,
                        'skill_contracts'::regclass, 'skill_contract_versions'::regclass)
      AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = confrelid AND attnum = ANY(confkey) AND attname = 'org_id')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.child, fk.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.child, fk.conname,
      replace(replace(fk.definition, ', org_id', ''), 'org_id, ', ''));
  END LOOP;
END $$;

-- Keep the audience of pre-existing tenant definitions without giving tenants
-- ownership or access to future versions added by platform administrators.
CREATE TABLE IF NOT EXISTS ai_catalog_legacy_access (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('agent','skill','skill-contract')),
  entity_id text NOT NULL,
  version_id text,
  UNIQUE NULLS NOT DISTINCT (org_id,kind,entity_id,version_id)
);
ALTER TABLE ai_catalog_legacy_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_legacy_access NO FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS legacy_audience_read ON ai_catalog_legacy_access;
CREATE POLICY legacy_audience_read ON ai_catalog_legacy_access FOR SELECT
  USING (org_id = current_setting('app.current_org',true));
GRANT SELECT ON ai_catalog_legacy_access TO app_rw;

ALTER TABLE agents NO FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_versions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skills NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_versions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_contracts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_contract_versions NO FORCE ROW LEVEL SECURITY;
INSERT INTO ai_catalog_legacy_access(org_id,kind,entity_id,version_id)
  SELECT org_id,'agent',id,NULL FROM agents WHERE org_id <> 'org-platform'
  UNION ALL SELECT org_id,'agent',agent_id,id FROM agent_versions WHERE org_id <> 'org-platform'
  UNION ALL SELECT org_id,'skill',id,NULL FROM skills WHERE org_id <> 'org-platform'
  UNION ALL SELECT org_id,'skill',skill_id,id FROM skill_versions WHERE org_id <> 'org-platform'
  UNION ALL SELECT org_id,'skill-contract',id,NULL FROM skill_contracts WHERE org_id <> 'org-platform'
  UNION ALL SELECT org_id,'skill-contract',skill_id,id FROM skill_contract_versions WHERE org_id <> 'org-platform'
  ON CONFLICT DO NOTHING;
ALTER TABLE ai_catalog_legacy_access FORCE ROW LEVEL SECURITY;

-- Pending edits are keyed by the editing scope and Agent. Match the original
-- pair before clearing it, so a stale unrelated draft is never reassigned.
ALTER TABLE ai_catalog_agent_drafts NO FORCE ROW LEVEL SECURITY;
UPDATE ai_catalog_agent_drafts d SET org_id = 'org-platform'
FROM agents a WHERE a.id = d.agent_id AND a.org_id = d.org_id AND d.org_id <> 'org-platform';
ALTER TABLE ai_catalog_agent_drafts FORCE ROW LEVEL SECURITY;

ALTER TABLE agent_versions DISABLE TRIGGER agent_versions_immutable_trg;
ALTER TABLE skill_versions DISABLE TRIGGER skill_versions_immutable_trg;
ALTER TABLE skill_version_files DISABLE TRIGGER skill_version_files_immutable_trg;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agents','agent_versions','skills','skill_versions','skill_version_files','skill_contracts','skill_contract_versions'] LOOP
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN org_id DROP NOT NULL', t);
    EXECUTE format('UPDATE %I SET org_id = NULL WHERE org_id IS NOT NULL', t);
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS catalog_unowned', t);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT catalog_unowned CHECK (org_id IS NULL)', t);
    -- Remove the tenant root FK so future calls to kernel_apply_org_freeze_policies
    -- cannot reinstall freeze checks for a nonexistent owning tenant.
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, t || '_org_id_fkey');
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_org_frozen_ins', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_org_frozen_upd', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_org_frozen_del', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT WITH CHECK (kernel_org_is_writable(''org-platform''))', t || '_org_frozen_ins', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE WITH CHECK (kernel_org_is_writable(''org-platform''))', t || '_org_frozen_upd', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE USING (kernel_org_is_writable(''org-platform''))', t || '_org_frozen_del', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (current_setting(''app.current_org'',true) = ''org-platform'') WITH CHECK (current_setting(''app.current_org'',true) = ''org-platform'')', t || '_tenant', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

ALTER TABLE agent_versions ENABLE TRIGGER agent_versions_immutable_trg;
ALTER TABLE skill_versions ENABLE TRIGGER skill_versions_immutable_trg;
ALTER TABLE skill_version_files ENABLE TRIGGER skill_version_files_immutable_trg;

-- Declarative skills and file-backed skills have independent ID spaces.
ALTER TABLE ai_catalog_publications DROP CONSTRAINT IF EXISTS ai_catalog_publications_kind_check;
ALTER TABLE ai_catalog_publications ADD CONSTRAINT ai_catalog_publications_kind_check
  CHECK (kind IN ('agent','skill','skill-contract'));

DROP POLICY IF EXISTS skill_contracts_release_read ON skill_contracts;
CREATE POLICY skill_contracts_release_read ON skill_contracts FOR SELECT USING (
  status='已启用' AND visibility='org-wide' AND NOT archived AND EXISTS (
    SELECT 1 FROM ai_catalog_publications p WHERE p.kind='skill-contract'
      AND p.entity_id=skill_contracts.id AND p.version_id=skill_contracts.current_version_id
  )
);
DROP POLICY IF EXISTS skill_contract_versions_release_read ON skill_contract_versions;
CREATE POLICY skill_contract_versions_release_read ON skill_contract_versions FOR SELECT USING (
  state='已生效' AND EXISTS (
    SELECT 1 FROM skill_contracts s JOIN ai_catalog_publications p ON p.kind='skill-contract'
      AND p.entity_id=s.id AND p.version_id=s.current_version_id
    WHERE s.id=skill_contract_versions.skill_id AND s.current_version_id=skill_contract_versions.id
      AND s.status='已启用' AND s.visibility='org-wide' AND NOT s.archived
  )
);
DROP POLICY IF EXISTS skill_contracts_legacy_read ON skill_contracts;
CREATE POLICY skill_contracts_legacy_read ON skill_contracts FOR SELECT USING (EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill-contract' AND g.entity_id=skill_contracts.id AND g.version_id IS NULL
));
DROP POLICY IF EXISTS skill_contract_versions_legacy_read ON skill_contract_versions;
CREATE POLICY skill_contract_versions_legacy_read ON skill_contract_versions FOR SELECT USING (EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill-contract' AND g.entity_id=skill_contract_versions.skill_id AND g.version_id=skill_contract_versions.id
));
DROP POLICY IF EXISTS agents_legacy_read ON agents;
CREATE POLICY agents_legacy_read ON agents FOR SELECT USING (EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='agent' AND g.entity_id=agents.id AND g.version_id IS NULL
));
DROP POLICY IF EXISTS agent_versions_legacy_read ON agent_versions;
CREATE POLICY agent_versions_legacy_read ON agent_versions FOR SELECT USING (EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='agent' AND g.entity_id=agent_versions.agent_id AND g.version_id=agent_versions.id
));
DROP POLICY IF EXISTS skills_legacy_read ON skills;
CREATE POLICY skills_legacy_read ON skills FOR SELECT USING (EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill' AND g.entity_id=skills.id AND g.version_id IS NULL
));
DROP POLICY IF EXISTS skill_versions_legacy_read ON skill_versions;
CREATE POLICY skill_versions_legacy_read ON skill_versions FOR SELECT USING (EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill' AND g.entity_id=skill_versions.skill_id AND g.version_id=skill_versions.id
));

DROP POLICY IF EXISTS agents_catalog_release_read ON agents;
CREATE POLICY agents_catalog_release_read ON agents FOR SELECT USING (
  status = 'enabled' AND publish_state = '运行中' AND visibility = '全组织可用'
  AND EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind = 'agent'
    AND p.entity_id = agents.id AND p.version_id = agents.published_version_id)
);
DROP POLICY IF EXISTS agent_versions_catalog_release_read ON agent_versions;
CREATE POLICY agent_versions_catalog_release_read ON agent_versions FOR SELECT USING (
  published_at IS NOT NULL AND EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind='agent'
    AND p.entity_id=agent_versions.agent_id AND p.version_id=agent_versions.id)
  AND (EXISTS (SELECT 1 FROM agents a WHERE a.id = agent_versions.agent_id
    AND a.status='enabled' AND a.publish_state='运行中' AND a.visibility='全组织可用' AND a.published_version_id = agent_versions.id)
    OR EXISTS (SELECT 1 FROM agent_runs r WHERE r.org_id=current_setting('app.current_org',true)
      AND r.agent_id=agent_versions.agent_id AND r.agent_version_id=agent_versions.id))
);
DROP POLICY IF EXISTS skills_platform_read ON skills;
CREATE POLICY skills_platform_read ON skills FOR SELECT USING (
  status = 'enabled' AND EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind = 'skill' AND p.entity_id = skills.id)
);
DROP POLICY IF EXISTS skill_versions_platform_read ON skill_versions;
CREATE POLICY skill_versions_platform_read ON skill_versions FOR SELECT USING (
  published AND ((manifest->'work') IS NULL OR ai_catalog_work_skill_is_verified(skill_id,id,content_digest))
  AND EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind = 'skill'
    AND p.entity_id = skill_versions.skill_id AND p.version_id = skill_versions.id)
  AND EXISTS (SELECT 1 FROM skills s WHERE s.id = skill_versions.skill_id AND s.status='enabled')
);
DROP POLICY IF EXISTS skill_version_files_platform_read ON skill_version_files;
CREATE POLICY skill_version_files_platform_read ON skill_version_files FOR SELECT USING (
  EXISTS (SELECT 1 FROM skill_versions v WHERE v.id = skill_version_files.version_id)
);
DROP POLICY IF EXISTS capability_listings_platform_read ON capability_listings;
CREATE POLICY capability_listings_platform_read ON capability_listings FOR SELECT USING (
  org_id = 'org-platform' AND scope = 'org-wide' AND enabled AND (
    (kind = 'agent' AND EXISTS (SELECT 1 FROM agents WHERE id = capability_listings.id))
    OR (kind = 'skill' AND EXISTS (SELECT 1 FROM skills WHERE id = capability_listings.id))
  )
);

CREATE OR REPLACE FUNCTION wave2_skill_file_insert_before_publish() RETURNS trigger AS $$
DECLARE parent_published boolean;
BEGIN
  IF current_setting('app.current_org', true) IS DISTINCT FROM 'org-platform' THEN
    RAISE EXCEPTION 'Skill files require platform administration';
  END IF;
  SELECT published INTO parent_published FROM skill_versions WHERE id = NEW.version_id FOR UPDATE;
  IF parent_published IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'published Skill versions and files are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION wave2_publish_skill_version(p_org text, p_version text) RETURNS void AS $$
DECLARE current_published boolean;
BEGIN
  IF p_org IS DISTINCT FROM 'org-platform' OR current_setting('app.current_org', true) IS DISTINCT FROM p_org
     OR NOT kernel_org_is_writable(p_org) THEN
    RAISE EXCEPTION 'Skill version publish requires platform administration';
  END IF;
  SELECT published INTO current_published FROM skill_versions WHERE id = p_version FOR UPDATE;
  IF current_published IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Skill version is not a publishable draft';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM skill_version_files WHERE version_id = p_version AND path = 'SKILL.md') THEN
    RAISE EXCEPTION 'Skill version requires exactly one root SKILL.md before publish';
  END IF;
  UPDATE skill_versions SET published = true WHERE id = p_version;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION wave2_skill_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'published Skill versions and files are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION wave2_agent_version_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'published Agent versions are immutable';
END;
$$ LANGUAGE plpgsql;

-- Install organization lifecycle protections on the historical access ledger.
SELECT kernel_apply_org_freeze_policies();

CREATE OR REPLACE FUNCTION verify_skill_execution_representation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM skill_versions WHERE id=NEW.version_id
    AND content_digest=encode(sha256(convert_to(NEW.representation,'UTF8')),'hex')) THEN
    RAISE EXCEPTION 'skill execution representation does not match immutable version';
  END IF;
  RETURN NEW;
END;
$$;

-- Historical grants allow reading pins even after withdrawal. New execution
-- additionally checks the release backing each exact installed copy.
CREATE INDEX IF NOT EXISTS ai_catalog_enablements_local_version_idx
  ON ai_catalog_enablements (org_id,kind,local_id,local_version_id);
CREATE OR REPLACE FUNCTION ai_catalog_legacy_version_runnable(release_kind text, local_entity text, local_version text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ai_catalog_legacy_access g
    WHERE g.org_id=current_setting('app.current_org',true) AND g.kind=release_kind
      AND g.entity_id=local_entity AND g.version_id=local_version
  ) AND NOT EXISTS (
    SELECT 1 FROM public.ai_catalog_enablements e
    WHERE e.org_id=current_setting('app.current_org',true) AND e.kind=release_kind
      AND e.local_id=local_entity AND e.local_version_id=local_version
      AND NOT EXISTS (
        SELECT 1 FROM public.ai_catalog_publications p
        WHERE p.kind=e.kind AND p.entity_id=e.origin_id AND p.version_id=e.origin_version_id
          AND ((p.kind='agent' AND EXISTS (
            SELECT 1 FROM public.agents a WHERE a.id=p.entity_id AND a.published_version_id=p.version_id
              AND a.status='enabled' AND a.publish_state='运行中' AND a.visibility='全组织可用'
          )) OR (p.kind='skill' AND EXISTS (
            SELECT 1 FROM public.skill_versions v JOIN public.skills s ON s.id=v.skill_id
            WHERE v.id=p.version_id AND v.skill_id=p.entity_id AND v.published AND s.status='enabled'
              AND ((v.manifest->'work') IS NULL OR public.ai_catalog_work_skill_is_verified(v.skill_id,v.id,v.content_digest))
          )))
      )
  );
$$;
REVOKE ALL ON FUNCTION ai_catalog_legacy_version_runnable(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_catalog_legacy_version_runnable(text,text,text) TO app_rw;
