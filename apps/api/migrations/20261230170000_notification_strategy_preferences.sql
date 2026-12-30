-- Notification Strategy (Slack Activity x Zoom Workplace) & Aliyun DirectMail preferences extension
-- Idempotent replay-safe migration for workspace_notification_preferences (Refs #8889)

ALTER TABLE workspace_notification_preferences
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS quiet_hours_start smallint NOT NULL DEFAULT 22,
  ADD COLUMN IF NOT EXISTS quiet_hours_end smallint NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS allow_urgent_breakthrough boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_mode text NOT NULL DEFAULT 'smart_offline',
  ADD COLUMN IF NOT EXISTS email_kinds text[] NOT NULL DEFAULT ARRAY['mention','huddle','friend_request','task']::text[],
  ADD COLUMN IF NOT EXISTS snoozed_until_by_id jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS saved_ids text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE workspace_notification_preferences
  DROP CONSTRAINT IF EXISTS workspace_notification_preferences_quiet_hours_range;
ALTER TABLE workspace_notification_preferences
  ADD CONSTRAINT workspace_notification_preferences_quiet_hours_range
  CHECK (quiet_hours_start >= 0 AND quiet_hours_start <= 23 AND quiet_hours_end >= 0 AND quiet_hours_end <= 23);

ALTER TABLE workspace_notification_preferences
  DROP CONSTRAINT IF EXISTS workspace_notification_preferences_email_mode_check;
ALTER TABLE workspace_notification_preferences
  ADD CONSTRAINT workspace_notification_preferences_email_mode_check
  CHECK (email_mode IN ('smart_offline', 'instant_urgent', 'daily_digest', 'off'));
