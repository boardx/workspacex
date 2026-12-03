import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listProjects } from "../../src/application/project/list-projects";
import { PgProjectListRepository } from "../../src/infrastructure/project/pg-project-list-repository";
import { PgProjectTagsRepository } from "../../src/infrastructure/project/pg-project-tags-repository";
import { PgProjectArchiveRepository } from "../../src/infrastructure/project/pg-project-archive-repository";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { toOrgId } from "../../src/domain/org-id";
import {
  addOrgMember,
  addProjectMember,
  asApp,
  asOwner,
  ensureDatabase,
  migrateOnce,
  resetOrgs,
  seedOrg,
} from "../support/db";

const ORG = "f122-two-seg-org";
const LEAD = "u-f122-lead";
const MEMBER_ONLY = "u-f122-member-only";
const NOBODY = "u-f122-nobody";
const HOOK_TIMEOUT_MS = 120_000;

let db: PgDatabase;
let repo: PgProjectListRepository;
let identity: PgIdentityRepository;

async function createProjectRow(id: string, name: string): Promise<void> {
  await asApp(ORG, (c) =>
    c.query(
      "INSERT INTO projects (id, org_id, name, status, kind) VALUES ($1,$2,$3,'active','workshop')",
      [id, ORG, name],
    ),
  );
  await asApp(ORG, (c) =>
    c.query("INSERT INTO workshops (id, org_id) VALUES ($1,$2)", [id, ORG]),
  );
}

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  db = new PgDatabase(appConfig());
  identity = new PgIdentityRepository(db);
  repo = new PgProjectListRepository(db);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  await resetOrgs(ORG);
  await db?.close();
}, HOOK_TIMEOUT_MS);

beforeEach(async () => {
  await resetOrgs(ORG);
  await seedOrg({ orgId: ORG, projectId: "unused-seed-project" });
  // seedOrg 建了一个默认项目，本文件不需要它——每条用例自己建需要的容器。
  await asApp(ORG, (c) => c.query("DELETE FROM projects WHERE id = 'unused-seed-project'"));

  await addOrgMember(ORG, LEAD, "admin", null);
  await addOrgMember(ORG, MEMBER_ONLY, "consultant", null);
}, HOOK_TIMEOUT_MS);

describe("F185：扁平数组，只在一种入列理由里的容器不漏、不重复", () => {
  it("只持有项目角色（非 lead/admin）：出现在结果里，且只出现一次", async () => {
    await createProjectRow("f122-p-member-only", "只有成员角色的容器");
    await addProjectMember(ORG, "f122-p-member-only", MEMBER_ONLY, "member", null);

    const out = await listProjects({ repo, identity }, { orgId: toOrgId(ORG), actorId: MEMBER_ONLY });

    expect(out.filter((p) => p.id === "f122-p-member-only")).toHaveLength(1);
  });

  it("excludes projects the organization administrator has not joined", async () => {
    await createProjectRow("f122-p-managed-only", "private workshop");
    await asApp(ORG, c => c.query(
      "INSERT INTO projects (id, org_id, name, status, kind) VALUES ($1,$2,$3,'active','general')",
      ["private-general", ORG, "private general project"],
    ));
    expect(await listProjects({ repo, identity }, { orgId: toOrgId(ORG), actorId: LEAD })).toEqual([]);
  });

  it("同一个容器既持有项目角色又被管理：合并去重，只出现一次（扁平化新增的反证）", async () => {
    await createProjectRow("f122-p-both", "lead 自己加入的容器");
    await addProjectMember(ORG, "f122-p-both", LEAD, "facilitator", null, true);

    const out = await listProjects({ repo, identity }, { orgId: toOrgId(ORG), actorId: LEAD });

    // 反证「重复」：两种入列理由都成立时，响应体里**恰好一条**，不是两条相同 id 的行。
    expect(out.filter((p) => p.id === "f122-p-both")).toHaveLength(1);
  });

  it("组织角色是 consultant（非 lead/admin）且未加入任何容器：空数组，不是失败", async () => {
    await createProjectRow("f122-p-untouched", "与本用例调用者无关的容器");

    const out = await listProjects({ repo, identity }, { orgId: toOrgId(ORG), actorId: MEMBER_ONLY });

    // ⚠ 空态是正常状态，不生成伪数据——同 usecases.md UC-P2「无项目 ≠ 失败」。
    expect(out).toEqual([]);
  });

  it("调用者不在该组织：空数组，且不抛出 AUTH_SERVICE_UNAVAILABLE 之外的码", async () => {
    await createProjectRow("f122-p-outsider-noise", "与非成员调用者无关的容器");

    const out = await listProjects({ repo, identity }, { orgId: toOrgId(ORG), actorId: NOBODY });

    expect(out).toEqual([]);
  });

  it("sorts the deduplicated list by container recency, not membership or project ID", async () => {
    await createProjectRow("f122-a-member", "先创建的成员项目");
    await createProjectRow("f122-z-managed", "后创建的管理项目");
    await createProjectRow("f122-b-legacy", "没有时间记录的历史项目");
    await asApp(ORG, async (c) => {
      await c.query(`UPDATE project_list_recency SET updated_at = CASE project_id
        WHEN 'f122-a-member' THEN '2000-01-01T00:00:00Z'::timestamptz
        ELSE '2000-01-02T00:00:00Z'::timestamptz END WHERE org_id = $1`, [ORG]);
    });
    // Simulate a legacy project for which creation predates all trustworthy records.
    await asOwner((c) => c.query("DELETE FROM project_list_recency WHERE project_id = 'f122-b-legacy'"));
    await addProjectMember(ORG, "f122-a-member", LEAD, "facilitator", null, true);
    await addProjectMember(ORG, "f122-z-managed", LEAD, "member", null);
    await addProjectMember(ORG, "f122-b-legacy", LEAD, "member", null);
    const list = () => listProjects({ repo, identity }, { orgId: toOrgId(ORG), actorId: LEAD });
    const ids = async () => (await list()).map(({ id }) => id);
    expect(await ids()).toEqual(["f122-z-managed", "f122-a-member", "f122-b-legacy"]);
    expect(Object.keys((await list())[0]!).sort()).toEqual(["id", "kind", "members", "name", "readOnlyReason", "status", "tags"]);

    const tags = new PgProjectTagsRepository(db);
    const archive = new PgProjectArchiveRepository(db);
    await tags.renameActiveProject(toOrgId(ORG), "f122-a-member", "改名后应移到最前");
    expect((await ids())[0]).toBe("f122-a-member");

    // Move the renamed project's time back before the next distinct update; no sleeps needed.
    await asApp(ORG, (c) => c.query("UPDATE project_list_recency SET updated_at = '2000-01-03T00:00:00Z' WHERE project_id = 'f122-a-member'"));
    await tags.updateTags(toOrgId(ORG), "f122-z-managed", ["客户"]);
    expect((await ids())[0]).toBe("f122-z-managed");
    await tags.updateTags(toOrgId(ORG), "f122-a-member", []);
    await archive.unarchive(toOrgId(ORG), "f122-a-member");
    expect((await ids())[0]).toBe("f122-z-managed");

    const archived = await archive.archive(toOrgId(ORG), "f122-a-member");
    expect(archived.kind).toBe("archived");
    expect((await list()).find(({ id }) => id === "f122-a-member")).toMatchObject({ status: "archived", readOnlyReason: "archived" });
    await archive.unarchive(toOrgId(ORG), "f122-a-member");
    expect((await list()).find(({ id }) => id === "f122-a-member")).toMatchObject({ status: "active", readOnlyReason: null });
  });

  it("列表项默认带 tags: []（F185 新字段，未打标签时不是 undefined 也不是 null）", async () => {
    await createProjectRow("f122-p-no-tags", "还没打过标签的容器");
    await addProjectMember(ORG, "f122-p-no-tags", MEMBER_ONLY, "member", null);

    const out = await listProjects({ repo, identity }, { orgId: toOrgId(ORG), actorId: MEMBER_ONLY });

    expect(out.find((p) => p.id === "f122-p-no-tags")?.tags).toEqual([]);
  });
});
