-- Expand user_notifications.kind to support workspace messaging, mentions, friend requests, and huddles.
-- Preserves user_notifications_source_key partial unique index and RLS policies untouched.

ALTER TABLE user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_kind_check;

ALTER TABLE user_notifications
  ADD CONSTRAINT user_notifications_kind_check
  CHECK (kind IN ('task', 'email', 'system', 'message', 'mention', 'friend_request', 'huddle'));
