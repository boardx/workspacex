-- Only the platform operator API may manage the destinations, per deployment.
CREATE TABLE IF NOT EXISTS service_alert_settings (
  origin text PRIMARY KEY,
  recipients text[] NOT NULL CHECK (cardinality(recipients) <= 10),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE service_alert_settings IS
  'kernel-no-tenant-data: Deployment operator notification settings, separate from organization preferences.';
REVOKE ALL ON service_alert_settings FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON service_alert_settings TO app_rw;
