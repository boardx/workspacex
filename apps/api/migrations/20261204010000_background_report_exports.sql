-- The dispatch table contains opaque routing keys only. Snapshots and output
-- bytes stay on a tenant-scoped row throughout processing and recovery.
CREATE TABLE background_report_exports (
  id uuid PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id text NOT NULL REFERENCES credentials(user_id),
  request_id uuid NOT NULL,
  reuse_key text NOT NULL,
  record jsonb NOT NULL,
  contents bytea,
  UNIQUE (org_id, actor_user_id, request_id),
  UNIQUE (id, org_id),
  CHECK ((record #>> '{job,status}' = 'succeeded') = (contents IS NOT NULL))
);
CREATE UNIQUE INDEX background_report_exports_active_key
  ON background_report_exports (org_id, actor_user_id, reuse_key)
  WHERE record #>> '{job,status}' IN ('queued','running','succeeded');
ALTER TABLE background_report_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE background_report_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON background_report_exports
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
GRANT SELECT, INSERT, UPDATE ON background_report_exports TO app_rw;

CREATE TABLE background_report_dispatch (
  job_id uuid PRIMARY KEY,
  tenant_key text NOT NULL,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  attempts integer NOT NULL DEFAULT 0,
  FOREIGN KEY (job_id, tenant_key) REFERENCES background_report_exports(id, org_id) ON DELETE CASCADE
);
CREATE INDEX background_report_dispatch_available ON background_report_dispatch (available_at, job_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON background_report_dispatch TO app_rw;

SELECT kernel_apply_org_freeze_policies();
