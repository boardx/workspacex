-- Owner-only working copies. Keep private transcripts out of shared interview
-- rows, canonical documents and published evidence. History reads only card.
CREATE TABLE IF NOT EXISTS digital_interview_studios (
  org_id text NOT NULL,
  actor_id text NOT NULL,
  interview_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  card jsonb NOT NULL CHECK (jsonb_typeof(card) = 'object' AND NOT (card ? 'payload')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, actor_id, interview_id),
  FOREIGN KEY (org_id, interview_id) REFERENCES interview_sessions(org_id, id) ON DELETE CASCADE
);

ALTER TABLE digital_interview_studios ENABLE ROW LEVEL SECURITY;
ALTER TABLE digital_interview_studios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON digital_interview_studios;
CREATE POLICY tenant_isolation ON digital_interview_studios
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
REVOKE ALL ON digital_interview_studios FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON digital_interview_studios TO app_rw;
SELECT kernel_apply_org_freeze_policies();
