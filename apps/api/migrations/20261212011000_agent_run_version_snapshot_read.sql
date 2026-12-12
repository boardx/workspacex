-- A grant belongs to an accepted run and cannot be transferred to another pin.
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS catalog_snapshot_readable boolean;
ALTER TABLE agent_runs NO FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_versions NO FORCE ROW LEVEL SECURITY;
-- NULL distinguishes runs accepted before this migration from later runs
-- which never had an entitlement. Replay cannot upgrade an unentitled run.
UPDATE agent_runs r SET catalog_snapshot_readable=EXISTS(
  SELECT 1 FROM agent_versions v WHERE v.id=r.agent_version_id
    AND v.agent_id=r.agent_id AND v.published_at IS NOT NULL
) WHERE r.catalog_snapshot_readable IS NULL;
ALTER TABLE agent_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_runs ALTER COLUMN catalog_snapshot_readable SET NOT NULL;
ALTER TABLE agent_runs ALTER COLUMN catalog_snapshot_readable SET DEFAULT false;

CREATE INDEX IF NOT EXISTS agent_runs_catalog_snapshot_idx ON agent_runs(org_id,agent_id,agent_version_id)
 WHERE catalog_snapshot_readable;

CREATE OR REPLACE FUNCTION catalog_record_agent_run_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF (NEW.org_id,NEW.agent_id,NEW.agent_version_id) IS DISTINCT FROM (OLD.org_id,OLD.agent_id,OLD.agent_version_id) THEN
     RAISE EXCEPTION 'An accepted Agent run cannot change its version pin' USING ERRCODE='23514';
   END IF;
   NEW.catalog_snapshot_readable:=OLD.catalog_snapshot_readable;
   RETURN NEW;
 END IF;
 NEW.catalog_snapshot_readable:=NEW.org_id=current_setting('app.current_org',true)
   AND EXISTS(SELECT 1 FROM public.agent_versions v
     WHERE v.id=NEW.agent_version_id AND v.agent_id=NEW.agent_id AND v.published_at IS NOT NULL
     AND ((public.catalog_release_enabled('agent',v.agent_id,v.id) AND EXISTS(
         SELECT 1 FROM public.agents a WHERE a.id=v.agent_id AND a.status='enabled'
           AND a.publish_state='运行中' AND a.visibility='全组织可用'))
       OR (v.org_id IS NULL AND public.ai_catalog_legacy_version_runnable('agent',v.agent_id,v.id))
       OR (v.org_id=NEW.org_id AND EXISTS(SELECT 1 FROM public.agents a
         WHERE a.id=v.agent_id AND a.org_id=NEW.org_id AND a.published_version_id=v.id AND a.status='enabled'))));
 IF NOT NEW.catalog_snapshot_readable AND (
   EXISTS(SELECT 1 FROM public.agent_runs r WHERE r.org_id=NEW.org_id AND r.agent_id=NEW.agent_id
     AND r.agent_version_id=NEW.agent_version_id AND r.catalog_snapshot_readable)
   OR EXISTS(SELECT 1 FROM public.ai_catalog_enablement_receipts e WHERE e.org_id=NEW.org_id AND e.kind='agent'
     AND e.origin_id=NEW.agent_id AND e.origin_version_id=NEW.agent_version_id)
 ) THEN
   RAISE EXCEPTION 'Agent version is no longer enabled for new runs' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS agent_run_catalog_snapshot ON agent_runs;
CREATE TRIGGER agent_run_catalog_snapshot BEFORE INSERT OR UPDATE OF org_id,agent_id,agent_version_id,catalog_snapshot_readable ON agent_runs
 FOR EACH ROW EXECUTE FUNCTION catalog_record_agent_run_snapshot();

DROP POLICY IF EXISTS agent_versions_accepted_run_read ON agent_versions;
CREATE POLICY agent_versions_accepted_run_read ON agent_versions FOR SELECT USING(
 published_at IS NOT NULL AND EXISTS(SELECT 1 FROM agent_runs r
   WHERE r.org_id=current_setting('app.current_org',true) AND r.agent_id=agent_versions.agent_id
     AND r.agent_version_id=agent_versions.id AND r.catalog_snapshot_readable)
);
