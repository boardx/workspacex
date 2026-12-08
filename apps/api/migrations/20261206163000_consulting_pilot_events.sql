CREATE TABLE IF NOT EXISTS consulting_pilot_events (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  batch_id text NOT NULL REFERENCES consulting_pilot_batches(id) ON DELETE CASCADE,
  sample_id text NOT NULL,
  event_slot smallint NOT NULL CHECK (event_slot IN (1, 2)),
  kind text NOT NULL,
  reason text NOT NULL,
  risk text CHECK (risk IN ('routine', 'high')),
  policy_ref text,
  resolution_ref text,
  actor_id text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, sample_id, event_slot),
  CHECK (
    (event_slot = 1 AND kind IN ('awaiting_review', 'manual_required') AND risk IS NOT NULL AND resolution_ref IS NULL)
    OR
    (event_slot = 2 AND kind IN ('draft_confirmed', 'manual_closed') AND risk IS NULL AND resolution_ref IS NOT NULL)
  )
);

ALTER TABLE consulting_pilot_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE consulting_pilot_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consulting_pilot_events_tenant ON consulting_pilot_events;
CREATE POLICY consulting_pilot_events_tenant ON consulting_pilot_events
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

GRANT SELECT, INSERT ON consulting_pilot_events TO app_rw;
