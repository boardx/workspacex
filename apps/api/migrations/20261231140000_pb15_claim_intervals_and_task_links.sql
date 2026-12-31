/*
 * PB15（issue #8965，M2 · P0，D-PB-03 = Option A）—— 承诺持续时段列扩展与本人私有承诺—任务弱引用表。
 *
 * 设计与安全不变量：
 *   1. 在 `claims` 表扩展可空列 `event_start_at timestamptz`、`event_end_at timestamptz`，加
 *      `claims_event_interval_chk` 约束（要么均为空，要么同时有值且 `event_start_at < event_end_at`），
 *      与单点截止时刻 `due_at` 严格分离（修复 GAP-PB04-04）。
 *   2. 同步更新 `kg_copy_inherits_time` 与 `kg_revise_inherits_time`，使 `derived_from` 副本与改写后的新行
 *      在未显式指定新时段时自动继承原结论时段。
 *   3. 新增 `SECURITY DEFINER` 函数 `kg_set_claim_event_interval(jsonb)`：遵循 F03 `kg_scoped_write_guard`
 *      唯一写入口纪律，校验租户可写、已登录人类身份与结论可编辑权，记录 `ontology_actions` 审计行，且**绝不**
 *      创建或修改 `tasks` 表（I-PB-4「改期不生成新任务」）。
 *   4. 新增本人私有 RLS 表 `kg_personal_commitment_task_links`：只存 `(org_id, user_id, claim_id) -> (project_id, task_id)`
 *      弱引用，**不复制任务状态列**（任务状态唯一从 `tasks` 经 `listVisibleWithin` 实时读取，I-PB-4）；
 *      启用 `FORCE ROW LEVEL SECURITY` 与 `kernel_apply_org_freeze_policies()`。
 */

-- ─────────────────────────────── ① claims 持续时间区间列 ───────────────────────────────
ALTER TABLE claims ADD COLUMN IF NOT EXISTS event_start_at timestamptz;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS event_end_at   timestamptz;

ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_event_interval_chk;
ALTER TABLE claims ADD CONSTRAINT claims_event_interval_chk
  CHECK (
    (event_start_at IS NULL AND event_end_at IS NULL)
    OR (event_start_at IS NOT NULL AND event_end_at IS NOT NULL AND event_start_at < event_end_at)
  );

-- ─────────────────────────────── ② 副本与改写继承持续时段 ───────────────────────────────
CREATE OR REPLACE FUNCTION kg_copy_inherits_time() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ontology_edges d
              WHERE d.org_id = NEW.org_id AND d.src_kind = 'claim' AND d.src_id = NEW.src_id AND d.relation = 'derived_from'
                AND d.dst_kind = 'claim' AND d.id <> NEW.id AND d.status = 'active') THEN
    RETURN NEW;
  END IF;
  UPDATE claims p
     SET valid_from = CASE WHEN p.valid_to IS NULL AND s.valid_to IS NOT NULL THEN s.valid_from ELSE p.valid_from END,
         valid_to = coalesce(p.valid_to, s.valid_to),
         due_at = coalesce(p.due_at, s.due_at),
         event_start_at = CASE WHEN p.event_start_at IS NULL AND p.event_end_at IS NULL THEN s.event_start_at ELSE p.event_start_at END,
         event_end_at   = CASE WHEN p.event_start_at IS NULL AND p.event_end_at IS NULL THEN s.event_end_at   ELSE p.event_end_at   END,
         todo_state = CASE WHEN p.claim_kind = 'todo' AND s.claim_kind = 'todo' THEN coalesce(s.todo_state, p.todo_state) ELSE p.todo_state END,
         updated_at = now()
    FROM claims s
   WHERE p.org_id = NEW.org_id AND p.id = NEW.src_id AND s.org_id = NEW.org_id AND s.id = NEW.dst_id
     AND ((p.valid_to IS NULL AND s.valid_to IS NOT NULL)
          OR (p.due_at IS NULL AND s.due_at IS NOT NULL)
          OR (p.event_start_at IS NULL AND p.event_end_at IS NULL AND s.event_start_at IS NOT NULL AND s.event_end_at IS NOT NULL)
          OR (p.claim_kind = 'todo' AND s.claim_kind = 'todo' AND p.todo_state IS DISTINCT FROM s.todo_state));
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION kg_revise_inherits_time() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_old record;
BEGIN
  IF NEW.supersedes_claim_id IS NULL
     OR NEW.valid_to IS NOT NULL
     OR NEW.due_at IS NOT NULL
     OR NEW.event_start_at IS NOT NULL
     OR NEW.event_end_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.claim_kind, c.valid_from, c.valid_to, c.due_at, c.event_start_at, c.event_end_at, c.todo_state INTO v_old
    FROM claims c WHERE c.org_id = NEW.org_id AND c.id = NEW.supersedes_claim_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF v_old.valid_to IS NOT NULL THEN
    NEW.valid_from := v_old.valid_from;
    NEW.valid_to := v_old.valid_to;
  END IF;
  NEW.due_at := v_old.due_at;
  NEW.event_start_at := v_old.event_start_at;
  NEW.event_end_at := v_old.event_end_at;
  IF NEW.claim_kind = 'todo' AND v_old.claim_kind = 'todo' AND NEW.todo_state IS NULL THEN
    NEW.todo_state := v_old.todo_state;
  END IF;
  RETURN NEW;
END;
$$;

-- ─────────────────────────────── ③ 设置/改期结论持续时段（人的动作，零任务副作用） ───────────────────────────────
CREATE OR REPLACE FUNCTION kg_set_claim_event_interval(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org      text := current_setting('app.current_org', true);
  v_user     text := current_setting('app.current_user_id', true);
  v_id       text := p->>'action_id';
  v_start    timestamptz;
  v_end      timestamptz;
  v_has_due  boolean := (p ? 'due_at');
  v_due      timestamptz;
  v_claim    record;
  v_editable boolean := false;
  v_final_due timestamptz;
BEGIN
  IF v_org IS NULL OR v_org = '' THEN
    RAISE EXCEPTION 'KG_NO_TENANT' USING ERRCODE = '42501';
  END IF;
  IF NOT public.kernel_org_is_writable(v_org) THEN
    RAISE EXCEPTION 'KG_ORG_FROZEN: organization % is read-only', v_org USING ERRCODE = '42501';
  END IF;
  IF v_user IS NULL OR v_user = '' THEN
    RAISE EXCEPTION 'KG_ACTOR_NOT_HUMAN: no signed-in user' USING ERRCODE = '42501';
  END IF;

  IF p->>'event_start_at' IS NOT NULL THEN
    v_start := (p->>'event_start_at')::timestamptz;
  END IF;
  IF p->>'event_end_at' IS NOT NULL THEN
    v_end := (p->>'event_end_at')::timestamptz;
  END IF;
  IF NOT ((v_start IS NULL AND v_end IS NULL) OR (v_start IS NOT NULL AND v_end IS NOT NULL AND v_start < v_end)) THEN
    RAISE EXCEPTION 'KG_INVALID_REQUEST: invalid event interval' USING ERRCODE = '22023';
  END IF;
  IF v_has_due AND p->>'due_at' IS NOT NULL THEN
    v_due := (p->>'due_at')::timestamptz;
  END IF;

  SELECT * INTO v_claim FROM claims c WHERE c.org_id = v_org AND c.id = p->>'claim_id';
  IF NOT FOUND
     OR v_claim.claim_kind NOT IN ('todo', 'decision')
     OR v_claim.revoked_at IS NOT NULL
     OR v_claim.status = 'superseded' THEN
    RAISE EXCEPTION 'KG_CLAIM_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  IF v_claim.scope_kind = 'personal' AND v_claim.scope_id = v_user THEN
    v_editable := true;
  ELSIF v_claim.scope_kind = 'chat_session' THEN
    v_editable := EXISTS (
      SELECT 1 FROM chat_threads t
       WHERE t.org_id = v_org AND t.id = v_claim.scope_id AND NOT t.archived
         AND (
           t.created_by = v_user
           OR (
             t.project_id IS NOT NULL AND t.visibility_scope = 'plenary'
             AND (
               EXISTS (SELECT 1 FROM project_memberships pm
                        WHERE pm.org_id = v_org AND pm.project_id = t.project_id
                          AND pm.user_id = v_user AND pm.project_role <> 'observer')
               OR EXISTS (SELECT 1 FROM general_project_members gm
                           WHERE gm.org_id = v_org AND gm.project_id = t.project_id
                             AND gm.user_id = v_user AND gm.role <> 'observer')
             )
           )
         )
    );
  ELSIF v_claim.scope_kind = 'project' THEN
    v_editable := (
      EXISTS (SELECT 1 FROM project_memberships pm
               WHERE pm.org_id = v_org AND pm.project_id = v_claim.scope_id
                 AND pm.user_id = v_user AND pm.project_role <> 'observer')
      OR EXISTS (SELECT 1 FROM general_project_members gm
                  WHERE gm.org_id = v_org AND gm.project_id = v_claim.scope_id
                    AND gm.user_id = v_user AND gm.role <> 'observer')
    );
  END IF;

  IF NOT v_editable THEN
    RAISE EXCEPTION 'KG_CLAIM_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('kg_scope:' || v_org || '|' || v_claim.scope_kind || '|' || v_claim.scope_id));
  PERFORM 1 FROM claims c WHERE c.org_id = v_org AND c.id = v_claim.id FOR UPDATE;

  v_final_due := CASE WHEN v_has_due THEN v_due ELSE v_claim.due_at END;

  UPDATE claims
     SET event_start_at = v_start,
         event_end_at   = v_end,
         due_at         = v_final_due,
         updated_at     = now()
   WHERE org_id = v_org AND id = v_claim.id;

  INSERT INTO ontology_actions (id, org_id, scope_kind, scope_id, actor_kind, actor_id, action_type, payload, outcome)
  VALUES (
    v_id,
    v_org,
    v_claim.scope_kind,
    v_claim.scope_id,
    'human',
    v_user,
    'setClaimEventInterval',
    jsonb_build_object(
      'claim_id', v_claim.id,
      'event_start_at', v_start,
      'event_end_at', v_end,
      'due_at', v_final_due,
      'claims', jsonb_build_array(jsonb_build_object('id', v_claim.id))
    ),
    'accepted'
  );

  RETURN jsonb_build_object(
    'claim_id', v_claim.id,
    'event_start_at', v_start,
    'event_end_at', v_end,
    'due_at', v_final_due
  );
END;
$$;

REVOKE ALL ON FUNCTION kg_set_claim_event_interval(jsonb), kg_copy_inherits_time(), kg_revise_inherits_time() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    GRANT EXECUTE ON FUNCTION kg_set_claim_event_interval(jsonb) TO app_rw;
  END IF;
END
$$;

-- ─────────────────────────────── ④ 本人私有承诺—任务弱引用表 ───────────────────────────────
CREATE TABLE IF NOT EXISTS kg_personal_commitment_task_links (
  org_id     text NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id    text NOT NULL,
  claim_id   text NOT NULL REFERENCES claims (id) ON DELETE CASCADE,
  project_id text NOT NULL,
  task_id    text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, claim_id),
  FOREIGN KEY (project_id, org_id) REFERENCES projects (id, org_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS kg_personal_commitment_task_links_user_idx
  ON kg_personal_commitment_task_links (org_id, user_id);

ALTER TABLE kg_personal_commitment_task_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_personal_commitment_task_links FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS kg_personal_commitment_task_links_own ON kg_personal_commitment_task_links;
CREATE POLICY kg_personal_commitment_task_links_own ON kg_personal_commitment_task_links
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
    REVOKE ALL ON kg_personal_commitment_task_links FROM app_rw;
    GRANT SELECT, INSERT, UPDATE, DELETE ON kg_personal_commitment_task_links TO app_rw;
  END IF;
END
$$;

SELECT kernel_apply_org_freeze_policies();
