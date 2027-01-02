/*
 * PB10（issue #8947，UC-PB-02 / I-PB-9）—— 分开暂停个人记忆、忘掉单条、删除原件与撤回项目分享。
 *
 * 本迁移落地四项数据库级保证：
 *   1. `kg_personal_memory_settings`（按 org_id × user_id 独立生效）：
 *      本人可随时开启/关闭「暂停个人记忆读写」（RLS 仅限本人）。
 *   2. 暂停期间零读零写：
 *      - 读侧：在 `claims` 与 `ontology_objects` 上增加 `FOR SELECT` 的 `RESTRICTIVE` 策略，
 *        当 `kg_is_personal_memory_paused(org_id, user_id)` 为真、且非表属主、且未显式声明
 *        `kg.allow_paused_personal_read = '1'`（仅 `/brain` 与来源面板显式浏览时声明）时，
 *        召回与简报查询对本人 `personal` 空间及本人个人私聊会话记忆返回 0 行（`object_embeddings`
 *        跟随 `object_embeddings_target_visible` 自动同步返回 0 行）；
 *      - 写侧：`kg_enqueue_extraction`、`kg_extraction_requeue_thread` 与 `kg_auto_copy_candidates`
 *        在目标用户处于暂停态时，不将个人私聊消息排入抽取队列、不自动复制任何条目进入个人空间。
 *   3. `kg_forget_personal_claim(jsonb)`：
 *      支持直接忘掉任意本人个人空间活条目（含手动创建或原对话已删的无来源条目），写入
 *      `revocation_reason = 'user_forgotten'`，同步失效本人私聊来源条目与同依据副本，清理向量并返回
 *      受影响的私聊来源列表与已级联撤回的项目共享副本项目列表。
 *   4. 遗忘墓碑防复活（`kg_prevent_forgotten_resurrection` + `kg_cleanup_revoked_claim_embeddings`）：
 *      已被用户忘掉/撤回（`revocation_reason IN ('user_forgotten', 'user_forgot', 'user_revoked', 'user_citation_wrong')`）
 *      的说法，在重新索引（`reindex`）、流水线版本升级重抽或向量重建时，模型/系统产出的同依据候选在落表前即转墓碑态，
 *      且任何失效结论立即清除 `object_embeddings` 向量，杜绝新会话、重启或重索引复活。
 */

-- ─────────────────────────────── 1. 个人记忆暂停设置表（本人私有） ───────────────────────────────
CREATE TABLE IF NOT EXISTS kg_personal_memory_settings (
  org_id     text NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id    text NOT NULL,
  paused     boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

ALTER TABLE kg_personal_memory_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_personal_memory_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kg_personal_memory_settings_own ON kg_personal_memory_settings;
CREATE POLICY kg_personal_memory_settings_own ON kg_personal_memory_settings
  USING (org_id = current_setting('app.current_org', true) AND user_id = current_setting('app.current_user_id', true))
  WITH CHECK (org_id = current_setting('app.current_org', true) AND user_id = current_setting('app.current_user_id', true));

REVOKE ALL ON kg_personal_memory_settings FROM app_rw;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    GRANT SELECT, INSERT, UPDATE ON kg_personal_memory_settings TO app_rw;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION kg_is_personal_memory_paused(p_org text, p_user text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT s.paused FROM public.kg_personal_memory_settings s WHERE s.org_id = p_org AND s.user_id = p_user),
    false
  )
$$;

CREATE OR REPLACE FUNCTION kg_get_personal_memory_paused() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org  text := nullif(current_setting('app.current_org', true), '');
  v_user text := nullif(current_setting('app.current_user_id', true), '');
BEGIN
  IF v_org IS NULL OR v_user IS NULL THEN RETURN false; END IF;
  RETURN public.kg_is_personal_memory_paused(v_org, v_user);
END
$$;

CREATE OR REPLACE FUNCTION kg_set_personal_memory_paused(p_paused boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org  text := nullif(current_setting('app.current_org', true), '');
  v_user text := nullif(current_setting('app.current_user_id', true), '');
  v_out  boolean;
BEGIN
  IF v_org IS NULL THEN RAISE EXCEPTION 'KG_NO_TENANT' USING ERRCODE = '42501'; END IF;
  IF v_user IS NULL THEN RAISE EXCEPTION 'KG_ACTOR_NOT_HUMAN' USING ERRCODE = '42501'; END IF;
  IF NOT public.kernel_org_is_writable(v_org) THEN
    RAISE EXCEPTION 'KG_ORG_FROZEN: organization % is read-only', v_org USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.kg_personal_memory_settings (org_id, user_id, paused, updated_at)
  VALUES (v_org, v_user, coalesce(p_paused, false), now())
  ON CONFLICT (org_id, user_id) DO UPDATE
    SET paused = EXCLUDED.paused, updated_at = EXCLUDED.updated_at
  RETURNING paused INTO v_out;
  RETURN v_out;
END
$$;

-- ─────────────────────────────── 2. 暂停期间读侧隔离（召回/简报零读取，/brain 显式浏览放行） ───────────────────────────────
DROP POLICY IF EXISTS claims_personal_pause ON claims;
CREATE POLICY claims_personal_pause ON claims AS RESTRICTIVE FOR SELECT
  USING (
    (SELECT public.kg_is_table_owner())
    OR current_setting('kg.allow_paused_personal_read', true) = '1'
    OR (
      (scope_kind IS DISTINCT FROM 'personal' OR NOT public.kg_is_personal_memory_paused(org_id, scope_id))
      AND (
        scope_kind IS DISTINCT FROM 'chat_session'
        OR NOT EXISTS (
          SELECT 1 FROM public.chat_threads t
           WHERE t.org_id = claims.org_id AND t.id = claims.scope_id
             AND t.project_id IS NULL
             AND t.created_by = current_setting('app.current_user_id', true)
             AND public.kg_is_personal_memory_paused(t.org_id, t.created_by)
        )
      )
    )
  );

DROP POLICY IF EXISTS ontology_objects_personal_pause ON ontology_objects;
CREATE POLICY ontology_objects_personal_pause ON ontology_objects AS RESTRICTIVE FOR SELECT
  USING (
    (SELECT public.kg_is_table_owner())
    OR current_setting('kg.allow_paused_personal_read', true) = '1'
    OR (
      (scope_kind IS DISTINCT FROM 'personal' OR NOT public.kg_is_personal_memory_paused(org_id, scope_id))
      AND (
        scope_kind IS DISTINCT FROM 'chat_session'
        OR NOT EXISTS (
          SELECT 1 FROM public.chat_threads t
           WHERE t.org_id = ontology_objects.org_id AND t.id = ontology_objects.scope_id
             AND t.project_id IS NULL
             AND t.created_by = current_setting('app.current_user_id', true)
             AND public.kg_is_personal_memory_paused(t.org_id, t.created_by)
        )
      )
    )
  );

-- ─────────────────────────────── 3. 暂停期间写侧门控（不排队个人私聊抽取、不自动复制进个人空间） ───────────────────────────────
CREATE OR REPLACE FUNCTION kg_enqueue_extraction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project_id text;
  v_owner      text;
BEGIN
  IF NEW.raw_transcript OR NEW.body ~ '^[\s ​　﻿]*$' THEN RETURN NULL; END IF;
  IF NEW.visibility_scope IS NOT NULL THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.kg_extraction_state WHERE enabled) THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.kg_org_extraction_settings WHERE org_id = NEW.org_id AND NOT enabled) THEN RETURN NULL; END IF;
  -- PB10：个人对话所属用户若暂停了个人记忆，暂停期间的新消息不排入自动抽取队列。
  SELECT t.project_id, t.created_by INTO v_project_id, v_owner
    FROM public.chat_threads t WHERE t.org_id = NEW.org_id AND t.id = NEW.thread_id;
  IF v_project_id IS NULL AND v_owner IS NOT NULL AND public.kg_is_personal_memory_paused(NEW.org_id, v_owner) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.kg_extraction_queue (message_id, org_id, thread_id)
  VALUES (NEW.id, NEW.org_id, NEW.thread_id)
  ON CONFLICT (message_id) DO NOTHING;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION kg_extraction_requeue_thread(p_thread text, p_source_refs text[], p_lease_seconds integer, p_max_attempts integer)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org        text := nullif(current_setting('app.current_org', true), '');
  v_project_id text;
  v_owner      text;
  v_n          integer;
BEGIN
  IF v_org IS NULL THEN RAISE EXCEPTION 'kg_extraction_requeue_thread: no tenant' USING ERRCODE = '42501'; END IF;
  IF p_max_attempts IS NULL OR p_max_attempts < 1 THEN
    RAISE EXCEPTION 'kg_extraction_requeue_thread: max attempts %', p_max_attempts USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.kg_extraction_state WHERE enabled) THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.kg_org_extraction_settings WHERE org_id = v_org AND NOT enabled) THEN RETURN 0; END IF;
  SELECT t.project_id, t.created_by INTO v_project_id, v_owner
    FROM public.chat_threads t WHERE t.org_id = v_org AND t.id = p_thread;
  IF v_project_id IS NULL AND v_owner IS NOT NULL AND public.kg_is_personal_memory_paused(v_org, v_owner) THEN
    RETURN 0;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('kg_requeue:' || v_org || ':' || p_thread));
  IF EXISTS (
    SELECT 1 FROM public.kg_extraction_queue q
     WHERE q.org_id = v_org AND q.thread_id = p_thread
       AND (q.attempts < p_max_attempts OR (q.locked_at IS NOT NULL AND q.locked_at >= now() - make_interval(secs => p_lease_seconds)))
  ) THEN
    RETURN -1;
  END IF;
  INSERT INTO public.kg_extraction_queue (message_id, org_id, thread_id)
  SELECT m.id, m.org_id, m.thread_id FROM public.chat_messages m
   WHERE m.org_id = v_org AND m.thread_id = p_thread
     AND NOT m.raw_transcript AND m.visibility_scope IS NULL
     AND m.body !~ '^[\s ​　﻿]*$'
     AND (p_source_refs IS NULL OR m.id = ANY (p_source_refs))
  ON CONFLICT (message_id) DO UPDATE
    SET attempts = 0, last_error = NULL, locked_at = NULL, next_attempt_at = now(), enqueued_at = now();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END
$$;

CREATE OR REPLACE FUNCTION kg_auto_copy_candidates(p_thread text, p_message text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org    text := current_setting('app.current_org', true);
  v_caller text := nullif(current_setting('app.current_user_id', true), '');
  v_author text;
BEGIN
  IF v_org IS NULL OR v_org = '' THEN RAISE EXCEPTION 'KG_NO_TENANT' USING ERRCODE = '42501'; END IF;
  v_author := public.kg_auto_copy_author(v_org, p_thread, p_message);
  IF v_author IS NULL
     OR (v_caller IS NOT NULL AND v_caller <> v_author)
     OR NOT public.kg_scope_enabled('personal')
     OR public.kg_is_personal_memory_paused(v_org, v_author) THEN
    RETURN jsonb_build_object('author', NULL, 'fresh', '[]'::jsonb, 'personal', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object(
    'author', v_author,
    'fresh', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.claim_kind, 'statement', c.statement) ORDER BY c.created_at, c.id), '[]'::jsonb)
                FROM public.claims c
               WHERE c.org_id = v_org AND c.scope_kind = 'chat_session' AND c.scope_id = p_thread
                 AND c.created_by = 'model' AND c.status = 'proposed' AND c.revoked_at IS NULL
                 AND EXISTS (SELECT 1 FROM public.claim_message_evidence e
                              WHERE e.org_id = v_org AND e.claim_id = c.id AND e.message_id = p_message AND e.stance = 'supporting')
                 AND public.kg_auto_copy_eligible(v_org, c.id, v_author)
                 AND NOT EXISTS (SELECT 1 FROM public.ontology_edges d JOIN public.claims p ON p.id = d.src_id AND p.org_id = d.org_id
                                  WHERE d.org_id = v_org AND d.relation = 'derived_from' AND d.src_kind = 'claim'
                                    AND d.dst_kind = 'claim' AND d.dst_id = c.id
                                    AND p.scope_kind = 'personal' AND p.scope_id = v_author)),
    'personal', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'statement', c.statement) ORDER BY c.created_at, c.id), '[]'::jsonb)
                   FROM public.claims c
                  WHERE c.org_id = v_org AND c.scope_kind = 'personal' AND c.scope_id = v_author
                    AND c.revoked_at IS NULL AND c.status <> 'superseded'));
END
$$;

-- ─────────────────────────────── 4. 直接忘掉个人记忆 + 遗忘墓碑防重索引复活 ───────────────────────────────
CREATE OR REPLACE FUNCTION kg_forget_personal_claim(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org             text := nullif(current_setting('app.current_org', true), '');
  v_user            text := nullif(current_setting('app.current_user_id', true), '');
  v_action_id       text := p->>'action_id';
  v_claim_id        text := p->>'claim_id';
  v_target          record;
  v_basis           text;
  v_shared_projects text[];
  v_source_claims   text[];
BEGIN
  IF v_org IS NULL THEN RAISE EXCEPTION 'KG_NO_TENANT' USING ERRCODE = '42501'; END IF;
  IF v_user IS NULL THEN RAISE EXCEPTION 'KG_ACTOR_NOT_HUMAN' USING ERRCODE = '42501'; END IF;
  IF NOT public.kernel_org_is_writable(v_org) THEN
    RAISE EXCEPTION 'KG_ORG_FROZEN: organization % is read-only', v_org USING ERRCODE = '42501';
  END IF;
  IF NOT public.kg_scope_enabled('personal') THEN
    RAISE EXCEPTION 'KG_SCOPE_NOT_ENABLED: personal' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('kg_scope:' || v_org || '|personal|' || v_user));
  SELECT * INTO v_target FROM public.claims c
   WHERE c.org_id = v_org AND c.id = v_claim_id AND c.scope_kind = 'personal' AND c.scope_id = v_user
     AND c.revoked_at IS NULL AND c.status <> 'superseded'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'KG_CLAIM_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  v_basis := public.kg_claim_basis(v_target.statement);

  -- 记录将被 kg_cascade_personal_share 级联撤回的项目共享副本所在项目
  SELECT coalesce(array_agg(DISTINCT pc.scope_id ORDER BY pc.scope_id), '{}'::text[])
    INTO v_shared_projects
    FROM public.ontology_edges d
    JOIN public.claims pc ON pc.id = d.src_id AND pc.org_id = d.org_id
   WHERE d.org_id = v_org AND d.src_kind = 'claim' AND d.dst_kind = 'claim' AND d.dst_id = v_claim_id
     AND d.relation = 'derived_from' AND pc.scope_kind = 'project'
     AND pc.revoked_at IS NULL AND pc.status <> 'superseded';

  -- 查找本人私聊线程（project_id IS NULL AND created_by = v_user）里支撑该个人记忆或同依据的活会话记忆
  SELECT coalesce(array_agg(DISTINCT src.id ORDER BY src.id), '{}'::text[])
    INTO v_source_claims
    FROM public.claims src
    JOIN public.chat_threads t ON t.org_id = src.org_id AND t.id = src.scope_id
   WHERE src.org_id = v_org AND src.scope_kind = 'chat_session'
     AND src.revoked_at IS NULL AND src.status <> 'superseded'
     AND t.project_id IS NULL AND t.created_by = v_user
     AND (
       public.kg_claim_basis(src.statement) = v_basis
       OR EXISTS (
         SELECT 1 FROM public.ontology_edges d
          WHERE d.org_id = v_org AND d.src_kind = 'claim' AND d.src_id = v_claim_id
            AND d.dst_kind = 'claim' AND d.dst_id = src.id AND d.relation = 'derived_from'
       )
     );

  -- 1. 失效本人个人空间条目（含同依据重复项），触发 F07 边级联与 S10 项目共享副本级联
  UPDATE public.claims
     SET status = 'superseded', revoked_at = now(), revocation_reason = 'user_forgotten', updated_at = now()
   WHERE org_id = v_org AND scope_kind = 'personal' AND scope_id = v_user
     AND revoked_at IS NULL AND status <> 'superseded'
     AND (id = v_claim_id OR public.kg_claim_basis(statement) = v_basis);

  -- 2. 同步失效本人私聊来源条目（不触碰任何多人项目线程）
  IF array_length(v_source_claims, 1) IS NOT NULL THEN
    UPDATE public.claims
       SET status = 'superseded', revoked_at = now(), revocation_reason = 'user_forgotten', updated_at = now()
     WHERE org_id = v_org AND id = ANY(v_source_claims);
  END IF;

  -- 3. 清理向量与待嵌入队列，确保向量检索与重建不残留
  DELETE FROM public.object_embeddings
   WHERE org_id = v_org AND target_kind = 'claim'
     AND (target_id = v_claim_id OR target_id = ANY(v_source_claims));
  DELETE FROM public.kg_embedding_outbox
   WHERE org_id = v_org AND target_kind = 'claim'
     AND (target_id = v_claim_id OR target_id = ANY(v_source_claims));

  INSERT INTO public.ontology_actions (id, org_id, scope_kind, scope_id, actor_kind, actor_id, action_type, payload, outcome)
  VALUES (
    v_action_id, v_org, 'personal', v_user, 'human', v_user, 'forgetPersonalClaim',
    jsonb_build_object(
      'claim_id', v_claim_id,
      'revoked_source_claim_ids', to_jsonb(v_source_claims),
      'revoked_shared_project_ids', to_jsonb(v_shared_projects)
    ),
    'accepted'
  );

  RETURN jsonb_build_object(
    'claim_id', v_claim_id,
    'revoked_source_claim_ids', to_jsonb(v_source_claims),
    'revoked_shared_project_ids', to_jsonb(v_shared_projects)
  );
END
$$;

CREATE OR REPLACE FUNCTION kg_prevent_forgotten_resurrection() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_owner text;
  v_basis text;
BEGIN
  -- 仅拦截非人类（model / import）自动产出的新活候选；本人显式手动重新输入（created_by = 'human'）允许记入。
  IF NEW.created_by = 'human' OR NEW.revoked_at IS NOT NULL OR NEW.scope_kind NOT IN ('chat_session', 'personal') THEN
    RETURN NEW;
  END IF;

  v_basis := public.kg_claim_basis(NEW.statement);
  IF NEW.scope_kind = 'personal' THEN
    v_owner := NEW.scope_id;
  ELSE
    SELECT t.created_by INTO v_owner
      FROM public.chat_threads t
     WHERE t.org_id = NEW.org_id AND t.id = NEW.scope_id AND t.project_id IS NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.claims f
     WHERE f.org_id = NEW.org_id
       AND f.revoked_at IS NOT NULL
       AND f.revocation_reason IN ('user_forgotten', 'user_forgot', 'user_revoked', 'user_citation_wrong')
       AND public.kg_claim_basis(f.statement) = v_basis
       AND (
         (f.scope_kind = NEW.scope_kind AND f.scope_id = NEW.scope_id)
         OR (
           v_owner IS NOT NULL
           AND (
             (f.scope_kind = 'personal' AND f.scope_id = v_owner)
             OR (
               f.scope_kind = 'chat_session'
               AND EXISTS (
                 SELECT 1 FROM public.chat_threads tf
                  WHERE tf.org_id = f.org_id AND tf.id = f.scope_id
                    AND tf.project_id IS NULL AND tf.created_by = v_owner
               )
             )
           )
         )
       )
  ) THEN
    NEW.status := 'superseded';
    NEW.revoked_at := now();
    NEW.revocation_reason := 'user_forgotten';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS kg_claims_prevent_forgotten_resurrection ON claims;
CREATE TRIGGER kg_claims_prevent_forgotten_resurrection
  BEFORE INSERT ON claims
  FOR EACH ROW EXECUTE FUNCTION kg_prevent_forgotten_resurrection();

CREATE OR REPLACE FUNCTION kg_cleanup_revoked_claim_embeddings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.revoked_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.revoked_at IS NULL) THEN
    DELETE FROM public.object_embeddings
     WHERE org_id = NEW.org_id AND target_kind = 'claim' AND target_id = NEW.id;
    DELETE FROM public.kg_embedding_outbox
     WHERE org_id = NEW.org_id AND target_kind = 'claim' AND target_id = NEW.id;
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS kg_claims_cleanup_revoked_embeddings ON claims;
CREATE TRIGGER kg_claims_cleanup_revoked_embeddings
  AFTER INSERT OR UPDATE OF revoked_at ON claims
  FOR EACH ROW EXECUTE FUNCTION kg_cleanup_revoked_claim_embeddings();

REVOKE ALL ON FUNCTION
  kg_is_personal_memory_paused(text, text),
  kg_get_personal_memory_paused(),
  kg_set_personal_memory_paused(boolean),
  kg_forget_personal_claim(jsonb),
  kg_auto_copy_candidates(text, text)
FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    GRANT EXECUTE ON FUNCTION
      kg_is_personal_memory_paused(text, text),
      kg_get_personal_memory_paused(),
      kg_set_personal_memory_paused(boolean),
      kg_forget_personal_claim(jsonb),
      kg_auto_copy_candidates(text, text)
    TO app_rw;
  END IF;
END
$$;

SELECT kernel_apply_org_freeze_policies();
