-- Upgrade databases that installed the original eligibility function.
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

-- Both historical variants differ only in the function replaced above.
-- Reconcile the known original digest within the same migration transaction.
UPDATE public._kernel_migrations
SET checksum = '6963ac976dea8d0728bcafe82fd2a97c970c75d318339a91be6a9518a86f9a0f'
WHERE name = '20261202010000_shared_ai_catalog_runtime.sql'
  AND checksum = '3455666837ef5c5301330b95ce6a950027bcec0235ca197c544e6311f7cdbbd3';
