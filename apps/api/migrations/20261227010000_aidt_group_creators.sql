-- Group ownership is independent of the workshop roster. Existing groups have
-- no reliable creator recorded, so leave them unassigned until explicitly set.
CREATE TABLE IF NOT EXISTS aidt_project_group_creators (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  group_id text NOT NULL,
  user_id text NOT NULL,
  PRIMARY KEY (org_id, project_id, group_id),
  FOREIGN KEY (org_id, project_id, group_id) REFERENCES aidt_project_groups(org_id, project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, project_id) REFERENCES general_project_members(user_id, project_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, org_id) REFERENCES org_memberships(user_id, org_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS aidt_project_group_creators_by_user
  ON aidt_project_group_creators(user_id, org_id, project_id);

ALTER TABLE aidt_project_group_creators ENABLE ROW LEVEL SECURITY;
ALTER TABLE aidt_project_group_creators FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS aidt_project_group_creators_tenant ON aidt_project_group_creators;
CREATE POLICY aidt_project_group_creators_tenant ON aidt_project_group_creators
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

-- Only membership or group deletion can revoke a grant. Rejoining cannot restore it.
REVOKE ALL ON aidt_project_group_creators FROM app_rw;
GRANT SELECT, INSERT ON aidt_project_group_creators TO app_rw;
SELECT kernel_apply_org_freeze_policies();
SELECT kernel_apply_project_archive_policies();
