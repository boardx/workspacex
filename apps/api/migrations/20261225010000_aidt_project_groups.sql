-- A group's Studio state is shared by its members, not stored in a user's personal sync rows.
CREATE TABLE IF NOT EXISTS aidt_project_groups (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  workshop jsonb CHECK (workshop IS NULL OR (workshop->>'id') IS NOT DISTINCT FROM id),
  completed_steps integer NOT NULL DEFAULT 0 CHECK (completed_steps BETWEEN 0 AND 6),
  reported boolean NOT NULL DEFAULT false,
  PRIMARY KEY (org_id, project_id, id),
  FOREIGN KEY (project_id, org_id) REFERENCES general_projects(id, org_id) ON DELETE CASCADE
);

-- One group per person in this project. Leaving the org or project revokes the assignment
-- even if the user later rejoins. Neither operation deletes the group's workshop.
CREATE TABLE IF NOT EXISTS aidt_project_group_members (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  group_id text NOT NULL,
  user_id text NOT NULL,
  PRIMARY KEY (org_id, project_id, user_id),
  FOREIGN KEY (org_id, project_id, group_id) REFERENCES aidt_project_groups(org_id, project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, project_id) REFERENCES general_project_members(user_id, project_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, org_id) REFERENCES org_memberships(user_id, org_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS aidt_project_group_members_by_group
  ON aidt_project_group_members(org_id, project_id, group_id, user_id);

ALTER TABLE aidt_project_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE aidt_project_groups FORCE ROW LEVEL SECURITY;
ALTER TABLE aidt_project_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE aidt_project_group_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS aidt_project_groups_tenant ON aidt_project_groups;
CREATE POLICY aidt_project_groups_tenant ON aidt_project_groups
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
DROP POLICY IF EXISTS aidt_project_group_members_tenant ON aidt_project_group_members;
CREATE POLICY aidt_project_group_members_tenant ON aidt_project_group_members
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

REVOKE ALL ON aidt_project_groups, aidt_project_group_members FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON aidt_project_groups TO app_rw;
GRANT SELECT, INSERT, DELETE ON aidt_project_group_members TO app_rw;
SELECT kernel_apply_org_freeze_policies();
SELECT kernel_apply_project_archive_policies();
