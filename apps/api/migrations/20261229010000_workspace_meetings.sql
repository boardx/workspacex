-- One durable record per opt-in audio/video huddle. Ordinary voice and 3D
-- huddles do not create records. No audio, video or partial ASR is retained.
CREATE TABLE IF NOT EXISTS workspace_meetings (
  org_id text NOT NULL,
  room_id uuid NOT NULL,
  huddle_id uuid NOT NULL,
  title text NOT NULL,
  started_by_user_id text NOT NULL,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  PRIMARY KEY (org_id, huddle_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workspace_meetings_room_idx ON workspace_meetings (org_id, room_id, started_at DESC);

CREATE TABLE IF NOT EXISTS workspace_meeting_participants (
  org_id text NOT NULL,
  huddle_id uuid NOT NULL,
  user_id text NOT NULL,
  display_name text NOT NULL,
  joined_at timestamptz NOT NULL,
  left_at timestamptz,
  recording_allowed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (org_id, huddle_id, user_id),
  FOREIGN KEY (org_id, huddle_id) REFERENCES workspace_meetings(org_id, huddle_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, org_id) REFERENCES org_memberships(user_id, org_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workspace_meeting_participants_user_idx
  ON workspace_meeting_participants (org_id, user_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS workspace_meeting_segments (
  org_id text NOT NULL,
  huddle_id uuid NOT NULL,
  user_id text NOT NULL,
  segment_id text NOT NULL CHECK (length(segment_id) BETWEEN 1 AND 200),
  sequence integer NOT NULL CHECK (sequence > 0),
  start_ms integer NOT NULL CHECK (start_ms >= 0),
  end_ms integer NOT NULL CHECK (end_ms >= start_ms),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 8000),
  PRIMARY KEY (org_id, huddle_id, user_id, segment_id),
  UNIQUE (org_id, huddle_id, sequence),
  FOREIGN KEY (org_id, huddle_id, user_id) REFERENCES workspace_meeting_participants(org_id, huddle_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workspace_meeting_segments_time_idx ON workspace_meeting_segments (org_id, huddle_id, start_ms);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'workspace_meetings',
    'workspace_meeting_participants',
    'workspace_meeting_segments'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_tenant ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_tenant ON %I USING (org_id = current_setting(''app.current_org'', true)) WITH CHECK (org_id = current_setting(''app.current_org'', true))',
      tbl, tbl
    );
    EXECUTE format('GRANT SELECT, INSERT ON %I TO app_rw', tbl);
  END LOOP;
END $$;
GRANT UPDATE ON workspace_meetings, workspace_meeting_participants TO app_rw;
SELECT kernel_apply_org_freeze_policies();
