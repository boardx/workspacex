-- Workspace Messaging Core (Slack/Zoom + 3D Huddle + Notification Preferences)
-- Strictly tenant-isolated via RLS (app.current_org).

CREATE TABLE IF NOT EXISTS workspace_rooms (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('direct', 'public_channel', 'private_channel', 'collaboration')),
  slug text,
  name text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  direct_low text COLLATE "C",
  direct_high text COLLATE "C",
  archived boolean NOT NULL DEFAULT false,
  created_by_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id),
  CHECK (
    (kind = 'direct' AND direct_low IS NOT NULL AND direct_high IS NOT NULL AND direct_low < direct_high)
    OR (kind <> 'direct')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS workspace_rooms_direct_pair
  ON workspace_rooms (org_id, direct_low, direct_high)
  WHERE kind = 'direct';

CREATE UNIQUE INDEX IF NOT EXISTS workspace_rooms_channel_slug
  ON workspace_rooms (org_id, lower(slug))
  WHERE slug IS NOT NULL AND kind IN ('public_channel', 'private_channel');

CREATE TABLE IF NOT EXISTS workspace_room_members (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  user_id text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  notification_mode text NOT NULL DEFAULT 'all' CHECK (notification_mode IN ('all', 'mentions', 'muted')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, user_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, org_id) REFERENCES org_memberships(user_id, org_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS workspace_room_members_user_idx
  ON workspace_room_members (org_id, user_id, room_id);

CREATE TABLE IF NOT EXISTS workspace_messages (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  message_id uuid NOT NULL,
  client_message_id uuid NOT NULL,
  author_user_id text NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  text text NOT NULL CHECK (length(text) > 0 AND length(text) <= 10000),
  parent_message_id uuid,
  mentioned_user_ids text[] NOT NULL DEFAULT '{}',
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  pinned_at timestamptz,
  pinned_by_user_id text,
  PRIMARY KEY (org_id, room_id, message_id),
  UNIQUE (org_id, room_id, sequence),
  UNIQUE (org_id, room_id, author_user_id, client_message_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS workspace_messages_room_seq_idx
  ON workspace_messages (org_id, room_id, sequence DESC);

CREATE INDEX IF NOT EXISTS workspace_messages_parent_idx
  ON workspace_messages (org_id, room_id, parent_message_id, sequence ASC)
  WHERE parent_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS workspace_message_reactions (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  message_id uuid NOT NULL,
  user_id text NOT NULL,
  emoji text NOT NULL CHECK (length(emoji) > 0 AND length(emoji) <= 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, message_id, user_id, emoji),
  FOREIGN KEY (org_id, room_id, message_id) REFERENCES workspace_messages(org_id, room_id, message_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_saved_messages (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  room_id uuid NOT NULL,
  message_id uuid NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, room_id, message_id),
  FOREIGN KEY (org_id, room_id, message_id) REFERENCES workspace_messages(org_id, room_id, message_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_room_reads (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  room_id uuid NOT NULL,
  user_id text NOT NULL,
  through_sequence integer NOT NULL DEFAULT 0 CHECK (through_sequence >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, room_id, user_id),
  FOREIGN KEY (org_id, room_id) REFERENCES workspace_rooms(org_id, room_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_notification_preferences (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  dnd_enabled boolean NOT NULL DEFAULT false,
  dnd_until timestamptz,
  desktop_enabled boolean NOT NULL DEFAULT false,
  sound_enabled boolean NOT NULL DEFAULT true,
  muted_kinds text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

-- Enable and force RLS across all messaging tables
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'workspace_rooms',
    'workspace_room_members',
    'workspace_messages',
    'workspace_message_reactions',
    'workspace_saved_messages',
    'workspace_room_reads',
    'workspace_notification_preferences'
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
