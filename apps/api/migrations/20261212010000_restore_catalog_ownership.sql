-- The legacy audience ledger was populated from the exact parent and version
-- rows before their tenant keys were cleared. Conflicting evidence stays NULL.
LOCK TABLE agents,agent_versions,skills,skill_versions,skill_version_files,
  skill_contracts,skill_contract_versions,ai_catalog_legacy_access,ai_catalog_agent_drafts
  IN ACCESS EXCLUSIVE MODE;
ALTER TABLE ai_catalog_legacy_access NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_agent_drafts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_versions DISABLE TRIGGER agent_versions_immutable_trg;
ALTER TABLE skill_versions DISABLE TRIGGER skill_versions_immutable_trg;
ALTER TABLE skill_version_files DISABLE TRIGGER skill_version_files_immutable_trg;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agents','agent_versions','skills','skill_versions','skill_version_files','skill_contracts','skill_contract_versions'] LOOP
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS catalog_unowned',t);
    IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=t::regclass AND conname=t||'_org_id_fkey') THEN
      EXECUTE format('ALTER TABLE %I ADD FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE',t);
    END IF;
  END LOOP;
END $$;
ALTER TABLE ai_catalog_enablements NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_managed NO FORCE ROW LEVEL SECURITY;
CREATE TEMP TABLE catalog_restored ON COMMIT DROP AS
 SELECT kind,entity_id,min(org_id) AS org_id FROM ai_catalog_legacy_access
 WHERE NOT EXISTS(SELECT 1 FROM ai_catalog_enablements e WHERE e.kind=ai_catalog_legacy_access.kind AND e.local_id=ai_catalog_legacy_access.entity_id)
 AND NOT EXISTS(SELECT 1 FROM ai_catalog_managed m WHERE m.kind=ai_catalog_legacy_access.kind AND m.entity_id=ai_catalog_legacy_access.entity_id)
 GROUP BY kind,entity_id HAVING count(DISTINCT org_id)=1 AND bool_or(version_id IS NULL);
-- A legacy audience is not provenance. Require a tenant-scoped create audit
-- by the recorded creator, corroborated by membership, and veto platform or
-- conflicting evidence. Undocumented historical authoring stays unowned.
ALTER TABLE ai_catalog_changes NO FORCE ROW LEVEL SECURITY;
CREATE TEMP TABLE catalog_membership_rls ON COMMIT DROP AS
 SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid='org_memberships'::regclass;
ALTER TABLE org_memberships NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_publications NO FORCE ROW LEVEL SECURITY;
DELETE FROM catalog_restored o WHERE EXISTS(SELECT 1 FROM ai_catalog_publications p WHERE p.kind=o.kind AND p.entity_id=o.entity_id)
 OR EXISTS(SELECT 1 FROM ai_catalog_changes c WHERE c.kind=o.kind AND c.entity_id=o.entity_id AND (c.org_id='org-platform' OR (c.action='create' AND c.org_id<>o.org_id)))
 OR NOT EXISTS(
   SELECT 1 FROM (
     SELECT 'agent' AS kind,id,creator_id AS author FROM agents WHERE catalog_source='org' AND source='self'
     UNION ALL SELECT 'skill',id,creator_id FROM skills
     UNION ALL SELECT 'skill-contract',id,created_by FROM skill_contracts WHERE source='自建'
   ) d
   JOIN ai_catalog_changes c ON c.kind=d.kind AND c.entity_id=d.id AND c.actor_id=d.author AND c.action='create'
   JOIN org_memberships m ON m.org_id=c.org_id AND m.user_id=d.author
   WHERE d.kind=o.kind AND d.id=o.entity_id AND c.org_id=o.org_id
    AND NOT EXISTS(SELECT 1 FROM ai_catalog_changes c2 WHERE c2.kind=d.kind AND c2.entity_id=d.id AND c2.action='create' AND c2.actor_id<>d.author)
    AND NOT EXISTS(SELECT 1 FROM platform_admins a WHERE a.user_id=d.author)
    AND NOT EXISTS(SELECT 1 FROM org_memberships pm WHERE pm.org_id='org-platform' AND pm.user_id=d.author)
 )
 OR EXISTS(
   SELECT 1 FROM (
     SELECT 'agent' AS kind,agent_id AS entity_id,id FROM agent_versions
     UNION ALL SELECT 'skill',skill_id,id FROM skill_versions
     UNION ALL SELECT 'skill-contract',skill_id,id FROM skill_contract_versions
   ) v WHERE v.kind=o.kind AND v.entity_id=o.entity_id AND NOT EXISTS(
    SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind=o.kind AND g.entity_id=o.entity_id AND g.org_id=o.org_id AND g.version_id=v.id)
 );
DO $$
DECLARE confirmed bigint; historical bigint;
BEGIN
 SELECT count(*) INTO confirmed FROM catalog_restored;
 SELECT count(DISTINCT (kind,entity_id)) INTO historical FROM ai_catalog_legacy_access WHERE version_id IS NULL;
 RAISE NOTICE 'Catalog ownership reconciliation: confirmed %, preserved without ownership %',confirmed,historical-confirmed;
END $$;
ALTER TABLE ai_catalog_publications FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF (SELECT forced FROM catalog_membership_rls) THEN ALTER TABLE org_memberships FORCE ROW LEVEL SECURITY; END IF;
END $$;
ALTER TABLE ai_catalog_changes FORCE ROW LEVEL SECURITY;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('agent','agents','agent_versions','agent_id'),
    ('skill','skills','skill_versions','skill_id'),('skill-contract','skill_contracts','skill_contract_versions','skill_id'))
    AS kinds(kind,parent,versions,parent_key)
  LOOP
    EXECUTE format('UPDATE %I p SET org_id=o.org_id FROM catalog_restored o WHERE o.kind=$1 AND o.entity_id=p.id',r.parent) USING r.kind;
    EXECUTE format('UPDATE %I v SET org_id=o.org_id FROM catalog_restored o JOIN ai_catalog_legacy_access g USING(kind,entity_id,org_id)
      WHERE o.kind=$1 AND o.entity_id=v.%I AND g.version_id=v.id',r.versions,r.parent_key) USING r.kind;
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS catalog_owned_parent',r.versions);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT catalog_owned_parent FOREIGN KEY (%I,org_id) REFERENCES %I(id,org_id) ON DELETE CASCADE',r.versions,r.parent_key,r.parent);
  END LOOP;
END $$;
ALTER TABLE ai_catalog_enablements FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_managed FORCE ROW LEVEL SECURITY;
UPDATE skill_version_files f SET org_id=v.org_id FROM skill_versions v WHERE f.version_id=v.id AND v.org_id IS NOT NULL;
ALTER TABLE skill_version_files DROP CONSTRAINT IF EXISTS catalog_owned_parent;
ALTER TABLE skill_version_files ADD CONSTRAINT catalog_owned_parent FOREIGN KEY(version_id,org_id) REFERENCES skill_versions(id,org_id) ON DELETE CASCADE;
UPDATE ai_catalog_agent_drafts d SET org_id=o.org_id FROM catalog_restored o
 JOIN ai_catalog_legacy_access g USING(kind,entity_id,org_id)
 WHERE o.kind='agent' AND d.agent_id=o.entity_id AND d.org_id='org-platform' AND g.version_id=d.base_version_id
 AND NOT EXISTS(SELECT 1 FROM ai_catalog_agent_drafts existing WHERE existing.org_id=o.org_id AND existing.agent_id=d.agent_id);
ALTER TABLE ai_catalog_agent_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_legacy_access FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_versions ENABLE TRIGGER agent_versions_immutable_trg;
ALTER TABLE skill_versions ENABLE TRIGGER skill_versions_immutable_trg;
ALTER TABLE skill_version_files ENABLE TRIGGER skill_version_files_immutable_trg;
ALTER TABLE ai_catalog_publications
 ADD COLUMN IF NOT EXISTS publisher_org_id text NOT NULL DEFAULT 'org-platform' REFERENCES organizations(id),
 ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'all' CHECK(audience IN ('all','organizations','internal')),
 ADD COLUMN IF NOT EXISTS target_org_ids text[] NOT NULL DEFAULT '{}',
 DROP CONSTRAINT IF EXISTS catalog_target_scope,
 ADD CONSTRAINT catalog_target_scope CHECK ((audience='organizations')=(cardinality(target_org_ids)>0)),
 DROP CONSTRAINT IF EXISTS catalog_publisher_scope,
 ADD CONSTRAINT catalog_publisher_scope CHECK (publisher_org_id='org-platform' OR audience='internal');
ALTER TABLE ai_catalog_publications DROP CONSTRAINT ai_catalog_publications_pkey,
 ADD PRIMARY KEY(kind,entity_id,version_id,publisher_org_id);
GRANT UPDATE(audience,target_org_ids) ON ai_catalog_publications TO app_rw;
DROP POLICY ai_catalog_public_read ON ai_catalog_publications;
CREATE POLICY ai_catalog_public_read ON ai_catalog_publications FOR SELECT USING (
 publisher_org_id=current_setting('app.current_org',true) OR audience='all'
 OR (audience='organizations' AND current_setting('app.current_org',true)=ANY(target_org_ids))
);
DROP POLICY IF EXISTS catalog_internal_publish ON ai_catalog_publications;
CREATE POLICY catalog_internal_publish ON ai_catalog_publications FOR ALL
 USING(publisher_org_id=current_setting('app.current_org',true) AND audience='internal')
 WITH CHECK(publisher_org_id=current_setting('app.current_org',true) AND audience='internal'
);
-- Check the version in a trigger so publication and definition SELECT policies
-- do not form a recursive rewrite dependency during an upsert.
CREATE OR REPLACE FUNCTION catalog_check_internal_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.publisher_org_id='org-platform' THEN RETURN NEW; END IF;
 IF NOT (CASE NEW.kind
 WHEN 'agent' THEN EXISTS(SELECT 1 FROM agent_versions v WHERE v.id=NEW.version_id AND v.agent_id=NEW.entity_id AND v.org_id=NEW.publisher_org_id)
 WHEN 'skill' THEN EXISTS(SELECT 1 FROM skill_versions v WHERE v.id=NEW.version_id AND v.skill_id=NEW.entity_id AND v.org_id=NEW.publisher_org_id)
 WHEN 'skill-contract' THEN EXISTS(SELECT 1 FROM skill_contract_versions v WHERE v.id=NEW.version_id AND v.skill_id=NEW.entity_id AND v.org_id=NEW.publisher_org_id)
 ELSE false END) THEN RAISE EXCEPTION 'Catalog version outside publishing organization'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS catalog_internal_version ON ai_catalog_publications;
CREATE TRIGGER catalog_internal_version BEFORE INSERT OR UPDATE ON ai_catalog_publications
 FOR EACH ROW EXECUTE FUNCTION catalog_check_internal_version();
CREATE TABLE IF NOT EXISTS ai_catalog_submissions(
 id text PRIMARY KEY, org_id text NOT NULL REFERENCES organizations(id), kind text NOT NULL CHECK(kind IN('agent','skill','skill-contract')),
 entity_id text NOT NULL, version_id text NOT NULL, definition jsonb NOT NULL, submitted_by text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')), reviewed_by text, reviewed_at timestamptz,
 UNIQUE(org_id,kind,entity_id,version_id)
);
ALTER TABLE ai_catalog_submissions ADD COLUMN IF NOT EXISTS rejection_reason text;
ALTER TABLE ai_catalog_submissions DROP CONSTRAINT IF EXISTS catalog_submission_rejection_reason;
ALTER TABLE ai_catalog_submissions ADD CONSTRAINT catalog_submission_rejection_reason CHECK (
 (status='rejected' AND rejection_reason IS NOT NULL AND rejection_reason ~ '[^[:space:]]' AND length(rejection_reason) <= 2000)
 OR (status<>'rejected' AND rejection_reason IS NULL)
) NOT VALID;
ALTER TABLE ai_catalog_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_submissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS submissions_read ON ai_catalog_submissions;
CREATE POLICY submissions_read ON ai_catalog_submissions FOR SELECT USING(current_setting('app.current_org',true)='org-platform' OR (org_id=current_setting('app.current_org',true) AND submitted_by=current_setting('app.current_user_id',true)));
DROP POLICY IF EXISTS submissions_create ON ai_catalog_submissions;
CREATE POLICY submissions_create ON ai_catalog_submissions FOR INSERT WITH CHECK(org_id=current_setting('app.current_org',true)
 AND submitted_by=current_setting('app.current_user_id',true) AND status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL);
DROP POLICY IF EXISTS submissions_review ON ai_catalog_submissions;
CREATE POLICY submissions_review ON ai_catalog_submissions FOR UPDATE USING(current_setting('app.current_org',true)='org-platform' AND status='pending')
 WITH CHECK(current_setting('app.current_org',true)='org-platform' AND status IN('approved','rejected'));
GRANT SELECT,INSERT,UPDATE(status,reviewed_by,reviewed_at,rejection_reason) ON ai_catalog_submissions TO app_rw;
-- A disabled enablement still consumes its original idempotency key.
CREATE TABLE IF NOT EXISTS ai_catalog_enablement_receipts (
 LIKE ai_catalog_enablements INCLUDING DEFAULTS INCLUDING CONSTRAINTS,
 PRIMARY KEY(org_id,idempotency_key), FOREIGN KEY(org_id) REFERENCES organizations(id) ON DELETE CASCADE
);
ALTER TABLE ai_catalog_enablements NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_enablement_receipts NO FORCE ROW LEVEL SECURITY;
INSERT INTO ai_catalog_enablement_receipts SELECT * FROM ai_catalog_enablements ON CONFLICT DO NOTHING;
ALTER TABLE ai_catalog_enablements FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_enablement_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_enablement_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS receipts_read ON ai_catalog_enablement_receipts;
CREATE POLICY receipts_read ON ai_catalog_enablement_receipts FOR SELECT USING(org_id=current_setting('app.current_org',true));
DROP POLICY IF EXISTS receipts_create ON ai_catalog_enablement_receipts;
CREATE POLICY receipts_create ON ai_catalog_enablement_receipts FOR INSERT
 WITH CHECK(org_id=current_setting('app.current_org',true) AND kernel_org_is_writable(org_id));
GRANT SELECT,INSERT ON ai_catalog_enablement_receipts TO app_rw;
GRANT DELETE ON ai_catalog_enablements TO app_rw;
SELECT kernel_apply_org_freeze_policies();
DO $$
DECLARE r record; tenant text; author text;
BEGIN
 FOR r IN SELECT * FROM (VALUES ('agents','creator_id'),('agent_versions','creator_id'),('skills','creator_id'),
 ('skill_versions','creator_id'),('skill_contracts','created_by'),('skill_contract_versions','created_by'),('skill_version_files',NULL))
 AS tables(t,creator) LOOP
   tenant := 'coalesce(org_id,''org-platform'')=current_setting(''app.current_org'',true)';
   author := CASE WHEN r.creator IS NULL THEN 'EXISTS(SELECT 1 FROM skill_versions v WHERE v.id=version_id AND v.creator_id=current_setting(''app.current_user_id'',true))'
     ELSE format('%I=current_setting(''app.current_user_id'',true)',r.creator) END;
   EXECUTE format('DROP POLICY %I ON %I',r.t||'_tenant',r.t);
   EXECUTE format('CREATE POLICY %I ON %I USING (%s AND (org_id IS NULL OR %s)) WITH CHECK (%s AND (org_id IS NULL OR %s))',
    r.t||'_tenant',r.t,tenant,author,tenant,author);
   EXECUTE format('ALTER POLICY %I ON %I WITH CHECK(kernel_org_is_writable(coalesce(org_id,''org-platform'')))',r.t||'_org_frozen_ins',r.t);
   EXECUTE format('ALTER POLICY %I ON %I WITH CHECK(kernel_org_is_writable(coalesce(org_id,''org-platform'')))',r.t||'_org_frozen_upd',r.t);
   EXECUTE format('ALTER POLICY %I ON %I USING(kernel_org_is_writable(coalesce(org_id,''org-platform'')))',r.t||'_org_frozen_del',r.t);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',r.t);
 END LOOP;
END $$;

ALTER POLICY skill_contracts_legacy_read ON skill_contracts USING (org_id IS NULL AND EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill-contract' AND g.entity_id=skill_contracts.id AND g.version_id IS NULL
));

ALTER POLICY skill_contract_versions_legacy_read ON skill_contract_versions USING (org_id IS NULL AND EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill-contract' AND g.entity_id=skill_contract_versions.skill_id AND g.version_id=skill_contract_versions.id
));

ALTER POLICY agents_legacy_read ON agents USING (org_id IS NULL AND EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='agent' AND g.entity_id=agents.id AND g.version_id IS NULL
));

ALTER POLICY agent_versions_legacy_read ON agent_versions USING (org_id IS NULL AND EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='agent' AND g.entity_id=agent_versions.agent_id AND g.version_id=agent_versions.id
));

ALTER POLICY skills_legacy_read ON skills USING (org_id IS NULL AND EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill' AND g.entity_id=skills.id AND g.version_id IS NULL
));

ALTER POLICY skill_versions_legacy_read ON skill_versions USING (org_id IS NULL AND EXISTS (
  SELECT 1 FROM ai_catalog_legacy_access g WHERE g.kind='skill' AND g.entity_id=skill_versions.skill_id AND g.version_id=skill_versions.id
));

CREATE OR REPLACE FUNCTION wave2_skill_file_insert_before_publish() RETURNS trigger AS $$
DECLARE parent_published boolean;
BEGIN
  IF current_setting('app.current_org', true) IS DISTINCT FROM coalesce(NEW.org_id,'org-platform') THEN
    RAISE EXCEPTION 'Skill file tenant does not match current tenant';
  END IF;
  SELECT published INTO parent_published FROM skill_versions WHERE id = NEW.version_id AND org_id IS NOT DISTINCT FROM NEW.org_id FOR UPDATE;
  IF parent_published IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'published Skill versions and files are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION wave2_publish_skill_version(p_org text, p_version text) RETURNS void AS $$
DECLARE current_published boolean;
BEGIN
  IF p_org IS NULL OR current_setting('app.current_org', true) IS DISTINCT FROM p_org
     OR NOT kernel_org_is_writable(p_org) THEN
    RAISE EXCEPTION 'Skill version publish is outside the writable tenant';
  END IF;
  SELECT published INTO current_published FROM skill_versions WHERE id = p_version AND coalesce(org_id,'org-platform')=p_org FOR UPDATE;
  IF current_published IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Skill version is not a publishable draft';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM skill_version_files WHERE version_id = p_version AND path = 'SKILL.md') THEN
    RAISE EXCEPTION 'Skill version requires exactly one root SKILL.md before publish';
  END IF;
  UPDATE skill_versions SET published = true WHERE id = p_version;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

ALTER POLICY ai_catalog_agent_drafts_tenant ON ai_catalog_agent_drafts
 USING(org_id=current_setting('app.current_org',true) AND (org_id='org-platform' OR EXISTS(
 SELECT 1 FROM agents a WHERE a.id=agent_id AND a.org_id=ai_catalog_agent_drafts.org_id AND a.creator_id=current_setting('app.current_user_id',true))))
 WITH CHECK(org_id=current_setting('app.current_org',true) AND (org_id='org-platform' OR EXISTS(
 SELECT 1 FROM agents a WHERE a.id=agent_id AND a.org_id=ai_catalog_agent_drafts.org_id AND a.creator_id=current_setting('app.current_user_id',true))));
DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('agents','agent','entity_id'),('agent_versions','agent','version_id'),
 ('skills','skill','entity_id'),('skill_versions','skill','version_id'),
 ('skill_contracts','skill-contract','entity_id'),('skill_contract_versions','skill-contract','version_id'))
 AS rows(t,kind,ref) LOOP
   EXECUTE format('DROP POLICY IF EXISTS catalog_submission_review ON %I',r.t);
   EXECUTE format('CREATE POLICY catalog_submission_review ON %I FOR SELECT USING(current_setting(''app.current_org'',true)=''org-platform''
     AND EXISTS(SELECT 1 FROM ai_catalog_submissions s WHERE s.org_id=%I.org_id AND s.kind=%L AND s.%I=%I.id))',r.t,r.t,r.kind,r.ref,r.t);
 END LOOP;
END $$;
-- FKs now point to global IDs. A tenant-owned child still needs an entitlement
-- to its parent when it creates or changes that link. Leave historical links
-- readable and unrelated updates possible after a public release is withdrawn.
CREATE OR REPLACE FUNCTION catalog_authorize_tenant_reference() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE
  target_kind text := TG_ARGV[0];
  is_version boolean := TG_ARGV[1]::boolean;
  target_id text := to_jsonb(NEW)->>TG_ARGV[2];
  allowed boolean;
BEGIN
  IF target_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.org_id IS NOT DISTINCT FROM NEW.org_id
    AND (to_jsonb(OLD)->>TG_ARGV[2]) IS NOT DISTINCT FROM target_id THEN RETURN NEW; END IF;

  -- Child-table RLS also enforces this on application writes. Check it here
  -- because cooperating tenant-scoped SECURITY DEFINER writers can own tables.
  IF NEW.org_id IS DISTINCT FROM current_setting('app.current_org',true) THEN
    RAISE EXCEPTION 'catalog reference is outside the active organization' USING ERRCODE='42501';
  END IF;
  IF NEW.org_id='org-platform' THEN RETURN NEW; END IF;

  -- RLS exposes tenant rows to their creator or through a release. Same-org
  -- administration also needs references before a draft has a publication.
  SELECT CASE target_kind
    WHEN 'agent' THEN CASE WHEN is_version THEN EXISTS(SELECT 1 FROM agent_versions WHERE id=target_id AND org_id=NEW.org_id)
      ELSE EXISTS(SELECT 1 FROM agents WHERE id=target_id AND org_id=NEW.org_id) END
    WHEN 'skill' THEN CASE WHEN is_version THEN EXISTS(SELECT 1 FROM skill_versions WHERE id=target_id AND org_id=NEW.org_id)
      ELSE EXISTS(SELECT 1 FROM skills WHERE id=target_id AND org_id=NEW.org_id) END
    WHEN 'skill-contract' THEN CASE WHEN is_version THEN EXISTS(SELECT 1 FROM skill_contract_versions WHERE id=target_id AND org_id=NEW.org_id)
      ELSE EXISTS(SELECT 1 FROM skill_contracts WHERE id=target_id AND org_id=NEW.org_id) END
    ELSE false END INTO allowed;
  IF allowed THEN RETURN NEW; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.ai_catalog_legacy_access g
    WHERE g.org_id=NEW.org_id AND g.kind=target_kind
      AND CASE target_kind
        WHEN 'agent' THEN EXISTS(SELECT 1 FROM agents a WHERE a.id=g.entity_id AND a.org_id IS NULL)
        WHEN 'skill' THEN EXISTS(SELECT 1 FROM skills s WHERE s.id=g.entity_id AND s.org_id IS NULL)
        WHEN 'skill-contract' THEN EXISTS(SELECT 1 FROM skill_contracts c WHERE c.id=g.entity_id AND c.org_id IS NULL)
        ELSE false END
      AND ((NOT is_version AND g.entity_id=target_id AND g.version_id IS NULL)
        OR (is_version AND g.version_id=target_id AND
            public.ai_catalog_legacy_version_runnable(g.kind,g.entity_id,g.version_id)))
  ) INTO allowed;
  IF allowed THEN RETURN NEW; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.ai_catalog_publications p
    WHERE p.kind=target_kind AND ((is_version AND p.version_id=target_id) OR (NOT is_version AND p.entity_id=target_id))
      AND (p.publisher_org_id=NEW.org_id OR EXISTS (
        SELECT 1 FROM public.ai_catalog_enablements e WHERE e.org_id=NEW.org_id AND e.kind=p.kind
          AND e.origin_id=p.entity_id AND e.origin_version_id=p.version_id))
      AND CASE p.kind
        WHEN 'agent' THEN EXISTS (
          SELECT 1 FROM public.agents a JOIN public.agent_versions v ON v.id=p.version_id AND v.agent_id=a.id
          WHERE a.id=p.entity_id AND v.id=p.version_id AND v.published_at IS NOT NULL
            AND a.status='enabled' AND a.publish_state='运行中' AND a.visibility='全组织可用'
        )
        WHEN 'skill' THEN EXISTS (
          SELECT 1 FROM public.skills s JOIN public.skill_versions v ON v.skill_id=s.id
          WHERE s.id=p.entity_id AND v.id=p.version_id AND s.status='enabled' AND v.published
            AND ((v.manifest->'work') IS NULL OR public.ai_catalog_work_skill_is_verified(s.id,v.id,v.content_digest))
        )
        WHEN 'skill-contract' THEN EXISTS (
          SELECT 1 FROM public.skill_contracts c JOIN public.skill_contract_versions v ON v.skill_id=c.id
          WHERE c.id=p.entity_id AND c.current_version_id=p.version_id AND v.id=p.version_id AND v.state='已生效'
            AND c.status='已启用' AND c.visibility='org-wide' AND NOT c.archived
        )
        ELSE false END
  ) INTO allowed;
  IF NOT allowed THEN
    RAISE EXCEPTION 'catalog reference is outside the active organization' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$$;


GRANT SELECT(publisher_org_id,audience,target_org_ids) ON ai_catalog_publications TO app_rw;
-- Limit the metadata projection to published, exact version coordinates.
CREATE OR REPLACE FUNCTION ai_catalog_offers(request_kind text)
RETURNS TABLE(entity_id text,version_id text,name text,description text,work_skill_id text,published_at timestamptz,available boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE consumer text:=current_setting('app.current_org',true);
BEGIN
 IF coalesce(consumer,'')='' THEN RETURN; END IF;
 PERFORM set_config('app.current_org','org-platform',true);
 RETURN QUERY
 SELECT p.entity_id,p.version_id,coalesce(review.definition#>>'{input,name}',a.name),coalesce(review.definition#>>'{input,description}',a.role,''),NULL::text,p.published_at,true
 FROM public.ai_catalog_publications p JOIN public.agents a ON a.id=p.entity_id
 JOIN public.agent_versions v ON v.id=p.version_id AND v.agent_id=a.id
 LEFT JOIN public.ai_catalog_submissions review ON review.kind='agent' AND review.entity_id=p.entity_id
   AND review.version_id=p.version_id AND review.status='approved' AND review.org_id=a.org_id
 WHERE request_kind='agent' AND p.kind=request_kind AND p.publisher_org_id='org-platform'
 AND (p.audience='all' OR (p.audience='organizations' AND consumer=ANY(p.target_org_ids)))
 AND v.published_at IS NOT NULL AND a.status='enabled' AND a.visibility='全组织可用'
 AND a.publish_state='运行中' AND (a.published_version_id=v.id OR review.id IS NOT NULL)
 UNION ALL
 SELECT p.entity_id,p.version_id,coalesce(v.manifest->>'catalogName',s.name),coalesce(v.manifest->>'description',''),v.manifest#>>'{work,stableId}',p.published_at,true
 FROM public.ai_catalog_publications p JOIN public.skills s ON s.id=p.entity_id
 JOIN public.skill_versions v ON v.id=p.version_id AND v.skill_id=s.id
 WHERE request_kind='skill' AND p.kind=request_kind AND p.publisher_org_id='org-platform'
 AND (p.audience='all' OR (p.audience='organizations' AND consumer=ANY(p.target_org_ids)))
 AND s.status='enabled' AND v.published AND ((v.manifest->'work') IS NULL OR public.ai_catalog_work_skill_is_verified(s.id,v.id,v.content_digest));
 PERFORM set_config('app.current_org',consumer,true);
END $$;
REVOKE ALL ON FUNCTION ai_catalog_offers(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_catalog_offers(text) TO app_rw;
CREATE OR REPLACE FUNCTION catalog_release_enabled(k text,entity text,version text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(
  SELECT 1 FROM public.ai_catalog_publications p WHERE p.kind=k AND p.entity_id=entity AND p.version_id=version
    AND (p.publisher_org_id=current_setting('app.current_org',true)
      OR EXISTS(SELECT 1 FROM public.ai_catalog_enablements e WHERE e.org_id=current_setting('app.current_org',true)
          AND e.kind=k AND e.origin_id=entity AND e.origin_version_id=version)))
$$;
ALTER POLICY agents_catalog_release_read ON agents USING(status='enabled' AND publish_state='运行中' AND visibility='全组织可用'
 AND EXISTS(SELECT 1 FROM ai_catalog_publications p WHERE p.kind='agent' AND p.entity_id=agents.id
 AND catalog_release_enabled(p.kind,p.entity_id,p.version_id)));
ALTER POLICY agent_versions_catalog_release_read ON agent_versions USING(published_at IS NOT NULL
 AND catalog_release_enabled('agent',agent_id,id) AND EXISTS(SELECT 1 FROM agents a
 WHERE a.id=agent_versions.agent_id AND a.status='enabled' AND a.publish_state='运行中' AND a.visibility='全组织可用'));
ALTER POLICY skills_platform_read ON skills USING(status='enabled' AND EXISTS(SELECT 1 FROM ai_catalog_publications p
 WHERE p.kind='skill' AND p.entity_id=skills.id AND catalog_release_enabled(p.kind,p.entity_id,p.version_id)));
ALTER POLICY skill_versions_platform_read ON skill_versions USING(published
 AND ((manifest->'work') IS NULL OR ai_catalog_work_skill_is_verified(skill_id,id,content_digest))
 AND catalog_release_enabled('skill',skill_id,id) AND EXISTS(SELECT 1 FROM skills s WHERE s.id=skill_versions.skill_id AND s.status='enabled'));
ALTER POLICY skill_contracts_release_read ON skill_contracts USING(status='已启用' AND visibility='org-wide' AND NOT archived
 AND catalog_release_enabled('skill-contract',id,current_version_id));
ALTER POLICY skill_contract_versions_release_read ON skill_contract_versions USING(state='已生效'
 AND catalog_release_enabled('skill-contract',skill_id,id) AND EXISTS(SELECT 1 FROM skill_contracts s
 WHERE s.id=skill_contract_versions.skill_id AND s.status='已启用' AND s.visibility='org-wide' AND NOT s.archived));
DROP POLICY IF EXISTS catalog_internal_writable ON ai_catalog_publications;
CREATE POLICY catalog_internal_writable ON ai_catalog_publications AS RESTRICTIVE FOR INSERT
 WITH CHECK(kernel_org_is_writable(publisher_org_id));
DROP POLICY IF EXISTS catalog_internal_update_writable ON ai_catalog_publications;
CREATE POLICY catalog_internal_update_writable ON ai_catalog_publications AS RESTRICTIVE FOR UPDATE
 WITH CHECK(kernel_org_is_writable(publisher_org_id));
DROP POLICY IF EXISTS submissions_writable ON ai_catalog_submissions;
CREATE POLICY submissions_writable ON ai_catalog_submissions AS RESTRICTIVE FOR INSERT WITH CHECK(kernel_org_is_writable(org_id));
DROP POLICY IF EXISTS submissions_review_writable ON ai_catalog_submissions;
CREATE POLICY submissions_review_writable ON ai_catalog_submissions AS RESTRICTIVE FOR UPDATE WITH CHECK(kernel_org_is_writable(org_id));
-- A submission can only pin an existing version its author can read.
CREATE OR REPLACE FUNCTION catalog_check_submission_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT (CASE NEW.kind
 WHEN 'agent' THEN EXISTS(SELECT 1 FROM agent_versions v WHERE v.id=NEW.version_id AND v.agent_id=NEW.entity_id AND v.org_id=NEW.org_id AND v.creator_id=NEW.submitted_by)
 WHEN 'skill' THEN EXISTS(SELECT 1 FROM skill_versions v WHERE v.id=NEW.version_id AND v.skill_id=NEW.entity_id AND v.org_id=NEW.org_id AND v.creator_id=NEW.submitted_by)
 WHEN 'skill-contract' THEN EXISTS(SELECT 1 FROM skill_contract_versions v WHERE v.id=NEW.version_id AND v.skill_id=NEW.entity_id AND v.org_id=NEW.org_id AND v.created_by=NEW.submitted_by)
 ELSE false END) THEN RAISE EXCEPTION 'Submission version does not belong to creator'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS catalog_submission_version ON ai_catalog_submissions;
CREATE TRIGGER catalog_submission_version BEFORE INSERT ON ai_catalog_submissions
 FOR EACH ROW EXECUTE FUNCTION catalog_check_submission_version();
-- Authoring a version also requires ownership of the parent definition.
DROP POLICY IF EXISTS tenant_agent_version_author ON agent_versions;
CREATE POLICY tenant_agent_version_author ON agent_versions AS RESTRICTIVE FOR INSERT
 WITH CHECK(org_id IS NULL OR EXISTS(SELECT 1 FROM agents a WHERE a.id=agent_versions.agent_id
 AND a.org_id=agent_versions.org_id AND a.creator_id=current_setting('app.current_user_id',true)));
DROP POLICY IF EXISTS tenant_skill_version_author ON skill_versions;
CREATE POLICY tenant_skill_version_author ON skill_versions AS RESTRICTIVE FOR INSERT
 WITH CHECK(org_id IS NULL OR EXISTS(SELECT 1 FROM skills s WHERE s.id=skill_versions.skill_id
 AND s.org_id=skill_versions.org_id AND s.creator_id=current_setting('app.current_user_id',true)));
DROP POLICY IF EXISTS tenant_contract_version_author ON skill_contract_versions;
CREATE POLICY tenant_contract_version_author ON skill_contract_versions AS RESTRICTIVE FOR INSERT
 WITH CHECK(org_id IS NULL OR EXISTS(SELECT 1 FROM skill_contracts c WHERE c.id=skill_contract_versions.skill_id
 AND c.org_id=skill_contract_versions.org_id AND c.created_by=current_setting('app.current_user_id',true)));

-- Restored definitions use ordinary creator and publication policies. A historical
-- audience must never make a restored draft runnable.
CREATE OR REPLACE FUNCTION ai_catalog_legacy_version_runnable(release_kind text, local_entity text, local_version text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ai_catalog_legacy_access g
    WHERE g.org_id=current_setting('app.current_org',true) AND g.kind=release_kind
      AND g.entity_id=local_entity AND g.version_id=local_version
      AND CASE g.kind
        WHEN 'agent' THEN EXISTS(SELECT 1 FROM public.agents a WHERE a.id=g.entity_id AND a.org_id IS NULL)
        WHEN 'skill' THEN EXISTS(SELECT 1 FROM public.skills s WHERE s.id=g.entity_id AND s.org_id IS NULL)
        WHEN 'skill-contract' THEN EXISTS(SELECT 1 FROM public.skill_contracts c WHERE c.id=g.entity_id AND c.org_id IS NULL)
        ELSE false END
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

CREATE OR REPLACE FUNCTION whiteboard_lock_ai_runtime(p_org text,p_actor text,p_delegator text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE published jsonb; registered jsonb; pin text; definition_org text; author text;
 previous_actor text:=current_setting('app.current_user_id',true);
BEGIN
 IF p_org IS NULL OR p_org IS DISTINCT FROM current_setting('app.current_org',true) THEN RETURN NULL; END IF;
 -- Resolve eligibility in the consumer's RLS scope before temporarily taking
 -- definition-owner locks. A later release does not advance an enabled pin.
 SELECT v.id,coalesce(a.org_id,'org-platform'),a.creator_id INTO pin,definition_org,author
 FROM public.agents a JOIN public.agent_versions v ON v.agent_id=a.id
 WHERE a.id=p_actor AND a.status='enabled' AND v.published_at IS NOT NULL AND (
   (a.org_id IS NULL AND v.id=a.published_version_id AND public.ai_catalog_legacy_version_runnable('agent',a.id,v.id))
   OR (a.publish_state='运行中' AND a.visibility='全组织可用' AND public.catalog_release_enabled('agent',a.id,v.id)))
 ORDER BY v.created_at DESC,v.id DESC LIMIT 1;
 IF pin IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('app.current_org',definition_org,true);
 PERFORM set_config('app.current_user_id',author,true);
 SELECT jsonb_build_object('agentVersionId',v.id,'model',v.model_provider||'/'||v.model_id,'skillVersionIds',v.skill_version_ids)
 INTO published FROM public.agents a JOIN public.agent_versions v ON v.agent_id=a.id
 WHERE a.id=p_actor AND v.id=pin AND a.status='enabled' AND v.published_at IS NOT NULL FOR SHARE OF a,v;
 PERFORM set_config('app.current_org',p_org,true);
 PERFORM set_config('app.current_user_id',coalesce(previous_actor,''),true);
  IF published IS NULL THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('actorId',i.actor_id,'kind',i.kind,'delegatedBy',i.delegated_by,
    'scopes',i.scopes,'model',i.model_snapshot,'skill',i.skill_snapshot)
    INTO registered FROM public.whiteboard_actor_identities i
    WHERE i.org_id=p_org AND i.actor_id=p_actor AND i.delegated_by=p_delegator AND i.enabled=true AND i.kind='ai'
    FOR SHARE OF i;
  IF registered IS NULL THEN RETURN NULL; END IF;
  RETURN published||jsonb_build_object('actor',registered);
END;
$$;

CREATE OR REPLACE VIEW entity_localization_sources WITH (security_invoker = true) AS
SELECT s.*, encode(sha256(convert_to(jsonb_build_array(
  'entity-display-v1',org_id,kind,id,
  to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  version_id,source_locale,name,summary,duty,role_label,avatar_alt
)::text,'UTF8')),'hex') AS source_revision
FROM (
  SELECT 'skill'::text AS kind,sk.id,COALESCE(sk.org_id,cl.org_id,g.org_id,'org-platform') AS org_id,sk.name,sk.source_locale,sk.updated_at,
         v.id AS version_id,
         CASE WHEN jsonb_typeof(v.manifest->'description')='string' THEN v.manifest->>'description' ELSE NULL END AS summary,
         cl.duty,NULL::text AS role_label,NULL::text AS avatar_alt,COALESCE(cl.scope,'org-wide') AS visibility_scope,cl.owner_team_id
    FROM skills sk
    LEFT JOIN LATERAL (SELECT id,manifest FROM skill_versions WHERE skill_id=sk.id AND published ORDER BY created_at DESC,id DESC LIMIT 1) v ON true
    LEFT JOIN capability_listings cl ON cl.id=sk.id AND cl.kind='skill'
    LEFT JOIN ai_catalog_legacy_access g ON g.kind='skill' AND g.entity_id=sk.id AND g.version_id IS NULL AND g.org_id=current_setting('app.current_org',true)
  UNION ALL
  SELECT 'agent'::text,a.id,COALESCE(a.org_id,cl.org_id,g.org_id,'org-platform'),a.name,a.source_locale,a.updated_at,v.id,
         NULL::text,cl.duty,a.role_label,
         CASE WHEN jsonb_typeof(visible_avatar.value->'alt')='string' THEN visible_avatar.value->>'alt' ELSE NULL END,
         COALESCE(cl.scope,CASE WHEN a.visibility='仅某组' THEN 'team-only' ELSE 'org-wide' END),cl.owner_team_id
    FROM agents a
    LEFT JOIN agent_versions v ON v.id=a.published_version_id AND v.agent_id=a.id
    -- A published NULL avatar is intentional; never disclose a newer draft fallback.
    LEFT JOIN LATERAL (SELECT CASE WHEN a.published_version_id IS NULL THEN a.avatar ELSE v.avatar END AS value) visible_avatar ON true
    LEFT JOIN capability_listings cl ON cl.id=a.id AND cl.kind='agent'
    LEFT JOIN ai_catalog_legacy_access g ON g.kind='agent' AND g.entity_id=a.id AND g.version_id IS NULL AND g.org_id=current_setting('app.current_org',true)
) s;
