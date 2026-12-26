import { randomUUID } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { project } from "@repo/contracts";
import { AIDT_COVER_MAX_CHARS } from "@repo/contracts/aidt-cover";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { addOrgMember, asApp, ensureDatabase, migrateOnce, resetOrgs } from "../support/db";

const org = "aidt-edit-" + randomUUID();
const owner = "project-owner", collaborator = "project-admin", outsider = "org-admin";
const edit = project.operations.updateAidtProject;
const profile = project.PROJECT_CREATION_PROFILE_TAGS.aidt;
const initial = { name: "原项目", aidtCover: "data:image/jpeg;base64,/9j/2Q==", courseTag: "原标签" };
const change = { name: "新项目", aidtCover: null, courseTags: ["课程甲", "课程乙"] };
let app: NestExpressApplication, base: string, projectId: string;

function request(user: string, method: string, path: string, input?: unknown, orgId = org) {
  return fetch(base + path, {
    method, headers: { "x-kernel-test-principal": user + ":" + orgId, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}
async function create(aidt = true) {
  const response = await request(owner, "POST", "/projects", {
    orgId: org, kind: "general", blueprintVersionId: null,
    ...(aidt ? { ...initial, profile: "aidt" } : { name: "普通项目" }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}
function patch(fields: object, user = owner, id = projectId, orgId = org) {
  return request(user, edit.method, edit.path.replace(":projectId", id), { projectId: id, ...fields }, orgId);
}
async function readBack() {
  const response = await request(owner, "GET", "/projects?includeAidtCover=1&orgId=" + org);
  expect(response.status).toBe(200);
  return project.operations.listProjects.out.parse(await response.json()).find(item => item.id === projectId);
}

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  vi.stubEnv("KERNEL_ALLOW_TEST_PRINCIPAL", "1");
  vi.stubEnv("KERNEL_QUIET", "1");
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
}, 180_000);
beforeEach(async () => {
  await resetOrgs(org);
  await asApp(org, s => s.query("INSERT INTO organizations(id,name,kind) VALUES ($1,'AIDT','organization')", [org]));
  await addOrgMember(org, owner, "consultant", null);
  await addOrgMember(org, collaborator, "consultant", null);
  await addOrgMember(org, outsider, "admin", null);
  projectId = await create();
});
afterAll(async () => {
  await app?.close();
  await resetOrgs(org);
  vi.unstubAllEnvs();
});

it("round-trips a full thumbnail, name and only course labels while preserving the project and its course link", async () => {
  const course = randomUUID();
  await asApp(org, async s => {
    await s.query("INSERT INTO project_tags(org_id,project_id,tag) VALUES ($1,$2,'自定义')", [org, projectId]);
    await s.query("INSERT INTO aidt_courses(id,org_id,name,created_by,create_operation_id) VALUES ($1,$2,'设计课',$3,$4)", [course, org, owner, randomUUID()]);
    await s.query("INSERT INTO aidt_course_groups(org_id,project_id,course_id,linked_by) VALUES ($1,$2,$3,$4)", [org, projectId, course, owner]);
  });
  const prefix = "data:image/jpeg;base64,";
  const bytes = Math.floor((AIDT_COVER_MAX_CHARS - prefix.length) / 4) * 3;
  const aidtCover = prefix + Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(bytes - 5), Buffer.from([255, 217])]).toString("base64");
  const saved = await patch({ name: " 新项目 ", aidtCover, courseTags: [" 课程甲 ", "课程乙", "课程甲"] });
  expect(saved.status).toBe(200);
  expect(edit.out.parse(await saved.json())).toEqual({ id: projectId, ...change, aidtCover });
  const updated = await readBack();
  expect(updated).toMatchObject({ name: change.name, aidtCover });
  expect(updated?.tags.sort()).toEqual([profile, "自定义", ...change.courseTags.map(project.encodeAidtCourseTag)].sort());
  expect((await patch({ ...change, courseTags: [] })).status).toBe(200);
  const cleared = await readBack();
  expect(cleared?.aidtCover).toBeUndefined();
  expect(cleared?.tags.sort()).toEqual([profile, "自定义"].sort());
  const links = await asApp(org, s => s.query("SELECT course_id FROM aidt_course_groups WHERE org_id=$1 AND project_id=$2", [org, projectId]));
  expect(links.rows).toEqual([{ course_id: course }]);
});

it("preserves another tab's cover and course edits when saving a name-only patch", async () => {
  const secondTab = await readBack();
  expect(secondTab).toMatchObject({ name: initial.name, aidtCover: initial.aidtCover });
  const course = "课程甲";
  const firstSave = await patch({ aidtCover: null, courseTags: [course] });
  expect(firstSave.status).toBe(200);
  const latest = { id: projectId, name: initial.name, aidtCover: null, courseTags: [course] };
  expect(edit.out.parse(await firstSave.json())).toEqual(latest);

  const name = secondTab!.name + "（已改名）";
  const secondSave = await patch({ name });
  expect(secondSave.status).toBe(200);
  expect(edit.out.parse(await secondSave.json())).toEqual({ ...latest, name });
  const saved = await readBack();
  expect(saved?.aidtCover).toBeUndefined();
  expect(saved?.name).toBe(name);
  expect(saved?.tags.sort()).toEqual([profile, project.encodeAidtCourseTag(course)].sort());

  const replaced = await patch({ aidtCover: initial.aidtCover });
  expect(edit.out.parse(await replaced.json())).toEqual({ ...latest, name, aidtCover: initial.aidtCover });
  const cleared = await patch({ courseTags: [] });
  expect(edit.out.parse(await cleared.json())).toEqual({ id: projectId, name, aidtCover: initial.aidtCover, courseTags: [] });
  expect(await readBack()).toMatchObject({ name, aidtCover: initial.aidtCover, tags: [profile] });
});

it("denies delegated roster admins, org observers, cross-org calls, ordinary projects and archived edits", async () => {
  await asApp(org, s => s.query(`INSERT INTO general_project_members(org_id,project_id,user_id,role,aidt_admin)
    VALUES ($1,$2,$3,'collaborator',true)`, [org, projectId, collaborator]));
  expect((await patch(change, collaborator)).status).toBe(403);
  expect((await patch(change, outsider)).status).toBe(403);
  expect((await patch(change, owner, projectId, "other-org")).status).toBe(403);
  expect((await patch(change, owner, await create(false))).status).toBe(404);
  await asApp(org, s => s.query("UPDATE projects SET status='archived' WHERE org_id=$1 AND id=$2", [org, projectId]));
  expect((await patch(change)).status).toBe(404);
  expect(await readBack()).toMatchObject({ name: initial.name, aidtCover: initial.aidtCover });
});

it("rejects malformed and over-capacity edits without partially renaming or clearing the cover", async () => {
  expect((await patch({})).status).toBe(400);
  expect((await patch({ name: change.name, projectId: undefined })).status).toBe(400);
  for (const invalid of [{ name: " " }, { aidtCover: "https://example.org/x" }, { courseTags: [" "] },
    { tags: ["override"] }, { projectId: "different" }]) {
    expect((await patch({ ...change, ...invalid })).status).toBe(400);
  }
  await asApp(org, s => s.query("INSERT INTO project_tags(org_id,project_id,tag) VALUES ($1,$2,'自定义')", [org, projectId]));
  const tooMany = await patch({ ...change, courseTags: Array.from({ length: project.PROJECT_TAGS_MAX - 1 }, (_, i) => "课程" + i) });
  expect(tooMany.status).toBe(400);
  expect(await tooMany.json()).toMatchObject({ reasonCode: "PROJECT_TAG_LIMIT_EXCEEDED" });
  const unchanged = await readBack();
  expect(unchanged).toMatchObject({ name: initial.name, aidtCover: initial.aidtCover });
  expect(unchanged?.tags.sort()).toEqual([profile, "自定义", project.encodeAidtCourseTag(initial.courseTag)].sort());
});
