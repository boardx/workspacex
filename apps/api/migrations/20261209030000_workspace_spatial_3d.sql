-- Workspace 3D Spatial Offices & Personal Avatars (Rounds 21-40)
-- Persists user-customizable 3D Avatars and 20-template Steelcase 3D Offices
-- with multi-monitor data feeds and Sand3D prop placements. Strictly RLS-enforced.

CREATE TABLE IF NOT EXISTS workspace_user_avatars (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  config jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE IF NOT EXISTS workspace_3d_spaces (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  space_config_id uuid NOT NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('personal', 'room')),
  scope_id text NOT NULL,
  template_id text NOT NULL,
  custom_name text NOT NULL,
  config jsonb NOT NULL,
  updated_by_user_id text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, scope_kind, scope_id)
);

CREATE INDEX IF NOT EXISTS workspace_3d_spaces_template_idx
  ON workspace_3d_spaces (org_id, template_id);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['workspace_user_avatars', 'workspace_3d_spaces'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_tenant ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_tenant ON %I USING (org_id = current_setting(''app.current_org'', true)) WITH CHECK (org_id = current_setting(''app.current_org'', true))',
      tbl, tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_rw', tbl);
  END LOOP;
END $$;
