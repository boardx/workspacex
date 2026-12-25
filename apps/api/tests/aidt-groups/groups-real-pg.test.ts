import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AidtGroupsService } from "../../src/application/aidt-groups/service";
import { createProject } from "../../src/application/project/create-project";
import { toOrgId } from "../../src/domain/org-id";
import { PgAidtGroupRepository } from "../../src/infrastructure/aidt-groups/pg-aidt-group-repository";
import { UuidIdFactory } from "../../src/infrastructure/artifact/uuid-id-factory";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import { PgProjectRepository } from "../../src/infrastructure/project/pg-project-repository";
import { AidtGroupsController } from "../../src/interface/controllers/aidt-groups.controller";
import { addOrgMember, asApp, ensureDatabase, migrateOnce, resetOrgs } from "../support/db";

const orgId = toOrgId("aidt-groups-" + randomUUID());
const owner = { orgId, userId: "owner" }, alice = { orgId, userId: "alice" }, bob = { orgId, userId: "bob" };
const outsider = { orgId, userId: "org-admin" };
let db: PgDatabase, api: AidtGroupsController, projectId: string;

async function project(name: string, aidt = true) {
  return (await createProject({
    repo: new PgProjectRepository(db, new UuidIdFactory()), identity: new PgIdentityRepository(db),
  }, {
    orgId, actorId: owner.userId, kind: "general", name, blueprintVersionId: null,
    ...(aidt ? { profile: "aidt" as const } : {}),
  })).id;
}

function snapshot(id: string, revision = 0) {
  const now = new Date().toISOString();
  return { revision, workshop: {
    id, title: "课堂", teamName: "一组", members: "组员", tags: [], createdAt: now, updatedAt: now,
    engine: { port: 11434, model: "workspacex-cloud", lang: "zh" },
    steps: Array.from({length: 6}, (_, i) => ({ confirmed: i < 3, fields: {}, notes: [], interviews: [], chosen: "测试" })),
    artifacts: { drafts: ["测试".repeat(30000)], saved: [null] },
    report: { confirmed: false, markdown: null, facts: {} },
  }};
}

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  db = new PgDatabase(appConfig());
  api = new AidtGroupsController(new AidtGroupsService(new PgAidtGroupRepository(db), () => true));
}, 120000);

beforeEach(async () => {
  await resetOrgs(orgId);
  await asApp(orgId, c => c.query("INSERT INTO organizations(id,name,kind) VALUES($1,'课堂组织','organization')", [orgId]));
  for (const user of [owner, alice, bob, outsider]) {
    await addOrgMember(orgId, user.userId, user === outsider ? "admin" : "consultant", null);
  }
  projectId = await project("课堂");
  await asApp(orgId, c => c.query(`INSERT INTO general_project_members(org_id,project_id,user_id,role)
    VALUES ($1,$2,'alice','collaborator'),($1,$2,'bob','collaborator')`, [orgId, projectId]));
});

afterAll(async () => { await resetOrgs(orgId); await db?.close(); });

describe("project-bound AIDT groups", () => {
  it("requires explicit membership, AIDT profile and correct project even for the owner", async () => {
    await expect(api.list(outsider, projectId)).rejects.toMatchObject({ status: 404 });
    await expect(api.list(owner, await project("普通项目", false))).rejects.toMatchObject({ status: 404 });
    const { group } = await api.create(owner, projectId, { name: "一组" });
    expect(group.memberIds).toEqual([owner.userId]);
    await expect(api.read(owner, await project("另一个课堂"), group.id)).rejects.toMatchObject({ status: 404 });
    await expect(api.list({ ...owner, orgId: toOrgId("other-org") }, projectId)).rejects.toMatchObject({ status: 404 });
    expect(await asApp("other-org", async c => (await c.query(
      "SELECT id FROM aidt_project_groups WHERE project_id=$1", [projectId],
    )).rows)).toEqual([]);
  });

  it("restricts self-enrollment, validates every member atomically and removes stale assignments", async () => {
    await expect(api.create(alice, projectId, { name: "一组", memberIds: [bob.userId] })).rejects.toMatchObject({ status: 403 });
    const { group } = await api.create(alice, projectId, { name: "一组" });
    expect(group.memberIds).toEqual([alice.userId]);
    const { group: b } = await api.create(owner, projectId, { name: "二组", memberIds: [] });
    await expect(api.join(bob, projectId, b.id, { userId: alice.userId })).rejects.toMatchObject({ status: 400 });
    await expect(api.members(alice, projectId, group.id, { previousMemberIds: group.memberIds, revision: group.revision, memberIds: [] })).rejects.toMatchObject({ status: 403 });
    await expect(api.members(owner, projectId, group.id, { previousMemberIds: group.memberIds, revision: group.revision, memberIds: [bob.userId, outsider.userId] })).rejects.toMatchObject({ status: 400 });
    await expect(api.members(owner, projectId, b.id, { previousMemberIds: b.memberIds, revision: b.revision, memberIds: [alice.userId] })).rejects.toMatchObject({ status: 409 });
    expect((await api.read(owner, projectId, group.id)).group.memberIds).toEqual([alice.userId]);
    const removed = await api.members(owner, projectId, group.id, { previousMemberIds: group.memberIds, revision: group.revision, memberIds: [] });
    expect(removed.group.memberIds).toEqual([]);
    expect(removed.group.revision).toBe(1);
    // An old management dialog cannot silently re-enroll a removed user.
    await expect(api.members(owner, projectId, group.id, {
      previousMemberIds: group.memberIds, revision: group.revision, memberIds: [alice.userId, bob.userId],
    })).rejects.toMatchObject({ status: 409, response: { reasonCode: "AIDT_GROUP_REVISION_CONFLICT" } });
    await expect(api.read(alice, projectId, group.id)).rejects.toMatchObject({ status: 403 });
    const joined = await api.join(alice, projectId, b.id, {});
    await asApp(orgId, c => c.query("DELETE FROM general_project_members WHERE project_id=$1 AND user_id='alice'", [projectId]));
    await expect(api.read(alice, projectId, b.id)).rejects.toMatchObject({ status: 404 });
    expect((await api.read(owner, projectId, b.id)).memberNames).toEqual([]);
    await asApp(orgId, c => c.query(`INSERT INTO general_project_members(org_id,project_id,user_id,role)
      VALUES ($1,$2,'alice','collaborator')`, [orgId, projectId]));
    expect((await api.list(alice, projectId)).groups.every(g => !g.canOpen)).toBe(true);
    await expect(api.members(owner, projectId, b.id, {
      revision: joined.group.revision, previousMemberIds: joined.group.memberIds, memberIds: [alice.userId, bob.userId],
    })).rejects.toMatchObject({ status: 409 });
    await expect(api.read(alice, projectId, b.id)).rejects.toMatchObject({ status: 403 });
  });

  it("compares previous members as a set and leaves unchanged rosters untouched", async () => {
    const { group } = await api.create(owner, projectId, { name: "一组", memberIds: [alice.userId, bob.userId] });
    const reversed = [...group.memberIds].reverse();
    const saved = await api.members(owner, projectId, group.id, {
      revision: group.revision, previousMemberIds: reversed, memberIds: reversed,
    });
    expect(saved.group).toEqual(group);
  });

  it("serializes competing joins, allows retries and never auto-joins a newly added project member", async () => {
    const {group: a} = await api.create(owner, projectId, {name: "一组"});
    const {group: b} = await api.create(owner, projectId, {name: "二组"});
    expect(b.memberIds).toEqual([]);
    expect((await api.list(alice, projectId)).groups.every(g => !g.canOpen)).toBe(true);
    const joined = await Promise.allSettled([a,b].map(g => api.join(alice, projectId, g.id, {})));
    expect(joined.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(joined.find(r => r.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const mine = (await api.list(alice, projectId)).groups.find(g => g.canOpen)!;
    expect((await api.join(alice, projectId, mine.id, {})).group).toEqual(mine);
  });

  it("rejects stale owner lists racing self-enrollment without dropping either update silently", async () => {
    const { group } = await api.create(owner, projectId, { name: "一组", memberIds: [] });
    const [admin, joined] = await Promise.allSettled([
      api.members(owner, projectId, group.id, { memberIds: [bob.userId], previousMemberIds: group.memberIds, revision: group.revision }),
      api.join(alice, projectId, group.id, {}),
    ]);
    expect(joined.status).toBe("fulfilled");
    const current = (await api.read(owner, projectId, group.id)).group;
    if (admin.status === "fulfilled") expect(current.memberIds).toEqual([alice.userId, bob.userId]);
    else {
      expect(admin.reason).toMatchObject({ status: 409 });
      expect(current.memberIds).toEqual([alice.userId]);
    }
  });

  it("protects workshop snapshots, preserves extensions, checks revision and freezes archived projects", async () => {
    const {group: a} = await api.create(owner, projectId, {name: "一组", memberIds: [alice.userId]});
    const {group: b} = await api.create(owner, projectId, {name: "二组", memberIds: [bob.userId]});
    await expect(api.save(alice, projectId, a.id, snapshot(b.id))).rejects.toMatchObject({ status: 400 });
    await expect(api.save(bob, projectId, a.id, snapshot(a.id))).rejects.toMatchObject({ status: 403 });
    const value = snapshot(a.id);
    const writes = await Promise.allSettled([owner,alice].map(user => api.save(user, projectId, a.id, value)));
    expect(writes.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(writes.find(r => r.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const list = (await api.list(bob, projectId)).groups;
    expect(list.find(g => g.id === a.id)).toMatchObject({ canOpen: false, completedSteps: 3, revision: 1 });
    expect(JSON.stringify(list)).not.toContain("测试");
    expect((await api.read(bob, projectId, b.id)).workshop).toBeNull();
    const current = await api.read(owner, projectId, a.id);
    expect(current.workshop).toEqual(value.workshop);
    expect(current.memberNames).toEqual([alice.userId]);
    expect(current.projectName).toBe("课堂");
    await asApp(orgId, c => c.query("UPDATE projects SET status='archived' WHERE id=$1", [projectId]));
    await expect(api.save(alice, projectId, a.id, snapshot(a.id, 1))).rejects.toMatchObject({ status: 403 });
    await expect(api.create(owner, projectId, {name:"三组"})).rejects.toMatchObject({ status: 403 });
    expect(await api.read(owner, projectId, a.id)).toEqual(current);
  });
});
