-- Append-only human proposals and confirmations, independently versioned per native entity.
CREATE TABLE IF NOT EXISTS aidt_guide_revisions (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  stage_id integer NOT NULL CHECK (stage_id BETWEEN 1 AND 7),
  entity_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  record jsonb NOT NULL,
  updated_by text NOT NULL,
  operation_id uuid NOT NULL,
  request_key text NOT NULL,
  PRIMARY KEY (org_id, project_id, stage_id, entity_id, revision),
  UNIQUE (org_id, project_id, updated_by, operation_id),
  FOREIGN KEY (project_id, org_id) REFERENCES projects(id, org_id) ON DELETE CASCADE
);
ALTER TABLE aidt_guide_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE aidt_guide_revisions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS aidt_guide_tenant ON aidt_guide_revisions;
CREATE POLICY aidt_guide_tenant ON aidt_guide_revisions
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
REVOKE ALL ON aidt_guide_revisions FROM app_rw;
GRANT SELECT, INSERT ON aidt_guide_revisions TO app_rw;
SELECT kernel_apply_org_freeze_policies();
SELECT kernel_apply_project_archive_policies();

-- Capture the cutover exactly once. Re-running a migration must never grandfather later writes.
DO $$
BEGIN
  IF to_regclass('aidt_guide_legacy_heads') IS NULL THEN
    CREATE TABLE aidt_guide_legacy_heads (
      org_id text NOT NULL, project_id text NOT NULL, stage_id integer NOT NULL, revision integer NOT NULL,
      PRIMARY KEY (org_id,project_id,stage_id),
      FOREIGN KEY (org_id,project_id,stage_id,revision) REFERENCES aidt_stage_revisions ON DELETE CASCADE
    );
    INSERT INTO aidt_guide_legacy_heads SELECT org_id,project_id,stage_id,MAX(revision)
      FROM aidt_stage_revisions GROUP BY org_id,project_id,stage_id;
  END IF;
END $$;
ALTER TABLE aidt_guide_legacy_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE aidt_guide_legacy_heads FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS aidt_guide_legacy_tenant ON aidt_guide_legacy_heads;
CREATE POLICY aidt_guide_legacy_tenant ON aidt_guide_legacy_heads FOR SELECT
  USING(org_id=current_setting('app.current_org',true));
REVOKE ALL ON aidt_guide_legacy_heads FROM app_rw;
GRANT SELECT ON aidt_guide_legacy_heads TO app_rw;
