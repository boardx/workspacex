-- A meeting belongs to its participants. org_id remains the original, immutable
-- storage partition for old and new calls, never an invitation or a membership.
-- Preserve the FK name checked by the earlier idempotent migration. Only a
-- linked chat needs a reference. Deleting it detaches the meeting and keeps
-- the user's attendance and transcript, including after organization deletion.
ALTER TABLE workspace_meetings
  DROP CONSTRAINT IF EXISTS workspace_meetings_org_id_fkey,
  DROP CONSTRAINT IF EXISTS workspace_meetings_org_id_room_id_fkey,
  ADD CONSTRAINT workspace_meetings_org_id_fkey
    FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id)
    ON DELETE SET NULL (room_id);

ALTER TABLE workspace_meeting_participants
  DROP CONSTRAINT IF EXISTS workspace_meeting_participants_user_id_org_id_fkey;

-- A verified account can discover just its own attendance rows across partitions.
-- No user-scoped write policy and no extra policy on meetings, chat or segments.
-- The application rechecks attendance when entering the original partition.
DROP POLICY IF EXISTS meeting_self_attendance ON workspace_meeting_participants;
CREATE POLICY meeting_self_attendance ON workspace_meeting_participants FOR SELECT TO app_rw
  USING (user_id = NULLIF(current_setting('app.meeting_user_id', true), ''));
CREATE INDEX IF NOT EXISTS workspace_meeting_attendee_history_idx
  ON workspace_meeting_participants (user_id, joined_at DESC, huddle_id);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_meetings_session_key
  ON workspace_meetings (huddle_id);
