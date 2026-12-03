-- #7304: container recency, not the activity of child resources. Keep the I-P33
-- projects column set unchanged. No side row means no trustworthy legacy timestamp.
CREATE TABLE IF NOT EXISTS project_list_recency (
  project_id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL,
  FOREIGN KEY (project_id, org_id) REFERENCES projects (id, org_id) ON DELETE CASCADE
);

ALTER TABLE project_list_recency ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_list_recency FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_list_recency_tenant ON project_list_recency;
CREATE POLICY project_list_recency_tenant ON project_list_recency
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
GRANT SELECT, INSERT, UPDATE ON project_list_recency TO app_rw;
SELECT kernel_apply_org_freeze_policies();

-- The migration owner may be subject to FORCE RLS. Backfill inside each tenant
-- context. Enabled organizations only: disabled ones are write-frozen (0014).
DO $$
DECLARE
  tenant_id text;
  previous_tenant text := current_setting('app.current_org', true);
BEGIN
  FOR tenant_id IN SELECT id FROM organizations WHERE status = 'active' LOOP
    PERFORM set_config('app.current_org', tenant_id, true);
    INSERT INTO project_list_recency (project_id, org_id, updated_at)
    SELECT project_id, org_id, min(created_at)
      FROM project_creation_requests
     WHERE org_id = tenant_id
     GROUP BY project_id, org_id
    ON CONFLICT (project_id) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.current_org', coalesce(previous_tenant, ''), true);
END $$;

CREATE OR REPLACE FUNCTION project_touch_container_recency() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD.name, OLD.status, OLD.kind) IS NOT DISTINCT FROM (NEW.name, NEW.status, NEW.kind) THEN
      RETURN NULL;
    END IF;
  END IF;
  INSERT INTO project_list_recency (project_id, org_id, updated_at)
  VALUES (NEW.id, NEW.org_id, clock_timestamp())
  ON CONFLICT (project_id) DO UPDATE SET updated_at = EXCLUDED.updated_at;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS projects_touch_container_recency ON projects;
CREATE TRIGGER projects_touch_container_recency
  AFTER INSERT OR UPDATE OF name, status, kind ON projects
  FOR EACH ROW EXECUTE FUNCTION project_touch_container_recency();
