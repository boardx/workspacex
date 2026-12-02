-- Source revocation is monotonic and independent of later consent grants. Original chat bodies remain intact.
CREATE TABLE IF NOT EXISTS aidt_chat_privacy (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  thread_id text NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  entity_id text NOT NULL,
  epoch integer NOT NULL DEFAULT 0 CHECK(epoch >= 0),
  revoked_before timestamptz,
  PRIMARY KEY(org_id,thread_id),
  UNIQUE(org_id,project_id,entity_id)
);
ALTER TABLE aidt_chat_privacy ENABLE ROW LEVEL SECURITY;
ALTER TABLE aidt_chat_privacy FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS aidt_chat_privacy_tenant ON aidt_chat_privacy;
CREATE POLICY aidt_chat_privacy_tenant ON aidt_chat_privacy
  USING(org_id=current_setting('app.current_org',true))
  WITH CHECK(org_id=current_setting('app.current_org',true));
REVOKE ALL ON aidt_chat_privacy FROM app_rw;
GRANT SELECT,INSERT,UPDATE ON aidt_chat_privacy TO app_rw;
SELECT kernel_apply_org_freeze_policies();
