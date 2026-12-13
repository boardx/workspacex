-- TD-012 (#8248): Durable PostgreSQL persistence for asset governance,
-- review clocks, and landing gate verdicts.
--
-- All three tables are strictly tenant-isolated via org_id + FORCE RLS
-- (app.current_org) and inherit org-freeze write policies via
-- kernel_apply_org_freeze_policies().
--
-- Replayable and idempotent: every DDL statement uses IF NOT EXISTS or
-- DROP-then-CREATE so migrate:check can replay safely.

CREATE TABLE IF NOT EXISTS asset_governance (
  org_id       text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  asset_kind   text NOT NULL CHECK (asset_kind IN ('agent', 'skill', 'model', 'mcp', 'canvas-template', 'blueprint')),
  asset_id     text NOT NULL,
  visibility   text NOT NULL CHECK (visibility IN ('specified-teams', 'whole-org', 'private-draft')),
  team_ids     text[] NOT NULL DEFAULT '{}',
  editable_by  text[] NOT NULL DEFAULT '{}',
  owner_id     text NOT NULL,
  review_cycle text NOT NULL CHECK (review_cycle IN ('6m', '12m', '24m')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, asset_kind, asset_id)
);

CREATE TABLE IF NOT EXISTS asset_review_clocks (
  org_id           text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  asset_kind       text NOT NULL CHECK (asset_kind IN ('agent', 'skill', 'model', 'mcp', 'canvas-template', 'blueprint')),
  asset_id         text NOT NULL,
  state            text NOT NULL CHECK (state IN ('active', 'pending-review', 'downgraded')),
  published_at     timestamptz,
  review_due_at    timestamptz,
  downgrade_due_at timestamptz,
  last_reviewed_at timestamptz,
  last_reviewed_by text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, asset_kind, asset_id)
);

CREATE INDEX IF NOT EXISTS asset_review_clocks_org_state_idx
  ON asset_review_clocks (org_id, state);

CREATE TABLE IF NOT EXISTS asset_gate_verdicts (
  org_id     text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  asset_kind text NOT NULL CHECK (asset_kind IN ('agent', 'skill', 'model', 'mcp', 'canvas-template', 'blueprint')),
  asset_id   text NOT NULL,
  gate_key   text NOT NULL,
  verdict    text NOT NULL CHECK (verdict IN ('pass', 'warn', 'block')),
  reason     text,
  checked_by text,
  checked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, asset_kind, asset_id, gate_key)
);

CREATE INDEX IF NOT EXISTS asset_gate_verdicts_blocking_idx
  ON asset_gate_verdicts (org_id, asset_kind, asset_id)
  WHERE verdict = 'block';

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'asset_governance',
    'asset_review_clocks',
    'asset_gate_verdicts'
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
