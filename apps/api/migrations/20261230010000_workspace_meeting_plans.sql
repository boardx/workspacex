-- Unstarted meetings belong to the original room. Removing the organizer's
-- membership cancels their pending reservations without changing past reports.
CREATE TABLE IF NOT EXISTS workspace_meeting_plans (
  org_id text NOT NULL,
  plan_id uuid NOT NULL DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL,
  created_by_user_id text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  starts_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  PRIMARY KEY (org_id, plan_id),
  FOREIGN KEY (org_id, room_id, created_by_user_id)
    REFERENCES workspace_room_members(org_id, room_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workspace_meeting_plans_room_idx
  ON workspace_meeting_plans (org_id, room_id, starts_at);

ALTER TABLE workspace_meeting_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_meeting_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_meeting_plans_tenant ON workspace_meeting_plans;
CREATE POLICY workspace_meeting_plans_tenant ON workspace_meeting_plans
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_meeting_plans TO app_rw;
SELECT kernel_apply_org_freeze_policies();

-- Opening a plan consumes its row in the same transaction as meeting creation.
-- Keep the original identifier for invitations and attendee-visible history.
ALTER TABLE workspace_meetings ADD COLUMN IF NOT EXISTS plan_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS workspace_meetings_plan_idx
  ON workspace_meetings (org_id, plan_id) WHERE plan_id IS NOT NULL;
