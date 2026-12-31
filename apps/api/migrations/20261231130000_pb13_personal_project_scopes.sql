/*
 * PB13（issue #8958，M2 · P0，D-PB-02 = Option A）—— 本人跨项目分析的授权项目集合表。
 *
 * 设计边界：
 *   1. 按 `(org_id, user_id, project_id)` 逐项目记录本人显式决策（`selected = true/false`）：
 *      - 「全选当前可读项目」只快照当时可读项目的行；此后新建的项目在表中无行，天然表现为
 *        `selected = false, needsAuthorizationConfirm = true`（「需确认纳入」），满足「新增项目需再授权」。
 *      - 复合外键 `(project_id, org_id) REFERENCES projects (id, org_id) ON DELETE CASCADE` 杜绝跨组织串挂（I-PB-1）。
 *   2. 本人私有 RLS：仅 `org_id = app.current_org AND user_id = app.current_user_id` 可读写，其他成员与管理员均不可见。
 *   3. 接入 F22 `kernel_apply_org_freeze_policies()` 组织冻结策略。
 */

CREATE TABLE IF NOT EXISTS kg_personal_project_scopes (
  org_id     text NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id    text NOT NULL,
  project_id text NOT NULL,
  selected   boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, project_id),
  FOREIGN KEY (project_id, org_id) REFERENCES projects (id, org_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS kg_personal_project_scopes_user_idx
  ON kg_personal_project_scopes (org_id, user_id);

ALTER TABLE kg_personal_project_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_personal_project_scopes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS kg_personal_project_scopes_own ON kg_personal_project_scopes;
CREATE POLICY kg_personal_project_scopes_own ON kg_personal_project_scopes
  USING (
    org_id = current_setting('app.current_org', true)
    AND user_id = current_setting('app.current_user_id', true)
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)
    AND user_id = current_setting('app.current_user_id', true)
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    REVOKE ALL ON kg_personal_project_scopes FROM app_rw;
    GRANT SELECT, INSERT, UPDATE, DELETE ON kg_personal_project_scopes TO app_rw;
  END IF;
END
$$;

SELECT kernel_apply_org_freeze_policies();
