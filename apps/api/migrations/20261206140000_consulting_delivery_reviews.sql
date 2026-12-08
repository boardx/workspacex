-- A review belongs to a single fixed pin. Replacing the active pin leaves its review history.
CREATE TABLE IF NOT EXISTS project_delivery_reviews (
  pin_id text PRIMARY KEY REFERENCES project_delivery_pins(id) ON DELETE CASCADE,
  org_id text NOT NULL,
  reviewer_id text NOT NULL,
  requested_by text NOT NULL CHECK (requested_by <> reviewer_id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decision text CHECK (decision IN ('accepted', 'changes_requested')),
  note text CHECK (length(note) BETWEEN 1 AND 2000),
  decided_at timestamptz,
  CHECK ((decision IS NULL) = (decided_at IS NULL)),
  CHECK (decision IS DISTINCT FROM 'changes_requested' OR note IS NOT NULL)
);

ALTER TABLE project_delivery_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_delivery_reviews FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_delivery_reviews_tenant ON project_delivery_reviews;
CREATE POLICY project_delivery_reviews_tenant ON project_delivery_reviews
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));

GRANT SELECT, INSERT ON project_delivery_reviews TO app_rw;
GRANT UPDATE (decision, note, decided_at) ON project_delivery_reviews TO app_rw;
