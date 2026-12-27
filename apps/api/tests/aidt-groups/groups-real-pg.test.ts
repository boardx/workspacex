import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AidtGroupsService } from "../../src/application/aidt-groups/service";
import type { DatabasePort } from "../../src/application/ports/database.port";
import type { ModelCallCompletion, ModelCallPort, TokenUsageMeterPort } from "../../src/application/agent-run/ports";
import { CreditConsumptionError } from "../../src/application/billing/credit-consumption";
import { creditModelGateway } from "../../src/infrastructure/billing/credit-model-gateway";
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

function groupNotices() {
  return asApp(orgId, async c => (await c.query<{
    user_id: string; kind: string; actionable: boolean; title: string; body: string;
  }>(`SELECT user_id,kind,actionable,title,body FROM user_notifications
      WHERE org_id=$1 ORDER BY user_id,created_at`, [orgId])).rows);
}

describe("project-bound AIDT groups", () => {
  it("keeps creator rights per group, separate from project roles and workshop enrollment", async () => {
    await expect(api.create(alice, projectId, { name: "伪造", creatorId: bob.userId })).rejects.toMatchObject({ status: 400 });
    const { group: first } = await api.create(alice, projectId, { name: "一组" }, "1");
    expect(first).toMatchObject({ creatorId: "alice", memberIds: ["alice"], canOpen: true });
    const { group: second } = await api.create(alice, projectId, { name: "二组" }, "1");
    expect(second).toMatchObject({ creatorId: "alice", memberIds: [], canOpen: false });
    const { group: theirs } = await api.create(owner, projectId, { name: "其他组", memberIds: [] });
    const edit = { name: "新名字", previousMemberIds: [], memberIds: ["bob"], revision: 0 };
    await expect(api.edit(alice, projectId, theirs.id, edit)).rejects.toMatchObject({ status: 403 });
    await expect(api.edit(alice, projectId, second.id, { ...edit, memberIds: ["owner"] })).rejects.toMatchObject({ status: 403 });
    const { group: updated } = await api.edit(alice, projectId, second.id, edit, "1");
    expect(updated).toMatchObject({ creatorId: "alice", name: edit.name, memberIds: ["bob"], revision: 1, canOpen: false });
    await expect(api.edit(alice, projectId, second.id, edit)).rejects.toMatchObject({ status: 409 });
    await expect(api.read(alice, projectId, second.id)).rejects.toMatchObject({ status: 403 });
    expect((await api.read(alice, projectId, first.id)).group.memberIds).toEqual(["alice"]);
    const next = { previousMemberIds: ["bob"], memberIds: [], revision: 1 };
    await expect(api.edit(bob, projectId, second.id, { ...next, name: "改名" })).rejects.toMatchObject({ status: 403 });
    await expect(api.members(bob, projectId, second.id, next)).rejects.toMatchObject({ status: 403 });
    expect((await api.members(alice, projectId, second.id, next)).group.memberIds).toEqual([]);
    await expect(api.join(alice, projectId, second.id, {})).rejects.toMatchObject({ status: 409 });
    const { groups } = await api.list(alice, projectId, "1");
    expect(groups.filter(g => g.creatorId === "alice").map(g => g.id).sort()).toEqual([first.id, second.id].sort());
    // Untagged responses must still parse on installed clients with strict schemas.
    expect(theirs).not.toHaveProperty("creatorId");
    expect((await api.list(alice, projectId)).groups.every(g => !("creatorId" in g))).toBe(true);
    expect((await api.read(alice, projectId, first.id)).group).not.toHaveProperty("creatorId");
    const standing = await asApp(orgId, c => c.query(
      "SELECT role,aidt_admin FROM general_project_members WHERE project_id=$1 AND user_id='alice'", [projectId]));
    expect(standing.rows).toEqual([{ role: "collaborator", aidt_admin: false }]);
  });

  it("locks protected people for a group creator and revokes ownership on project removal", async () => {
    const { group } = await api.create(alice, projectId, { name: "一组" }, "1");
    const joined = await api.join(bob, projectId, group.id, {}, "1");
    expect(joined.group.creatorId).toBe(alice.userId);
    const edit = { name: "更新", previousMemberIds: joined.group.memberIds, memberIds: joined.group.memberIds, revision: joined.group.revision };
    await asApp(orgId, c => c.query(
      "UPDATE general_project_members SET aidt_admin=true WHERE project_id=$1 AND user_id='bob'", [projectId]));
    await expect(api.edit(alice, projectId, group.id, { ...edit, memberIds: ["alice"] })).rejects.toMatchObject({ status: 403 });
    expect((await api.edit(alice, projectId, group.id, edit, "1")).group.name).toBe(edit.name);
    await asApp(orgId, c => c.query("DELETE FROM general_project_members WHERE project_id=$1 AND user_id='alice'", [projectId]));
    await expect(api.list(alice, projectId, "1")).rejects.toMatchObject({ status: 404 });
    await asApp(orgId, c => c.query(`INSERT INTO general_project_members(org_id,project_id,user_id,role)
      VALUES ($1,$2,'alice','collaborator')`, [orgId, projectId]));
    expect((await api.list(alice, projectId, "1")).groups[0]).toMatchObject({ creatorId: null, memberIds: ["bob"], canOpen: false });
    await expect(api.edit(alice, projectId, group.id, edit)).rejects.toMatchObject({ status: 403 });
  });

  it("lets members edit their group's profile without changing assignments, notices or workshop content", async () => {
    const { group } = await api.create(owner, projectId, { name: "原组", memberIds: ["alice", "bob"] });
    const { group: other } = await api.create(owner, projectId, { name: "其他组", memberIds: [] });
    const data = snapshot(group.id);
    const { group: saved } = await api.save(bob, projectId, group.id, data);
    const notices = await groupNotices();
    const roster = { memberIds: saved.memberIds, previousMemberIds: saved.memberIds, revision: saved.revision };
    const profile = { name: "访谈组", tags: ["教育"], description: "课堂观察", cover: "data:image/jpeg;base64,/9j/2Q==" };
    const edit = { ...roster, ...profile };
    await expect(api.edit(alice, projectId, other.id, {
      ...profile, memberIds: [], previousMemberIds: [], revision: other.revision,
    })).rejects.toMatchObject({ status: 403 });
    await expect(api.members(alice, projectId, group.id, roster)).rejects.toMatchObject({ status: 403 });
    await expect(api.edit(alice, projectId, group.id, { ...edit, memberIds: ["alice"] })).rejects.toMatchObject({ status: 403 });
    await expect(api.edit(alice, projectId, group.id, { ...edit, previousMemberIds: ["alice"] })).rejects.toMatchObject({ status: 409 });
    const updated = await api.edit(alice, projectId, group.id, edit, "1");
    expect(updated.group).toMatchObject({ ...profile, memberIds: saved.memberIds, creatorId: "owner", revision: saved.revision + 1 });
    await expect(api.edit(bob, projectId, group.id, edit)).rejects.toMatchObject({ status: 409 });
    expect(await api.read(bob, projectId, group.id)).toMatchObject({ group: profile, workshop: data.workshop });
    expect(await groupNotices()).toEqual(notices);

    await api.members(owner, projectId, group.id, { ...roster, revision: updated.group.revision, memberIds: ["bob"] });
    await expect(api.edit(alice, projectId, group.id, { ...edit, revision: updated.group.revision })).rejects.toMatchObject({ status: 403 });
  });

  it("lets a legacy group's only member update its profile without claiming it or adding others", async () => {
    const id = "ws-unassigned";
    await asApp(orgId, c => c.query("INSERT INTO aidt_project_groups(org_id,project_id,id,name) VALUES ($1,$2,$3,'历史组')", [orgId, projectId, id]));
    const { group } = await api.join(alice, projectId, id, {}, "1");
    const edit = { name: "新组名", memberIds: group.memberIds, previousMemberIds: group.memberIds, revision: group.revision };
    await expect(api.edit(alice, projectId, id, { ...edit, memberIds: ["alice", "bob"] })).rejects.toMatchObject({ status: 403 });
    await api.edit(alice, projectId, id, edit, "1");
    expect((await api.list(alice, projectId, "1")).groups).toMatchObject([
      { name: edit.name, memberIds: ["alice"], creatorId: null, revision: group.revision + 1 },
    ]);
  });

  it("only lets the project founder assign a missing creator once, from existing and retained members", async () => {
    const id = "ws-legacy";
    await asApp(orgId, c => c.query("INSERT INTO aidt_project_groups(org_id,project_id,id,name) VALUES ($1,$2,$3,'历史组')", [orgId, projectId, id]));
    const { group } = await api.join(alice, projectId, id, {}, "1");
    expect(group.creatorId).toBeNull();
    const input = { name: "历史组", memberIds: ["alice"], previousMemberIds: ["alice"], revision: group.revision, assignCreatorId: "alice" };
    await expect(api.edit(alice, projectId, id, input)).rejects.toMatchObject({ status: 403 });
    await expect(api.edit(owner, projectId, id, { ...input, memberIds: [] })).rejects.toMatchObject({ status: 400 });
    await expect(api.edit(owner, projectId, id, { ...input, memberIds: ["alice", "bob"], assignCreatorId: "bob" })).rejects.toMatchObject({ status: 400 });
    await asApp(orgId, c => c.query(
      "UPDATE general_project_members SET aidt_admin=true WHERE project_id=$1 AND user_id='bob'", [projectId]));
    await expect(api.edit(bob, projectId, id, input)).rejects.toMatchObject({ status: 403 });
    const assigned = await api.edit(owner, projectId, id, input, "1");
    expect(assigned.group).toMatchObject({ creatorId: "alice", revision: input.revision + 1 });
    await expect(api.edit(owner, projectId, id, { ...input, revision: assigned.group.revision })).rejects.toMatchObject({ status: 403 });
    const renamed = await api.edit(alice, projectId, id, {
      name: "观察小组", memberIds: ["alice"], previousMemberIds: ["alice"], revision: assigned.group.revision,
    }, "1");
    expect(renamed.group).toMatchObject({ creatorId: "alice", name: "观察小组" });
  });

  it("immediately admits selected members and sends only new assignees a non-actionable group notice", async () => {
    const { group } = await api.create(owner, projectId, { name: "观察组", memberIds: [owner.userId, alice.userId] });
    expect((await api.read(alice, projectId, group.id)).group.canOpen).toBe(true);
    const initial = await groupNotices();
    expect(initial).toMatchObject([{ user_id: alice.userId, kind: "system", actionable: false }]);
    expect(initial[0]!.title + initial[0]!.body).toContain("观察组");
    expect(initial[0]!.title + initial[0]!.body).toContain("课堂");

    const request = { revision: group.revision, previousMemberIds: group.memberIds, memberIds: [...group.memberIds, bob.userId] };
    const attempts = await Promise.allSettled([1, 2].map(() => api.members(owner, projectId, group.id, request)));
    expect(attempts.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find(r => r.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const joined = (await api.read(bob, projectId, group.id)).group;
    expect(joined.canOpen).toBe(true);
    await api.members(owner, projectId, group.id, {
      revision: joined.revision, previousMemberIds: joined.memberIds, memberIds: [...joined.memberIds].reverse(),
    });
    expect(await groupNotices()).toEqual([...initial, expect.objectContaining({ user_id: bob.userId, kind: "system", actionable: false })]);

    const removed = await api.members(owner, projectId, group.id, {
      revision: joined.revision, previousMemberIds: joined.memberIds, memberIds: [owner.userId, alice.userId],
    });
    await expect(api.read(bob, projectId, group.id)).rejects.toMatchObject({ status: 403 });
    expect(await groupNotices()).toHaveLength(2);
    await api.edit(owner, projectId, group.id, {
      name: "观察二组", revision: removed.group.revision, previousMemberIds: removed.group.memberIds, memberIds: joined.memberIds,
    });
    const rejoined = await groupNotices();
    expect(rejoined.map(n => n.user_id)).toEqual([alice.userId, bob.userId, bob.userId]);
    expect(rejoined[2]!.title + rejoined[2]!.body).toContain("观察二组");
  });

  it("rolls back group creation, membership changes and earlier notices if the inbox write fails", async () => {
    let inserts = 0;
    const failing: DatabasePort = {
      withTenant: (tenant, work) => db.withTenant(tenant, s => work({
        async query(sql, params) {
          if (/INSERT\s+INTO\s+user_notifications/i.test(sql) && ++inserts === 2) await s.query("SELECT 1 / 0");
          return s.query(sql, params);
        },
      })),
      withoutTenant: work => db.withoutTenant(work),
      close: async () => {},
    };
    const fault = new AidtGroupsController(new AidtGroupsService(new PgAidtGroupRepository(failing), () => true));
    const input = { name: "测试组", memberIds: [alice.userId, bob.userId] };
    await expect(fault.create(owner, projectId, input)).rejects.toMatchObject({ status: 503 });
    expect(inserts).toBe(2);
    expect((await api.list(owner, projectId)).groups).toEqual([]);
    expect(await groupNotices()).toEqual([]);
    const { group } = await api.create(owner, projectId, { name: "原组", memberIds: [owner.userId] });
    inserts = 0;
    await expect(fault.edit(owner, projectId, group.id, {
      ...input, revision: group.revision, previousMemberIds: group.memberIds,
    })).rejects.toMatchObject({ status: 503 });
    expect(inserts).toBe(2);
    expect((await api.read(owner, projectId, group.id)).group).toEqual(group);
    expect(await groupNotices()).toEqual([]);
  });

  it("allows delegated group assignment without giving administrators access to all workshop content", async () => {
    await asApp(orgId, c => c.query(
      "UPDATE general_project_members SET aidt_admin=true WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
      [orgId, projectId, alice.userId],
    ));
    const { group } = await api.create(owner, projectId, { name: "小组", memberIds: [] });
    const changed = await api.members(alice, projectId, group.id, {
      previousMemberIds: [], memberIds: [bob.userId], revision: group.revision,
    });
    expect(changed.group.memberIds).toEqual([bob.userId]);
    expect((await groupNotices()).map(n => n.user_id)).toEqual([bob.userId]);
    await expect(api.read(alice, projectId, group.id)).rejects.toMatchObject({ status: 403 });
    expect((await api.read(owner, projectId, group.id)).group.memberIds).toEqual([bob.userId]);
  });

  it("locks founder and administrator assignments while permitting self-join and ordinary member changes", async () => {
    await asApp(orgId, c => c.query(
      "UPDATE general_project_members SET aidt_admin=true WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
      [orgId, projectId, alice.userId],
    ));
    const { group } = await api.create(owner, projectId, { name: "教师组", memberIds: [owner.userId] });
    const edit = (memberIds: string[]) => api.members(alice, projectId, group.id, {
      previousMemberIds: group.memberIds, memberIds, revision: group.revision,
    });
    await expect(edit([])).rejects.toMatchObject({ status: 403 });
    await expect(edit([owner.userId, alice.userId])).rejects.toMatchObject({ status: 403 });
    const changed = await edit([owner.userId, bob.userId]);
    expect(changed.group.memberIds).toEqual(["bob", "owner"]);
    // Promotion while the assignment editor is open must also protect the newly promoted admin.
    await asApp(orgId, c => c.query(
      "UPDATE general_project_members SET aidt_admin=true WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
      [orgId, projectId, bob.userId],
    ));
    await expect(api.members(alice, projectId, group.id, {
      previousMemberIds: changed.group.memberIds, memberIds: [owner.userId], revision: changed.group.revision,
    })).rejects.toMatchObject({ status: 403 });
    await expect(api.create(alice, projectId, { name: "代建", memberIds: [bob.userId] })).rejects.toMatchObject({ status: 403 });
    const joined = await api.join(alice, projectId, group.id, {});
    expect(joined.group.memberIds).toEqual(["alice", "bob", "owner"]);
    await expect(api.members(alice, projectId, group.id, {
      previousMemberIds: joined.group.memberIds, memberIds: [owner.userId, bob.userId], revision: joined.group.revision,
    })).rejects.toMatchObject({ status: 403 });
    const released = await api.members(owner, projectId, group.id, {
      previousMemberIds: joined.group.memberIds, memberIds: [owner.userId], revision: joined.group.revision,
    });
    expect(released.group.memberIds).toEqual([owner.userId]);
    expect((await api.create(alice, projectId, { name: "自己的组", memberIds: [alice.userId] })).group.memberIds).toEqual([alice.userId]);
  });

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

  it("persists the submitted group details and only assigns existing project members", async () => {
    const details = { name: "访谈小组", scenario: "教学", task: "记录反馈", description: "观察课堂", tags: ["反馈"], cover: "data:image/jpeg;base64,/9j/2Q==" };
    const { group } = await api.create(owner, projectId, { ...details, memberIds: [alice.userId, bob.userId] });
    expect(group).toMatchObject(details);
    const read = await api.read(alice, projectId, group.id);
    expect(read.group).toMatchObject({ ...details, memberIds: [alice.userId, bob.userId] });
    expect(read.memberNames).toHaveLength(2);
    await expect(api.create(owner, projectId, { name: "越权", memberIds: [outsider.userId] })).rejects.toMatchObject({ status: 400 });
  });


  it("edits the profile and roster in one revision, keeping workshop data and permissions separate", async () => {
    const { group } = await api.create(alice, projectId, { name: "原组", tags: ["旧标签"] });
    const data = snapshot(group.id);
    const saved = await api.save(alice, projectId, group.id, data);
    const change = {
      name: "访谈组", tags: ["设计"], cover: "data:image/jpeg;base64,/9j/2Q==", task: "访谈",
      revision: saved.group.revision, previousMemberIds: group.memberIds, memberIds: [bob.userId],
    };
    await expect(api.edit(alice, projectId, group.id, change)).rejects.toMatchObject({ status: 403 });
    await expect(api.edit(owner, projectId, group.id, { ...change, memberIds: [outsider.userId] })).rejects.toMatchObject({ status: 400 });
    await expect(api.edit(owner, projectId, group.id, { ...change, previousMemberIds: [] })).rejects.toMatchObject({ status: 409 });
    await expect(api.edit(owner, projectId, group.id, { ...change, workshop: null })).rejects.toMatchObject({ status: 400 });
    expect((await api.read(owner, projectId, group.id)).group).toEqual(saved.group);
    const result = await api.edit(owner, projectId, group.id, change);
    expect(result.group).toMatchObject({
      name: change.name, tags: change.tags, task: change.task, cover: change.cover, memberIds: [bob.userId],
      completedSteps: 3, revision: change.revision + 1,
    });
    await expect(api.read(alice, projectId, group.id)).rejects.toMatchObject({ status: 403 });
    expect((await api.read(bob, projectId, group.id)).workshop).toEqual(data.workshop);
    await expect(api.edit(owner, projectId, group.id, change)).rejects.toMatchObject({ status: 409 });
    const cleared = await api.edit(owner, projectId, group.id, {
      name: change.name, tags: [], revision: result.group.revision, memberIds: [bob.userId], previousMemberIds: [bob.userId],
    });
    expect(cleared.group.cover).toBeUndefined();
    expect(cleared.group.tags).toEqual([]);
    expect(cleared.group.task).toBeUndefined();
    expect(cleared.group.revision).toBe(result.group.revision + 1);
    expect((await groupNotices()).map(n => n.user_id)).toEqual([bob.userId]);
  });

  it("preserves protected assignments and rejects conflicting edits without a partial rename", async () => {
    await asApp(orgId, c => c.query(
      "UPDATE general_project_members SET aidt_admin=true WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
      [orgId, projectId, alice.userId],
    ));
    const { group } = await api.create(owner, projectId, { name: "原组", memberIds: [owner.userId] });
    await api.create(bob, projectId, { name: "二组" });
    const edit = (memberIds: string[]) => api.edit(alice, projectId, group.id, {
      name: "新组", previousMemberIds: group.memberIds, memberIds, revision: group.revision,
    });
    await expect(edit([])).rejects.toMatchObject({ status: 403 });
    await expect(edit([owner.userId, bob.userId])).rejects.toMatchObject({ status: 409 });
    expect((await api.read(owner, projectId, group.id)).group.name).toBe("原组");
    expect((await edit([owner.userId])).group).toMatchObject({ name: "新组", canOpen: false });
    await expect(api.read(alice, projectId, group.id)).rejects.toMatchObject({ status: 403 });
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
    expect(await groupNotices()).toEqual([]);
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
    await expect(api.edit(alice, projectId, a.id, {
      name: "改名", revision: current.group.revision, previousMemberIds: a.memberIds, memberIds: a.memberIds,
    })).rejects.toMatchObject({ status: 403 });
    await expect(api.create(owner, projectId, {name:"三组"})).rejects.toMatchObject({ status: 403 });
    expect(await api.read(owner, projectId, a.id)).toEqual(current);
  });
});

function generation(userId = alice.userId) {
  const binding = { modelId: "workspacex-cloud", provider: "WorkspaceX" };
  return {
    revision: 0, instruction: "请帮助小组核对命题", prompt: "学生如何寻找自习室？",
    cloud: {
      ...binding, enabled: true, preset: "hybrid-cn", slotId: "chat.reasoning",
      selectionMode: "explicit-user", explicitUserCloudConsent: true, explicitPrivacyOverride: false,
      authorizationBinding: { ...binding, userId },
    },
  };
}

function managedController(options: {
  productQuota?: boolean;
  completion?: ModelCallCompletion;
  beforeDispatch?: () => Promise<void>;
  afterDispatch?: () => Promise<void>;
  startRequest?: TokenUsageMeterPort["startRequest"];
} = {}) {
  const startRequest = vi.fn(options.startRequest ?? (async () => {}));
  const record = vi.fn(async () => {});
  const dispatched = vi.fn();
  const adapter: ModelCallPort = {
    supportsRequestAccounting: () => true,
    async complete(input) {
      const requestId = randomUUID(), startedAt = new Date().toISOString();
      await options.beforeDispatch?.();
      await input.beforeProviderDispatch!({
        requestId, modelId: input.modelId, modelProvider: input.modelProvider,
        serializedBody: input.user, outputTokenLimit: input.outputTokenLimit,
      });
      await input.onProviderRequest!({ phase: "started", requestId, startedAt });
      dispatched(input);
      await input.onProviderRequest!({
        phase: "terminal", requestId, startedAt, endedAt: new Date().toISOString(),
        outcome: "succeeded", usage: { total: 42 },
      });
      await options.afterDispatch?.();
      return options.completion ?? { text: "请说明时间段和想找自习室的地点。" };
    },
  };
  const managed = new AidtGroupsController(new AidtGroupsService(new PgAidtGroupRepository(db), () => true, {
    port: creditModelGateway(adapter, db, { startRequest, record }),
    provider: "configured", configuredId: "", productQuotaEnabled: Boolean(options.productQuota),
    orgModels: { findAnyPublished: async () => ({ provider: "configured", modelId: "published" }) },
  }));
  return { managed, startRequest, record, dispatched };
}

describe("managed AIDT group generation", () => {
  it("meters each authorized member or owner call with the principal and server model, leaving persistence to CAS", async () => {
    const { group } = await api.create(alice, projectId, { name: "研究组" });
    const { managed, startRequest, record, dispatched } = managedController();
    for (const actor of [alice, owner]) {
      const input = generation(actor.userId);
      await expect(managed.generate(actor, projectId, group.id, input)).resolves.toEqual({
        text: "请说明时间段和想找自习室的地点。", model: "published",
      });
      expect(startRequest).toHaveBeenLastCalledWith(orgId, expect.objectContaining({
        userId: actor.userId, callPurpose: "auxiliary", modelProvider: "configured", modelId: "published",
        maximumTokens: Buffer.byteLength(input.prompt) + 4096,
      }));
      expect(dispatched).toHaveBeenLastCalledWith(expect.objectContaining({
        system: input.instruction, user: input.prompt, executionMode: "text-only",
      }));
      expect(record).toHaveBeenLastCalledWith(orgId, expect.objectContaining({ userId: actor.userId, tokensTotal: 42 }));
    }
    expect(startRequest).toHaveBeenCalledTimes(2);
    expect((await api.read(alice, projectId, group.id)).group.revision).toBe(0);
  });

  it("rejects mismatched, automatic, local-only, cross-group, stale and archived requests before charging", async () => {
    const { group } = await api.create(alice, projectId, { name: "研究组" });
    const { managed, startRequest, dispatched } = managedController();
    const input = generation();
    for (const patch of [
      { explicitUserCloudConsent: false }, { selectionMode: "silent-fallback" },
      { preset: "local-only" }, { modelId: "client-model" },
      { authorizationBinding: { ...input.cloud.authorizationBinding, endpoint: "https://example.test" } },
    ]) {
      await expect(managed.generate(alice, projectId, group.id, { ...input, cloud: { ...input.cloud, ...patch } }))
        .rejects.toMatchObject({ status: 400 });
    }
    await expect(managed.generate(alice, projectId, group.id, generation(bob.userId))).rejects.toMatchObject({ status: 403 });
    await expect(managed.generate(bob, projectId, group.id, generation(bob.userId))).rejects.toMatchObject({ status: 403 });
    await expect(managed.generate(outsider, projectId, group.id, generation(outsider.userId))).rejects.toMatchObject({ status: 404 });
    await expect(managed.generate(alice, projectId, group.id, { ...input, revision: 1 })).rejects.toMatchObject({ status: 409 });
    await asApp(orgId, c => c.query("UPDATE projects SET status='archived' WHERE id=$1", [projectId]));
    await expect(managed.generate(alice, projectId, group.id, input)).rejects.toMatchObject({ status: 403 });
    expect(startRequest).not.toHaveBeenCalled();
    expect(dispatched).not.toHaveBeenCalled();
  });

  it("blocks when credit or accounting is unavailable and never returns a template", async () => {
    const { group } = await api.create(alice, projectId, { name: "研究组" });
    for (const code of ["credit_required", "credit_accounting_unavailable"] as const) {
      const { managed, dispatched } = managedController({
        startRequest: async () => { throw new CreditConsumptionError(code, "user", alice.userId); },
      });
      await expect(managed.generate(alice, projectId, group.id, generation())).rejects.toMatchObject({
        status: code === "credit_required" ? 402 : 503, response: { reasonCode: code.toUpperCase() },
      });
      expect(dispatched).not.toHaveBeenCalled();
    }
    const { managed, startRequest } = managedController({ productQuota: true });
    await expect(managed.generate(alice, projectId, group.id, generation())).rejects.toMatchObject({ status: 503 });
    expect(startRequest).not.toHaveBeenCalled();
  });

  it("does not present a partial or empty completion as a model result", async () => {
    const { group } = await api.create(alice, projectId, { name: "研究组" });
    for (const completion of [{ text: "一半", truncated: true }, { text: " " }]) {
      const { managed, record } = managedController({ completion });
      await expect(managed.generate(alice, projectId, group.id, generation())).rejects.toMatchObject({
        status: 503, response: { reasonCode: "AIDT_GROUP_MODEL_UNAVAILABLE" },
      });
      expect(record).toHaveBeenCalledTimes(1);
    }
  });

  it("rechecks the revision before dispatch and group membership before disclosing output", async () => {
    const { group } = await api.create(alice, projectId, { name: "研究组" });
    const race = managedController({ beforeDispatch: async () => { await api.save(alice, projectId, group.id, snapshot(group.id)); } });
    await expect(race.managed.generate(alice, projectId, group.id, generation())).rejects.toMatchObject({ status: 409 });
    expect(race.startRequest).not.toHaveBeenCalled();
    const removal = managedController({ afterDispatch: async () => {
      await api.members(owner, projectId, group.id, { revision: 1, previousMemberIds: [alice.userId], memberIds: [] });
    } });
    await expect(removal.managed.generate(alice, projectId, group.id, { ...generation(), revision: 1 }))
      .rejects.toMatchObject({ status: 403 });
    expect(removal.record).toHaveBeenCalledTimes(1);
  });
});

describe("AIDT workshop image ownership", () => {
  const dataUrl = "data:image/jpeg;base64," + Buffer.from([255, 216, 255, 224, 0, 255, 217]).toString("base64");
  function imageController() {
    const generate = vi.fn(async (_prompt: string, _format: string) => dataUrl);
    const images = new AidtGroupsController(new AidtGroupsService(new PgAidtGroupRepository(db), () => true,
      undefined, { generate, identity: new PgIdentityRepository(db) }));
    return { generate, images };
  }

  it.each([6, 9])("renders only the selected saved frame in a %i-panel storyboard", async count => {
    const { group } = await api.create(alice, projectId, { name: "小学" });
    const raw = snapshot(group.id);
    const frames = Array.from({ length: count }, (_, index) => ({
      index, title: "private", desc: "private", imagePrompt: "private", dataUrl,
    }));
    Object.assign(frames[count - 1]!, { title: "放学", desc: "校门口接孩子", imagePrompt: "低角度，黄昏" });
    Object.assign(raw.workshop.steps[4]!, {
      prototypeScenario: "storyboard", prototypeStyle: "水彩", activeStoryboardId: "v2", storyboardFrames: frames,
      storyboardGallery: [{ id: "v1", frames: [{ title: "private" }] }, { id: "v2", frames }],
    });
    await api.save(alice, projectId, group.id, raw);
    const { generate, images } = imageController();
    const input = { storyboardId: "v2", frameIndex: count - 1, iterationNote: "增加校车", revision: 1, explicitImageConsent: true };
    await expect(images.storyboardImage(alice, projectId, group.id, input)).resolves.toEqual({ dataUrl });
    expect(generate).toHaveBeenCalledTimes(1);
    const [prompt, format] = generate.mock.calls[0]!;
    expect(format).toBe("storyboard");
    for (const part of ["放学", "校门口接孩子", "低角度，黄昏", "水彩", "增加校车"]) expect(prompt).toContain(part);
    expect(prompt).not.toMatch(/private|组员|data:image|base64/i);
    expect((await api.read(alice, projectId, group.id)).group.revision).toBe(1);

    generate.mockResolvedValueOnce("https://fixture.invalid/provider-image");
    await expect(images.storyboardImage(alice, projectId, group.id, input)).rejects.toMatchObject({ status: 503 });
    generate.mockImplementationOnce(async () => {
      await api.save(alice, projectId, group.id, { ...raw, revision: 1 });
      return dataUrl;
    });
    await expect(images.storyboardImage(alice, projectId, group.id, input)).rejects.toMatchObject({ status: 409 });
  });

  it("refuses invalid, stale, unauthorized or confirmed storyboard requests before dispatch", async () => {
    const { group } = await api.create(alice, projectId, { name: "小学" });
    const raw = snapshot(group.id);
    const frames = [{ title: "进校门", desc: "小学生背书包" }, { title: "https://fixture.invalid", desc: "" }];
    Object.assign(raw.workshop.steps[4]!, {
      activeStoryboardId: "v1", storyboardFrames: frames, storyboardGallery: [{ id: "v1", frames }, { id: "v2", frames }],
    });
    await api.save(alice, projectId, group.id, raw);
    const { generate, images } = imageController();
    const input = { storyboardId: "v1", frameIndex: 0, revision: 1, explicitImageConsent: true };
    for (const invalid of [
      { storyboardId: "v2" }, { frameIndex: 1 }, { frameIndex: 2 }, { frameIndex: -1 }, { frameIndex: 0.5 },
      { frameIndex: 12 }, { explicitImageConsent: false }, { iterationNote: dataUrl }, { iterationNote: "a".repeat(1001) },
      { prompt: "override" }, { imageUrl: "https://fixture.invalid" }, { model: "override" },
    ]) {
      await expect(images.storyboardImage(alice, projectId, group.id, { ...input, ...invalid })).rejects.toMatchObject({ status: 400 });
    }
    await expect(images.storyboardImage(bob, projectId, group.id, input)).rejects.toMatchObject({ status: 403 });
    await expect(images.storyboardImage(alice, projectId, group.id, { ...input, revision: 0 })).rejects.toMatchObject({ status: 409 });
    raw.workshop.steps[4]!.confirmed = true;
    await api.save(alice, projectId, group.id, { ...raw, revision: 1 });
    await expect(images.storyboardImage(alice, projectId, group.id, { ...input, revision: 2 })).rejects.toMatchObject({ status: 400 });
    expect(generate).not.toHaveBeenCalled();
  });

  it("uses the saved role only and refuses stale, unauthorized or unconfirmed requests before dispatch", async () => {
    const { group } = await api.create(alice, projectId, { name: "小学" });
    const raw = snapshot(group.id);
    Object.assign(raw.workshop.steps[2]!, { confirmed: false, personaCandidates: [
      { id: "p1", name: "Private", role: "教师", summary: "private interview" },
    ] });
    await api.save(alice, projectId, group.id, raw);
    const { generate, images } = imageController();
    const input = { personaId: "p1", revision: 1, explicitImageConsent: true };
    for (const invalid of [{ revision: 0 }, { personaId: "unknown" }, { explicitImageConsent: false },
      { prompt: "override" }, { model: "override" }]) {
      await expect(images.portrait(alice, projectId, group.id, { ...input, ...invalid })).rejects.toThrow();
    }
    await expect(images.portrait(bob, projectId, group.id, input)).rejects.toMatchObject({ status: 403 });
    await expect(images.cover(alice, { name: "小学", userId: "other" })).rejects.toMatchObject({ status: 400 });
    expect(generate).not.toHaveBeenCalled();
    await expect(images.cover(alice, { name: "小学" })).resolves.toEqual({ dataUrl });
    await expect(images.portrait(alice, projectId, group.id, input)).resolves.toEqual({ dataUrl });
    expect(generate).toHaveBeenCalledWith(expect.stringContaining("小学"), "cover");
    expect(generate).toHaveBeenCalledWith(expect.stringContaining("教师"), "portrait");
    expect(JSON.stringify(generate.mock.calls)).not.toMatch(/private|组员/i);
    expect((await api.read(alice, projectId, group.id)).group.revision).toBe(1);
    generate.mockImplementationOnce(async () => {
      await api.save(alice, projectId, group.id, { ...raw, revision: 1 });
      return dataUrl;
    });
    await expect(images.portrait(alice, projectId, group.id, input)).rejects.toMatchObject({ status: 409 });
  });
});
