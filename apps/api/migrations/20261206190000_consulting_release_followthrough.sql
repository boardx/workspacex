CREATE TABLE IF NOT EXISTS consulting_release_followthrough (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  review_id text NOT NULL REFERENCES consulting_release_reviews(id) ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence > 0),
  request_id uuid NOT NULL,
  actor_id text NOT NULL,
  action text NOT NULL CHECK (action IN ('start','pause','rollback','verify_recovery','stabilize','assign','takeover','accept','review','decide')),
  receipt_ref text NOT NULL CHECK (length(trim(receipt_ref)) > 0),
  receiver_id text,
  sample_count integer CHECK (sample_count BETWEEN 1 AND 100),
  decision text CHECK (decision IN ('continue','hold','close')),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'array'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (review_id, sequence),
  UNIQUE (review_id, request_id),
  CHECK ((action = 'assign') = (receiver_id IS NOT NULL)),
  CHECK ((action = 'start') = (sample_count IS NOT NULL)),
  CHECK ((action = 'decide') = (decision IS NOT NULL))
);
ALTER TABLE consulting_release_followthrough ENABLE ROW LEVEL SECURITY;
ALTER TABLE consulting_release_followthrough FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consulting_release_followthrough_tenant ON consulting_release_followthrough;
CREATE POLICY consulting_release_followthrough_tenant ON consulting_release_followthrough
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
GRANT SELECT, INSERT ON consulting_release_followthrough TO app_rw;
