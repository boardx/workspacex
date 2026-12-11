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

  SELECT EXISTS (
    SELECT 1 FROM public.ai_catalog_legacy_access g
    WHERE g.org_id=NEW.org_id AND g.kind=target_kind
      AND ((NOT is_version AND g.entity_id=target_id AND g.version_id IS NULL)
        OR (is_version AND g.version_id=target_id AND
            public.ai_catalog_legacy_version_runnable(g.kind,g.entity_id,g.version_id)))
  ) INTO allowed;
  IF allowed THEN RETURN NEW; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.ai_catalog_publications p
    WHERE p.kind=target_kind AND ((is_version AND p.version_id=target_id) OR (NOT is_version AND p.entity_id=target_id))
      AND CASE p.kind
        WHEN 'agent' THEN EXISTS (
          SELECT 1 FROM public.agents a JOIN public.agent_versions v ON v.id=a.published_version_id AND v.agent_id=a.id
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

-- Pair the child's reference column with the parent's ID via the actual FK.
-- Apply once per FK, including tables with multiple catalog references; omit
-- the unowned definition/version/file tables themselves.
DO $$
DECLARE fk record; guard_name text;
BEGIN
  FOR fk IN
    SELECT c.conrelid::regclass AS child,c.conname,src.attname AS ref_column,
      parent.kind,parent.is_version
    FROM pg_constraint c
    JOIN (VALUES ('agents'::regclass,'agent',false),('agent_versions'::regclass,'agent',true),
                 ('skills'::regclass,'skill',false),('skill_versions'::regclass,'skill',true),
                 ('skill_contracts'::regclass,'skill-contract',false),('skill_contract_versions'::regclass,'skill-contract',true))
      AS parent(relation,kind,is_version) ON parent.relation=c.confrelid
    CROSS JOIN LATERAL unnest(c.conkey,c.confkey) AS cols(child_attr,parent_attr)
    JOIN pg_attribute dst ON dst.attrelid=c.confrelid AND dst.attnum=cols.parent_attr AND dst.attname='id'
    JOIN pg_attribute src ON src.attrelid=c.conrelid AND src.attnum=cols.child_attr
    JOIN pg_attribute scope ON scope.attrelid=c.conrelid AND scope.attname='org_id' AND scope.attnotnull
    WHERE c.contype='f'
  LOOP
    guard_name := 'catalog_ref_' || md5(fk.conname);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %s',guard_name,fk.child);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF org_id,%I ON %s FOR EACH ROW EXECUTE FUNCTION public.catalog_authorize_tenant_reference(%L,%L,%L)',
      guard_name,fk.ref_column,fk.child,fk.kind,fk.is_version,fk.ref_column);
  END LOOP;
END $$;
