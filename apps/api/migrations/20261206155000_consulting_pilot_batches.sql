CREATE TABLE IF NOT EXISTS consulting_pilot_batches (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  project_id text NOT NULL,
  pin_id text NOT NULL REFERENCES project_delivery_pins(id) ON DELETE CASCADE,
  origin_run_id text NOT NULL,
  queue text NOT NULL CHECK (queue ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$'),
  sample_limit integer NOT NULL CHECK (sample_limit BETWEEN 1 AND 100),
  approved_by text NOT NULL,
  artifact_version_id text NOT NULL,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  opened_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, project_id, pin_id)
);

ALTER TABLE consulting_pilot_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE consulting_pilot_batches FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consulting_pilot_batches_tenant ON consulting_pilot_batches;

CREATE POLICY consulting_pilot_batches_tenant ON consulting_pilot_batches
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

GRANT SELECT, INSERT ON consulting_pilot_batches TO app_rw;
