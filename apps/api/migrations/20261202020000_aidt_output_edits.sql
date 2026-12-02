-- Presentation-only edits. Never amend source stage revisions, evidence or confirmations.
CREATE TABLE IF NOT EXISTS aidt_output_edit_revisions (
  org_id text NOT NULL,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  stage_id integer NOT NULL,
  source_revision integer NOT NULL,
  entity_id text NOT NULL,
  template_id text NOT NULL,
  source_key text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(org_id,project_id,stage_id,entity_id,template_id,source_key,revision),
  FOREIGN KEY(org_id,project_id,stage_id,source_revision)
    REFERENCES aidt_stage_revisions(org_id,project_id,stage_id,revision) ON DELETE CASCADE
);
ALTER TABLE aidt_output_edit_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE aidt_output_edit_revisions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS aidt_output_edit_revisions_tenant ON aidt_output_edit_revisions;
CREATE POLICY aidt_output_edit_revisions_tenant ON aidt_output_edit_revisions
  USING (org_id=current_setting('app.current_org',true))
  WITH CHECK (org_id=current_setting('app.current_org',true));
GRANT SELECT, INSERT ON aidt_output_edit_revisions TO app_rw;
SELECT kernel_apply_org_freeze_policies();
SELECT kernel_apply_project_archive_policies();
