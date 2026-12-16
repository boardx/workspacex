-- Local-first outbox idempotency receipts and cloud-authoritative AIDT Studio workshop sync.
--
-- Both tables (`local_sync_outbox_receipts` and `aidt_studio_workshops`) are strictly
-- tenant-isolated via org_id + FORCE RLS (`app.current_org`), frozen on disabled orgs via
-- `kernel_apply_org_freeze_policies()`, and scoped to `(org_id, user_id)` at the primary key.
--
-- Replayable and idempotent: every DDL statement uses IF NOT EXISTS or DROP-then-CREATE
-- so `migrate:check` and PGlite clean-install migrations can replay safely.

CREATE TABLE IF NOT EXISTS local_sync_outbox_receipts (
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id             text NOT NULL,
  client_op_id        text NOT NULL,
  guest_device_id     text NOT NULL,
  entity_kind         text NOT NULL,
  entity_id           text NOT NULL,
  operation           text NOT NULL CHECK (operation IN ('upsert', 'append', 'delete')),
  conflict_resolution text CHECK (conflict_resolution IN ('kept-copy', 'merged', 'rejected')),
  synced_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, client_op_id)
);

CREATE INDEX IF NOT EXISTS local_sync_outbox_receipts_org_user_synced_idx
  ON local_sync_outbox_receipts (org_id, user_id, synced_at DESC);

CREATE TABLE IF NOT EXISTS aidt_studio_workshops (
  org_id                  text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id                 text NOT NULL,
  workshop_id             text NOT NULL,
  title                   text NOT NULL,
  team_name               text NOT NULL DEFAULT '',
  members                 jsonb NOT NULL DEFAULT '""'::jsonb,
  revision                integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  content_sha256          text NOT NULL,
  payload                 jsonb NOT NULL,
  is_conflict_copy        boolean NOT NULL DEFAULT false,
  conflict_of_workshop_id text,
  source_device_id        text,
  updated_at              timestamptz NOT NULL,
  synced_at               timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, workshop_id)
);

CREATE INDEX IF NOT EXISTS aidt_studio_workshops_org_user_updated_idx
  ON aidt_studio_workshops (org_id, user_id, updated_at DESC);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'local_sync_outbox_receipts',
    'aidt_studio_workshops'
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

SELECT kernel_apply_org_freeze_policies();
