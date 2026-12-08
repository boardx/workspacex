-- Workspace Messaging AI-Native & Team Productivity Core (Rounds 11-20)
-- Adds AI digests, extracted action items, scheduled messages, team polls,
-- quote-replies, and agent author kind with strict FORCE ROW LEVEL SECURITY.

ALTER TABLE workspace_messages
  ADD COLUMN IF NOT EXISTS author_kind text NOT NULL DEFAULT 'human' CHECK (author_kind IN ('human', 'agent')),
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid;

CREATE TABLE IF NOT EXISTS workspace_action_items (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  action_id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) > 0 AND length(title) <= 500),
  assignee_user_id text,
  due_date text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  source_message_id uuid,
  created_by_user_id text NOT NULL,
  ai_generated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, action_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS workspace_action_items_room_status_idx
  ON workspace_action_items (org_id, room_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_scheduled_messages (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  scheduled_id uuid NOT NULL,
  author_user_id text NOT NULL,
  text text NOT NULL CHECK (length(text) > 0 AND length(text) <= 10000),
  send_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, scheduled_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS workspace_scheduled_messages_pending_idx
  ON workspace_scheduled_messages (org_id, author_user_id, status, send_at ASC);

CREATE TABLE IF NOT EXISTS workspace_polls (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  poll_id uuid NOT NULL,
  question text NOT NULL CHECK (length(question) > 0 AND length(question) <= 300),
  options jsonb NOT NULL,
  created_by_user_id text NOT NULL,
  closed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, poll_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_poll_votes (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  poll_id uuid NOT NULL,
  option_id text NOT NULL,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, poll_id, user_id),
  FOREIGN KEY (org_id, room_id, poll_id) REFERENCES workspace_polls(org_id, room_id, poll_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_room_ai_digests (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  digest_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('catchup', 'meeting_recap')),
  summary text NOT NULL,
  decisions jsonb NOT NULL DEFAULT '[]'::jsonb,
  highlights jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, digest_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE
);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'workspace_action_items',
    'workspace_scheduled_messages',
    'workspace_polls',
    'workspace_poll_votes',
    'workspace_room_ai_digests'
  ] LOOP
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
