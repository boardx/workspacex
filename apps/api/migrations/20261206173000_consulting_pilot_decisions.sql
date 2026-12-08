CREATE TABLE IF NOT EXISTS consulting_pilot_decisions (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  batch_id text NOT NULL REFERENCES consulting_pilot_batches(id) ON DELETE CASCADE,
  choice text NOT NULL CHECK (choice IN ('submit_release_review', 'collect_evidence', 'stop')),
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  evidence_digest text NOT NULL CHECK (evidence_digest ~ '^[a-f0-9]{64}$'),
  evidence jsonb NOT NULL,
  decided_by text NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, choice, evidence_digest)
);
CREATE UNIQUE INDEX IF NOT EXISTS consulting_pilot_one_stop
  ON consulting_pilot_decisions (batch_id) WHERE choice = 'stop';

ALTER TABLE consulting_pilot_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE consulting_pilot_decisions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consulting_pilot_decisions_tenant ON consulting_pilot_decisions;
CREATE POLICY consulting_pilot_decisions_tenant ON consulting_pilot_decisions
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

GRANT SELECT, INSERT ON consulting_pilot_decisions TO app_rw;
