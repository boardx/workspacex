-- Project Brain v1.0 durable persistence: monotonic append-only event store,
-- 200-event periodic state checkpoints, operation idempotency receipts, and
-- board gesture deduplication receipts.
--
-- Every table is strictly tenant-isolated via org_id + FORCE ROW LEVEL SECURITY
-- (app.current_org), linked to projects(id) ON DELETE CASCADE without altering
-- the closed projects column set, and enrolled in both organization-freeze and
-- project-archive restrictive write policies.
--
-- Replayable and idempotent: every DDL statement uses IF NOT EXISTS or
-- DROP-then-CREATE so migrate:check replays cleanly from empty or existing state.

CREATE TABLE IF NOT EXISTS project_brain_engagements (
  org_id                        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id                    text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  board_id                      text NOT NULL,
  industry_pack_code            text NOT NULL CHECK (industry_pack_code ~ '^S[0-9]{2}$'),
  preset_key                    text CHECK (
    preset_key IS NULL OR preset_key IN (
      'diagnostic_selection',
      'controlled_pilot',
      'client_handover',
      'full_transformation'
    )
  ),
  plan_rev                      integer NOT NULL CHECK (plan_rev >= 1),
  head_seq                      integer NOT NULL DEFAULT 0 CHECK (head_seq >= 0),
  active_boundary               text NOT NULL CHECK (
    active_boundary IN ('consulting_internal', 'joint_project_room', 'client_operations')
  ),
  consultant_privileges_revoked boolean NOT NULL DEFAULT false,
  created_at                    timestamptz NOT NULL DEFAULT now(),
  updated_at                    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, project_id)
);

CREATE INDEX IF NOT EXISTS project_brain_engagements_board_idx
  ON project_brain_engagements (org_id, project_id, board_id);

CREATE TABLE IF NOT EXISTS project_brain_events (
  id                     text NOT NULL,
  org_id                 text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id             text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  board_id               text,
  seq                    integer NOT NULL CHECK (seq >= 1),
  kind                   text NOT NULL,
  actor_id               text NOT NULL,
  at                     timestamptz NOT NULL,
  entity_id              text NOT NULL,
  rev                    integer NOT NULL CHECK (rev >= 1),
  payload                jsonb NOT NULL,
  causation_id           text,
  visibility             text NOT NULL CHECK (
    visibility IN ('private_draft', 'consulting_internal', 'joint_project_room', 'client_operations')
  ),
  required_grant_purpose text CHECK (
    required_grant_purpose IS NULL OR required_grant_purpose IN (
      'member_execution',
      'joint_delivery',
      'client_operation',
      'audit',
      'break_glass'
    )
  ),
  PRIMARY KEY (org_id, project_id, seq)
);

CREATE UNIQUE INDEX IF NOT EXISTS project_brain_events_org_event_id_uniq
  ON project_brain_events (org_id, id);

CREATE INDEX IF NOT EXISTS project_brain_events_project_seq_idx
  ON project_brain_events (org_id, project_id, seq ASC);

CREATE TABLE IF NOT EXISTS project_brain_checkpoints (
  org_id          text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id      text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  at_seq          integer NOT NULL CHECK (at_seq >= 0),
  snapshot        jsonb NOT NULL,
  snapshot_digest text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, project_id, at_seq)
);

CREATE INDEX IF NOT EXISTS project_brain_checkpoints_lookup_idx
  ON project_brain_checkpoints (org_id, project_id, at_seq DESC);

CREATE TABLE IF NOT EXISTS project_brain_idempotency_receipts (
  org_id          text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id      text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  operation_name  text NOT NULL,
  idempotency_key text NOT NULL,
  actor_id        text NOT NULL,
  payload_digest  text NOT NULL,
  applied_seq     integer NOT NULL CHECK (applied_seq >= 0),
  response_body   jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, project_id, operation_name, idempotency_key)
);

CREATE INDEX IF NOT EXISTS project_brain_idempotency_project_idx
  ON project_brain_idempotency_receipts (org_id, project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS project_brain_gesture_receipts (
  org_id         text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id     text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  board_id       text NOT NULL,
  client_id      text NOT NULL,
  gesture_id     text NOT NULL,
  payload_digest text NOT NULL,
  applied_seq    integer NOT NULL CHECK (applied_seq >= 1),
  events_json    jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, project_id, board_id, client_id, gesture_id)
);

CREATE INDEX IF NOT EXISTS project_brain_gesture_project_idx
  ON project_brain_gesture_receipts (org_id, project_id, board_id, applied_seq DESC);

-- Enable and force tenant RLS on every Project Brain table.
ALTER TABLE project_brain_engagements ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_brain_engagements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_brain_engagements_tenant ON project_brain_engagements;
CREATE POLICY project_brain_engagements_tenant ON project_brain_engagements
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
REVOKE ALL ON project_brain_engagements FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON project_brain_engagements TO app_rw;

ALTER TABLE project_brain_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_brain_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_brain_events_tenant ON project_brain_events;
CREATE POLICY project_brain_events_tenant ON project_brain_events
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
REVOKE ALL ON project_brain_events FROM app_rw;
GRANT SELECT, INSERT ON project_brain_events TO app_rw;

ALTER TABLE project_brain_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_brain_checkpoints FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_brain_checkpoints_tenant ON project_brain_checkpoints;
CREATE POLICY project_brain_checkpoints_tenant ON project_brain_checkpoints
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
REVOKE ALL ON project_brain_checkpoints FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON project_brain_checkpoints TO app_rw;

ALTER TABLE project_brain_idempotency_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_brain_idempotency_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_brain_idempotency_receipts_tenant ON project_brain_idempotency_receipts;
CREATE POLICY project_brain_idempotency_receipts_tenant ON project_brain_idempotency_receipts
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
REVOKE ALL ON project_brain_idempotency_receipts FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON project_brain_idempotency_receipts TO app_rw;

ALTER TABLE project_brain_gesture_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_brain_gesture_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_brain_gesture_receipts_tenant ON project_brain_gesture_receipts;
CREATE POLICY project_brain_gesture_receipts_tenant ON project_brain_gesture_receipts
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
REVOKE ALL ON project_brain_gesture_receipts FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON project_brain_gesture_receipts TO app_rw;

SELECT kernel_apply_org_freeze_policies();
SELECT kernel_apply_project_archive_policies();
