-- A consulting deliverable belongs to a general project rather than a workshop agenda segment.
-- The immutable artifact/version remains in the normal file and artifact tables.
CREATE TABLE IF NOT EXISTS project_delivery_pins (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  project_id text NOT NULL,
  delivery_code text NOT NULL CHECK (delivery_code ~ '^A(0[1-9]|1[0-9]|2[0-4])-[TDSP][0-9]{2}$'),
  artifact_version_id text NOT NULL REFERENCES artifact_versions (id) ON DELETE CASCADE,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz,
  FOREIGN KEY (project_id, org_id) REFERENCES general_projects (id, org_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS project_delivery_pins_active_idx
  ON project_delivery_pins (org_id, project_id, delivery_code) WHERE superseded_at IS NULL;

ALTER TABLE project_delivery_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_delivery_pins FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_delivery_pins_tenant ON project_delivery_pins;
CREATE POLICY project_delivery_pins_tenant ON project_delivery_pins
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
GRANT SELECT, INSERT, UPDATE ON project_delivery_pins TO app_rw;
