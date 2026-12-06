CREATE TABLE IF NOT EXISTS workspace_friendships (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  relation_id uuid NOT NULL,
  member_low text COLLATE "C" NOT NULL,
  member_high text COLLATE "C" NOT NULL,
  requester_user_id text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'accepted', 'declined', 'withdrawn')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (org_id, relation_id),
  UNIQUE (org_id, member_low, member_high),
  FOREIGN KEY (member_low, org_id) REFERENCES org_memberships(user_id, org_id) ON DELETE CASCADE,
  FOREIGN KEY (member_high, org_id) REFERENCES org_memberships(user_id, org_id) ON DELETE CASCADE,
  CHECK (member_low < member_high),
  CHECK (requester_user_id IN (member_low, member_high))
);

CREATE INDEX IF NOT EXISTS workspace_friendships_high_member
  ON workspace_friendships (org_id, member_high, relation_id);

ALTER TABLE workspace_friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_friendships FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_friendships_tenant ON workspace_friendships;
CREATE POLICY workspace_friendships_tenant ON workspace_friendships
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
GRANT SELECT, INSERT, UPDATE ON workspace_friendships TO app_rw;
