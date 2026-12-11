/**
 * **全部迁移必须能在 PGlite 上从零跑通**——本地版全新安装的第一道关（#3872）。
 *
 * ## 为什么有这道门
 *
 * 2026-09-24 合入的 `20260924230000_kg_f08_graph_recall.sql` 在函数**定义**里引用了
 * `ag_catalog`（Apache AGE 的 schema）。服务器版镜像带 AGE，迁移照常；本地桌面版的 PGlite
 * 没有 AGE，于是从那天起**本地版每一个全新安装都在迁移这一步失败、整个应用起不来**，
 * 用户看到的只有一句 `migration_failed`（migrate-cli 为防泄露凭据故意吞掉了原因）。
 *
 * 同一条功能线的 F01 头注和 ADR-114 决策 5 早就写明了这条原则——「无条件引用 AGE 会让桌面版
 * 整条迁移链断掉」——但**原则没有门**，于是第二个作者照样踩了进去。这正是本仓那条规矩：
 * 没有脚本的规范条目视为未落地。
 *
 * 发现方式：R20 真机往返验证时，干净首次运行直接起不来。全仓此前**没有任何测试**
 * 在 PGlite 上跑过迁移链，CI 里也没有一个车道提到本地版。
 *
 * ## 走产线同一条路径
 *
 * `runMigrations` → `apps/api/src/infrastructure/db/migrate-cli.ts`，就是 `up()` 首次启动
 * 时调用的那一条。不另写一份迁移器：另写的那份会和产线漂移，而漂移正是这类缺陷藏身的地方。
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import pgClient from "pg";
import { PGlite } from "@electric-sql/pglite";
import { DB_NAME, DB_OWNER_ROLE, resolveLocalConfig } from "../src/config";
import { ensureDatabaseExists, startPgliteServer, type PgliteHandle } from "../src/pglite-server";
import { verifyFreshPlatformPresets } from "./shared-platform-presets";
import { runMigrations } from "../src/seeds";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const MIGRATIONS_DIR = join(REPO_ROOT, "apps", "api", "migrations");

/**
 * 找一个空闲端口。⚠ 刻意落在 32768 以下：macOS 的临时端口区从 49152 起、Linux 从 32768 起，
 * 落在那里的端口会被出向连接偷去当源端口（本仓实测过「红但零用例」就是这么来的）。
 */
async function freePort(): Promise<number> {
  for (let i = 0; i < 50; i++) {
    const p = 20000 + Math.floor(Math.random() * 10000);
    const free = await new Promise<boolean>((res) => {
      const s = net.createServer();
      s.once("error", () => res(false));
      s.listen(p, "127.0.0.1", () => s.close(() => res(true)));
    });
    if (free) return p;
  }
  throw new Error("找不到空闲端口");
}

describe("全新安装的数据库", () => {
  it("**全部迁移在 PGlite 上从零跑通**，一条都不少", async () => {
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"));
    expect(files.length, "迁移目录是空的——判据本身坏了").toBeGreaterThan(100);

    const dataDir = mkdtempSync(join(tmpdir(), "wsx-mig-"));
    let pg: PgliteHandle | undefined;
    const lines: string[] = [];
    try {
      const port = await freePort();
      const c = resolveLocalConfig({ repoRoot: REPO_ROOT, dataDir, ports: { postgres: port } });
      await ensureDatabaseExists(join(dataDir, "pgdata"));
      pg = await startPgliteServer({ dataDir: join(dataDir, "pgdata"), port, username: DB_OWNER_ROLE });
      await runMigrations(c, (l) => lines.push(l));
      await verifyFreshPlatformPresets(c);
      // Community/local mode must still create accounts after billing migrations,
      // with the online accounting epoch dormant. Exercise the actual INSERT trigger.
      const client = new pgClient.Client({host:"127.0.0.1",port,user:DB_OWNER_ROLE,password:"local",database:DB_NAME});
      await client.connect();
      try {
        await client.query("BEGIN");
        const userId="pglite-billing-registration-probe";
        await client.query("INSERT INTO credentials(user_id,email,display_name,password_hash) VALUES($1,'billing-probe@local.test','Local billing probe','$2b$12$test-fixture-already-hashed')",[userId]);
        const wallets=await client.query("SELECT count(*)::int AS n FROM credit_wallets WHERE owner_type='user' AND owner_id=$1",[userId]);
        expect(wallets.rows[0].n).toBe(0);
        await client.query("INSERT INTO organizations(id,name,kind,status,model_policy) VALUES('org-platform','Platform','platform','active','any') ON CONFLICT DO NOTHING");
        await client.query("SET LOCAL ROLE app_rw");
        await client.query("SET LOCAL app.current_org='org-platform'");
        const sql = {
          query: async <R>(statement: string, params?: readonly unknown[]) => ({
            rows: (await client.query(statement, params ? [...params] : undefined)).rows as R[],
          }),
        };
        const storage = await import("../../../apps/api/src/infrastructure/ai-catalog/catalog-storage");
        const definitions = [
          { kind: "agent" as const, input: { name: "Catalog probe", description: "Probe", instructions: "Assist with work", modelId: null } },
          { kind: "skill" as const, input: { name: "Catalog probe", stableName: "probe-test", description: "Probe", content: "# Probe" } },
        ];
        for (const definition of definitions) {
          const { kind } = definition;
          const scope = "org-platform";
          const { id } = await storage.catalogWrite(sql, scope, userId, definition);
          const entry = async () => (await storage.catalogEntries(sql, scope, kind, 1, 0, id))[0]!;
          await storage.catalogMarkManaged(sql, kind, id);
          expect((await entry()).orgId).toBeNull();
          await storage.catalogWrite(sql, scope, userId, definition, id);
          const release = await storage.catalogPublish(sql, scope, userId, kind, id);
          await storage.catalogMarkPublished(sql, kind, id, release.versionId, userId);
          const row = await entry();
          expect(row.published).toBe(true);
          expect((await storage.catalogDefinition(sql, scope, row)).input.name).toBe("Catalog probe");
          await storage.catalogDisable(sql, scope, kind, id);
          expect((await entry()).enabled).toBe(false);
        }
        await client.query("ROLLBACK");
      } finally { await client.end(); }

    } catch (e) {
      // migrate-cli 为了不泄露凭据只打一句 migration_failed；在这台只有测试数据的库上，
      // 把能拿到的都打出来，免得下一个人又要自己写探针去找是哪一条。
      throw new Error(`迁移在 PGlite 上失败：${String(e)}\n--- 迁移输出 ---\n${lines.join("\n")}`);
    } finally {
      try { await pg?.stop(); }
      finally { rmSync(dataDir, { recursive: true, force: true }); }
    }
    expect(existsSync(dataDir), "测试创建的数据目录应在停止数据库后删除").toBe(false);
    const applied = lines.find((l) => /applied \d+ migration/.test(l)) ?? "";
    const n = Number(/applied (\d+) migration/.exec(applied)?.[1] ?? "-1");
    expect(n, `应用的迁移数与文件数对不上：${applied}`).toBe(files.length);
  }, 180_000);
});

it("项目排序迁移在 FORCE RLS 下按组织回填，重放不覆盖新更新时间", async () => {
  const db = await PGlite.create();
  try {
    const f = "20261203100000_project_list_recency.sql";
    const sql = readFileSync(join(MIGRATIONS_DIR, f), "utf8");
    await db.exec(`
      CREATE ROLE migration_owner NOBYPASSRLS;
      CREATE ROLE app_rw;
      GRANT CREATE ON SCHEMA public TO migration_owner;
      SET ROLE migration_owner;
      CREATE TABLE organizations (id text PRIMARY KEY, status text NOT NULL);
      CREATE TABLE projects (
        id text PRIMARY KEY, org_id text NOT NULL REFERENCES organizations(id),
        name text NOT NULL, status text NOT NULL, kind text NOT NULL, UNIQUE(id, org_id)
      );
      CREATE TABLE project_creation_requests (
        project_id text NOT NULL, org_id text NOT NULL, created_at timestamptz NOT NULL,
        FOREIGN KEY (project_id, org_id) REFERENCES projects(id, org_id)
      );
      INSERT INTO organizations VALUES ('a', 'active'), ('b', 'active'), ('frozen', 'active');
      INSERT INTO projects VALUES ('p-a', 'a', 'A', 'active', 'general'),
        ('legacy', 'a', 'Unknown time', 'active', 'general'),
        ('p-b', 'b', 'B', 'archived', 'general'), ('p-frozen', 'frozen', 'Frozen', 'active', 'general');
      INSERT INTO project_creation_requests VALUES
        ('p-a', 'a', '2020-01-01T00:00:00Z'), ('p-a', 'a', '2021-01-01T00:00:00Z'),
        ('p-b', 'b', '2020-02-01T00:00:00Z'), ('p-frozen', 'frozen', '2020-03-01T00:00:00Z');
      ALTER TABLE project_creation_requests ENABLE ROW LEVEL SECURITY;
      ALTER TABLE project_creation_requests FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON project_creation_requests USING (org_id = current_setting('app.current_org', true));
    `);
    // Use the repository's actual freeze policies, not a test-only substitute.
    await db.exec(readFileSync(join(MIGRATIONS_DIR, "0014-f22-org-lifecycle.sql"), "utf8"));
    // ⚠ **不要在这里 `RESET ROLE`**。`SET ROLE migration_owner` 是会话级的，要一直留到
    //   回填那一步——回填必须以**迁移身份**跑，否则测的就不是生产线上的那条路径了。
    //   只有下面取「运行时身份的反向证据」时才临时 `SET ROLE app_rw`，取完立刻回来。
    await db.exec("SET ROLE migration_owner");
    // ⚠ organizations 自己的租户策略（0003 的 `organizations_tenant`）必须一并装上。
    //   它是 FORCE RLS 的：迁移身份不是超级用户、也没有 BYPASSRLS，所以**没有租户上下文
    //   就读不到任何组织**。少了这一段，「列出所有组织再逐个回填」会安静地枚举到零个
    //   组织，回填什么都不做而迁移照常成功——所有旧项目仍是 id 序，直到某个项目被单独
    //   改过才排到前面。看起来像功能没生效，不像迁移失败。评审 #7313 指出的就是这个。
    await db.exec(`
      ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
      ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS organizations_tenant ON organizations;
      CREATE POLICY organizations_tenant ON organizations
        USING (id = current_setting('app.current_org', true))
        WITH CHECK (id = current_setting('app.current_org', true));
    `);
    // ⚠ 冻结这一步也必须在租户上下文里做。`organizations` 是 FORCE RLS 的，无租户上下文时
    //   这条 UPDATE 的 WHERE 一行都选不中——`affectedRows = 0`，`status` 原样是 'active'，
    //   于是下面「停用组织不该有排序行」的断言会因为**根本没停用**而红，看起来像回填错了。
    //   （踩过一次：绿着写了无上下文的 UPDATE。）
    await db.query("SELECT set_config('app.current_org', 'frozen', false)");
    const frozen = await db.query(`UPDATE organizations SET status = 'disabled', disabled_at = now(),
      retention_until = now() + interval '1 day' WHERE id = 'frozen'`);
    expect(frozen.affectedRows, "冻结组织的 UPDATE 没命中——后面的断言就都是空转").toBe(1);
    // 反证前提：没有租户上下文时**迁移身份**确实读不到组织（否则下面的回填断言是空转）。
    // 这一段是迁移身份自己的事，必须在 `RESET ROLE` 之前取。
    await db.exec("SELECT set_config('app.current_org', '', false)");
    expect((await db.query("SELECT id FROM organizations")).rows).toEqual([]);
    await db.exec(sql);
    // 0003/0001 给运行时身份的授权（节选）。反向证据要真以 app_rw 跑，就得有这些 GRANT
    // ——没有它们，`permission denied` 会伪装成「隔离生效」，而隔离其实没被测到。
    await db.exec(`
      GRANT USAGE ON SCHEMA public TO app_rw;
      GRANT SELECT ON organizations, projects TO app_rw;
      GRANT SELECT, INSERT, UPDATE, DELETE ON project_list_recency TO app_rw;
    `);
    // 迁移结束时把租户上下文恢复成进来时的值（这里是 ''），而不是留在最后一个组织上。
    expect((await db.query("SELECT project_id FROM project_list_recency")).rows).toEqual([]);

    const recency = async (org: string) => {
      await db.query("SELECT set_config('app.current_org', $1, false)", [org]);
      return (await db.query(`SELECT project_id, extract(epoch FROM updated_at)::int AS seconds
        FROM project_list_recency ORDER BY project_id`)).rows;
    };
    expect(await recency("a")).toEqual([{ project_id: "p-a", seconds: Date.parse("2020-01-01T00:00:00Z") / 1000 }]);
    expect(await recency("b")).toEqual([{ project_id: "p-b", seconds: Date.parse("2020-02-01T00:00:00Z") / 1000 }]);
    // 停用组织没有排序行：回填按 `status = 'active'` 枚举组织，1 个冻结组织被跳过。
    // （0014 的三条冻结策略是 INSERT/UPDATE/DELETE 各一条 RESTRICTIVE，没有 SELECT 那条
    // —— 冻结是只读降级，不是提前销毁，所以这里**读得到 0 行**是回填没写，不是看不见。）
    expect(await recency("frozen")).toEqual([]);
    await expect(db.exec("UPDATE projects SET name = 'Frozen attempted rename' WHERE id = 'p-frozen'"))
      .rejects.toThrow(/row-level security policy/);

    // ⚠ 属主例外只对**表属主**成立，不能顺手把租户隔离也放宽了。这条是上面 PERMISSIVE
    //   策略的反向证据：把 `organizations_owner` 误写成不带 `kernel_is_table_owner_of`
    //   的恒真条件，回填照样绿，而这一条会红。
    //   必须在**运行时身份**下取（先 `SET ROLE app_rw`）：migration_owner 是属主，它看到
    //   全部组织本来就对，拿它当反证指针恒真——上一版就踩了这个（当时还漏了 RESET ROLE，
    //   连身份都是错的）。
    await db.exec("SET ROLE app_rw");
    expect((await db.query("SELECT current_user::text AS u, pg_has_role(current_user, 'migration_owner', 'USAGE') AS owner")).rows,
      "反向证据必须在非属主身份下取，否则它恒真").toEqual([{ u: "app_rw", owner: false }]);
    await db.query("SELECT set_config('app.current_org', 'a', false)");
    expect((await db.query("SELECT id FROM organizations ORDER BY id")).rows).toEqual([{ id: "a" }]);
    await db.query("SELECT set_config('app.current_org', 'b', false)");
    expect((await db.query("SELECT id FROM organizations")).rows).toEqual([{ id: "b" }]);
    // 无租户上下文 ⇒ 零行（fail-closed），属主例外没有把这条也一起放开。
    await db.query("SELECT set_config('app.current_org', '', false)");
    expect((await db.query("SELECT id FROM organizations")).rows).toEqual([]);
    // 回到迁移身份：上面那段重放要以属主身份跑，才是生产线上那条路径。
    await db.exec("SET ROLE migration_owner");

    await recency("a");
    await db.exec("UPDATE projects SET name = 'New name' WHERE id = 'p-a'");
    await db.exec("INSERT INTO projects VALUES ('p-new', 'a', 'Fresh', 'active', 'general')");
    const afterUpdate = await recency("a");
    expect(afterUpdate).toHaveLength(2);
    expect(afterUpdate).not.toContainEqual({ project_id: "p-a", seconds: Date.parse("2020-01-01T00:00:00Z") / 1000 });
    await db.exec(sql);
    expect((await db.query("SELECT current_setting('app.current_org') AS org")).rows).toEqual([{ org: "a" }]);
    expect(await recency("a")).toEqual(afterUpdate);
  } finally {
    await db.close();
  }
}, 30_000);

describe("引用可选扩展的迁移必须先判断它在不在", () => {
  /*
    动态那条是真证据，但它只告诉你「坏了」。这条静态检查告诉你**坏在哪、为什么**。

    判据是实测出来的，和直觉不一样（2026-09-27，对全仓 6 条提到 ag_catalog 的迁移逐条比对）：

      ✓ 函数头里 `SET search_path = ag_catalog …`  —— 4 条都有，PGlite 上照样过
      ✓ ag_catalog 出现在字符串 / EXECUTE / format() 里 —— 运行时才解析，照样过
      ✗ 在 plpgsql 的 DECLARE 里声明 `ag_catalog.<类型>` 的变量 —— **建函数那一刻**
        就要解析类型，schema 不在当场失败。原版 F08 唯一多出来的就是这一行。

    ⚠ 第一版这条门把函数体里的 `pg_extension WHERE extname = 'age'` 也当成合格守卫——
      那是**运行时**检查，防不住迁移时的失败。把原版 F08 放回去，它照样绿。
      我的门编码了和原作者一模一样的误解。迁移时守卫只认顶层的
      `pg_namespace … ag_catalog` 或 `pg_available_extensions` 判断。
  */
  const declaresAgeType = /^\s+\w+\s+ag_catalog\.\w+\s*(:=|;)/m;
  const migrationTimeGuard = /pg_namespace[\s\S]{0,80}ag_catalog|pg_available_extensions/i;

  it("在 DECLARE 里用 AGE 类型的迁移，必须带迁移时的存在性判断", () => {
    const offenders = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .filter((f) => {
        const sql = readFileSync(join(MIGRATIONS_DIR, f), "utf8");
        return declaresAgeType.test(sql) && !migrationTimeGuard.test(sql);
      });
    expect(offenders, "这些迁移在建函数时就要解析 AGE 类型，本地版全新安装会在它们身上失败").toEqual([]);
  });

  it("判据本身：认得出原版 F08 的那一行，不误伤只在字符串里提到 ag_catalog 的写法", () => {
    expect(declaresAgeType.test("DECLARE\n  v_param ag_catalog.agtype;\nBEGIN")).toBe(true);
    expect(declaresAgeType.test("  v_x ag_catalog.agtype := NULL;")).toBe(true);
    expect(declaresAgeType.test("LANGUAGE plpgsql SET search_path = ag_catalog, pg_catalog")).toBe(false);
    expect(declaresAgeType.test("  'FROM ag_catalog.cypher(%L, $q$ MATCH (n) RETURN n $q$)'")).toBe(false);
    // 运行时检查不是迁移时守卫
    expect(migrationTimeGuard.test("IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'age') THEN")).toBe(false);
  });
});
