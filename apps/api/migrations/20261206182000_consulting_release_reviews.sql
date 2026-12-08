CREATE TABLE IF NOT EXISTS consulting_release_reviews (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  project_id text NOT NULL,
  batch_id text NOT NULL REFERENCES consulting_pilot_batches(id) ON DELETE CASCADE,
  packet_digest text NOT NULL,
  evidence jsonb NOT NULL,
  opened_by text NOT NULL,
  business_reviewer_id text NOT NULL,
  it_reviewer_id text NOT NULL,
  queue text NOT NULL,
  first_wave_limit integer NOT NULL CHECK (first_wave_limit BETWEEN 1 AND 100),
  opens_at timestamptz NOT NULL,
  closes_at timestamptz NOT NULL,
  rollback_ref text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (opens_at < closes_at),
  CHECK (opened_by <> business_reviewer_id AND opened_by <> it_reviewer_id AND business_reviewer_id <> it_reviewer_id)
);
CREATE INDEX IF NOT EXISTS consulting_release_reviews_batch_idx
  ON consulting_release_reviews (org_id, batch_id, recorded_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS consulting_release_signoffs (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  review_id text NOT NULL REFERENCES consulting_release_reviews(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('business', 'it')),
  actor_id text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approve', 'return')),
  reason text,
  signed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (review_id, role),
  UNIQUE (review_id, actor_id),
  CHECK (decision = 'approve' OR length(trim(reason)) > 0 AND reason IS NOT NULL)
);

ALTER TABLE consulting_release_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE consulting_release_reviews FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consulting_release_reviews_tenant ON consulting_release_reviews;
CREATE POLICY consulting_release_reviews_tenant ON consulting_release_reviews
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

ALTER TABLE consulting_release_signoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE consulting_release_signoffs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consulting_release_signoffs_tenant ON consulting_release_signoffs;
CREATE POLICY consulting_release_signoffs_tenant ON consulting_release_signoffs
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

GRANT SELECT, INSERT ON consulting_release_reviews, consulting_release_signoffs TO app_rw;
