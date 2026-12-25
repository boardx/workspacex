-- One current state per deployment, monitored service and configured destination.
-- The digest identifies a channel across restarts without storing the email address.
CREATE TABLE IF NOT EXISTS service_alert_states (
  origin text NOT NULL,
  service text NOT NULL,
  recipient_hash text NOT NULL,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (origin, service, recipient_hash)
);
COMMENT ON TABLE service_alert_states IS
  'kernel-no-tenant-data: Deployment health timestamps and mail delivery leases, with no tenant content or recipient addresses.';
REVOKE ALL ON service_alert_states FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON service_alert_states TO app_rw;
