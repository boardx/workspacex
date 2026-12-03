-- #7304: container recency, not the activity of child resources. Keep the I-P33
-- projects column set unchanged. No side row means no trustworthy legacy timestamp.
CREATE TABLE IF NOT EXISTS project_list_recency (
  project_id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL,
  FOREIGN KEY (project_id, org_id) REFERENCES projects (id, org_id) ON DELETE CASCADE
);

ALTER TABLE project_list_recency ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_list_recency FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_list_recency_tenant ON project_list_recency;
CREATE POLICY project_list_recency_tenant ON project_list_recency
  USING (org_id = current_setting('app.current_org', true))
  WITH CHECK (org_id = current_setting('app.current_org', true));
GRANT SELECT, INSERT, UPDATE ON project_list_recency TO app_rw;
SELECT kernel_apply_org_freeze_policies();

-- ## 为什么回填要绕开 organizations 的租户 RLS
--
-- `organizations` 本身带 FORCE RLS（0003 的 `organizations_tenant` 策略：
-- `id = current_setting('app.current_org', true)`）。迁移身份不是超级用户、也没有
-- BYPASSRLS 时，**没有租户上下文就读不到任何组织**——于是「列出所有组织再逐个回填」
-- 这种写法会安静地枚举到零个组织，回填什么都不做，而迁移照常成功。
--
-- 这个洞的表现最坏：迁移不报错、旧项目没有排序时间、于是所有项目仍是 id 序，
-- 直到某个项目被单独改过才排到前面——看起来像功能没生效，而不是像迁移失败。
--
-- ⚠ **不能用 SECURITY DEFINER 解决**：0003 给 `organizations` 同时 `ENABLE` 与
-- `FORCE ROW LEVEL SECURITY`，FORCE 也约束表属主，所以 definer 函数的执行身份（属主）
-- 自己同样被 `organizations_tenant` 挡住——实测仍枚举到零行。
--
-- 本仓库已有的解法是**把属主例外写进策略**：`20260924180000_kg_f02` 的
-- `kg_is_table_owner()` + `*_personal_owner` 策略，注释逐字写着「FORCE RLS 对它生效，
-- 所以这个例外必须写在策略里，不能指望『属主绕过 RLS』」。本迁移沿用同一形状，
-- 但用 **PERMISSIVE** 而不是那里用的 RESTRICTIVE：策略之间 PERMISSIVE 是 OR、
-- RESTRICTIVE 是 AND，放宽看全部组织只能靠 OR（RESTRICTIVE 会收紧成零行）。
-- 条件是 `(SELECT ...)` 标量子查询 ⇒ 每条语句只算一次（InitPlan），不是每行。
--
-- 隔离没被削弱：例外只对**表属主角色**成立，`app_rw` 不是属主角色的成员，仍受
-- `organizations_tenant` 约束（回归用例里两个租户上下文各只见自己一行）。
CREATE OR REPLACE FUNCTION kernel_is_table_owner_of(target regclass) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
-- 'USAGE'（继承了属主权限）而不是 'MEMBER'：见 kg_is_table_owner 的同一条理由。
AS $$ SELECT pg_has_role(current_user, c.relowner, 'USAGE')
         FROM pg_catalog.pg_class c WHERE c.oid = target $$;

REVOKE ALL ON FUNCTION kernel_is_table_owner_of(regclass) FROM PUBLIC;
-- ⚠ 必须给 app_rw：策略表达式是**以查询者身份**求值的，运行时身份读 organizations 时
-- 会调用这个函数。漏了这条 GRANT，app_rw 的每一次组织查询都是 `permission denied for
-- function`——比 RLS 更糟，那是整条读路径挂掉，而不是多看见几行。
-- 它只回一个 boolean，不泄露任何行内容；app_rw 不是属主角色的成员，所以恒为 false。
GRANT EXECUTE ON FUNCTION kernel_is_table_owner_of(regclass) TO app_rw;

DROP POLICY IF EXISTS organizations_owner ON organizations;
CREATE POLICY organizations_owner ON organizations AS PERMISSIVE FOR SELECT
  USING ((SELECT kernel_is_table_owner_of('public.organizations'::regclass)));

-- 回填本身在**每个租户上下文**里执行：project_creation_requests 与
-- project_list_recency 都是租户表，切到该组织才写得进去。已停用组织跳过
-- （0014 的写冻结）。
DO $$
DECLARE
  tenant_id text;
  previous_tenant text := current_setting('app.current_org', true);
BEGIN
  FOR tenant_id IN SELECT o.id FROM organizations o WHERE o.status = 'active' LOOP
    PERFORM set_config('app.current_org', tenant_id, true);
    INSERT INTO project_list_recency (project_id, org_id, updated_at)
    SELECT project_id, org_id, min(created_at)
      FROM project_creation_requests
     WHERE org_id = tenant_id
     GROUP BY project_id, org_id
    ON CONFLICT (project_id) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.current_org', coalesce(previous_tenant, ''), true);
END $$;

CREATE OR REPLACE FUNCTION project_touch_container_recency() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD.name, OLD.status, OLD.kind) IS NOT DISTINCT FROM (NEW.name, NEW.status, NEW.kind) THEN
      RETURN NULL;
    END IF;
  END IF;
  INSERT INTO project_list_recency (project_id, org_id, updated_at)
  VALUES (NEW.id, NEW.org_id, clock_timestamp())
  ON CONFLICT (project_id) DO UPDATE SET updated_at = EXCLUDED.updated_at;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS projects_touch_container_recency ON projects;
CREATE TRIGGER projects_touch_container_recency
  AFTER INSERT OR UPDATE OF name, status, kind ON projects
  FOR EACH ROW EXECUTE FUNCTION project_touch_container_recency();
