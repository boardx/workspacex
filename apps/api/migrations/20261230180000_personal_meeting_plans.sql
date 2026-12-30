-- A personal booking has no source conversation. The existing composite FK
-- still cancels room bookings if their organizer leaves that conversation.
ALTER TABLE workspace_meeting_plans
  ALTER COLUMN room_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE workspace_meetings ADD COLUMN IF NOT EXISTS password_hash text;

-- Personal bookings follow the verified account. The tenant policy remains
-- necessary for every write, even when the account changed workspaces.
DROP POLICY IF EXISTS personal_plan_owner ON workspace_meeting_plans;
CREATE POLICY personal_plan_owner ON workspace_meeting_plans AS RESTRICTIVE FOR ALL
  USING (room_id IS NOT NULL OR created_by_user_id = NULLIF(current_setting('app.meeting_plan_user_id', true), ''))
  WITH CHECK (room_id IS NOT NULL OR created_by_user_id = NULLIF(current_setting('app.meeting_plan_user_id', true), ''));
DROP POLICY IF EXISTS personal_plan_discovery ON workspace_meeting_plans;
CREATE POLICY personal_plan_discovery ON workspace_meeting_plans FOR SELECT TO app_rw
  USING (room_id IS NULL AND created_by_user_id = NULLIF(current_setting('app.meeting_plan_user_id', true), ''));

CREATE INDEX IF NOT EXISTS personal_meeting_plans_calendar_idx
  ON workspace_meeting_plans (created_by_user_id, starts_at) WHERE room_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS workspace_meeting_plans_plan_key
  ON workspace_meeting_plans (plan_id);
