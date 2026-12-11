CREATE OR REPLACE FUNCTION ensure_digital_expert_profile()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind='agent' AND NEW.org_id=current_setting('app.current_org',true)
    AND EXISTS (SELECT 1 FROM agents a WHERE a.id=NEW.id) THEN
    INSERT INTO digital_expert_profiles(org_id,agent_id,domains)
    VALUES(NEW.org_id,NEW.id,ARRAY['未分类']::text[]) ON CONFLICT(org_id,agent_id) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

-- Consumers cannot take a shared row lock on platform definitions directly.
-- Resolve the immutable legacy audience under its own RLS, then take the
-- original row locks using platform context. Restore tenant context before
-- checking the tenant's delegated whiteboard identity.
CREATE OR REPLACE FUNCTION whiteboard_lock_ai_runtime(p_org text,p_actor text,p_delegator text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE published jsonb; registered jsonb; legacy_version text;
BEGIN
  IF p_org IS NULL OR p_org IS DISTINCT FROM current_setting('app.current_org',true) THEN RETURN NULL; END IF;
  SELECT a.published_version_id INTO legacy_version FROM public.agents a
  WHERE a.id=p_actor AND public.ai_catalog_legacy_version_runnable('agent',a.id,a.published_version_id);
  PERFORM set_config('app.current_org','org-platform',true);
  SELECT jsonb_build_object('agentVersionId',v.id,'model',v.model_provider||'/'||v.model_id,'skillVersionIds',v.skill_version_ids)
    INTO published FROM public.agents a JOIN public.agent_versions v
      ON v.id=a.published_version_id AND v.agent_id=a.id AND v.published_at IS NOT NULL
    WHERE a.id=p_actor AND a.status='enabled'
      AND (v.id=legacy_version OR (a.publish_state='运行中' AND a.visibility='全组织可用'
        AND EXISTS (SELECT 1 FROM public.ai_catalog_publications p WHERE p.kind='agent' AND p.entity_id=a.id AND p.version_id=v.id)))
    FOR SHARE OF a,v;
  PERFORM set_config('app.current_org',p_org,true);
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

-- Display-source revisions include the translation scope. Keep existing
-- translation coordinates and hashes even though definitions have no owner.
CREATE OR REPLACE VIEW entity_localization_sources WITH (security_invoker = true) AS
SELECT s.*, encode(sha256(convert_to(jsonb_build_array(
  'entity-display-v1',org_id,kind,id,
  to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  version_id,source_locale,name,summary,duty,role_label,avatar_alt
)::text,'UTF8')),'hex') AS source_revision
FROM (
  SELECT 'skill'::text AS kind,sk.id,COALESCE(cl.org_id,g.org_id,'org-platform') AS org_id,sk.name,sk.source_locale,sk.updated_at,
         v.id AS version_id,
         CASE WHEN jsonb_typeof(v.manifest->'description')='string' THEN v.manifest->>'description' ELSE NULL END AS summary,
         cl.duty,NULL::text AS role_label,NULL::text AS avatar_alt,COALESCE(cl.scope,'org-wide') AS visibility_scope,cl.owner_team_id
    FROM skills sk
    LEFT JOIN LATERAL (SELECT id,manifest FROM skill_versions WHERE skill_id=sk.id AND published ORDER BY created_at DESC,id DESC LIMIT 1) v ON true
    LEFT JOIN capability_listings cl ON cl.id=sk.id AND cl.kind='skill'
    LEFT JOIN ai_catalog_legacy_access g ON g.kind='skill' AND g.entity_id=sk.id AND g.version_id IS NULL AND g.org_id=current_setting('app.current_org',true)
  UNION ALL
  SELECT 'agent'::text,a.id,COALESCE(cl.org_id,g.org_id,'org-platform'),a.name,a.source_locale,a.updated_at,v.id,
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
