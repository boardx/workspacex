import { interview } from "@repo/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { createDigitalInterviewDraft } from "../../src/application/interview/create-digital-interview-draft";
import { PgDigitalInterviewRepository } from "../../src/infrastructure/interview/pg-digital-interview-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { toOrgId } from "../../src/domain/org-id";
import { addOrgMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";

process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
process.env.KERNEL_QUIET = "1";

const ORG = "org-interview-studio";
const OTHER_ORG = "org-interview-studio-other";
const USER = "user-interview-studio";
const auth = { "x-kernel-test-principal": `${USER}:${ORG}` };
let app: NestExpressApplication;
let base: string;
let db: PgDatabase;

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  db = new PgDatabase(appConfig());
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  await resetOrgs(ORG, OTHER_ORG);
  await db?.close();
});

describe("private digital interview studio", () => {
  const id = "itv-studio-draft";
  const data: interview.DigitalInterviewStudioData = {
    mode: "real", title: "采购决策", tags: ["采购"], stage: "review", brief: "谁负责评估？",
    summary: { people: 2, done: 1, total: 2, recordings: 1, roster: "P01、P02" },
    payload: { common: ["如何评估？"], people: [{ id: "P01", answers: ["私有答复"] }, { id: "P02" }] },
  };
  const request = (path: string, body?: unknown, principal = auth["x-kernel-test-principal"]) =>
    fetch(`${base}/interviews/${path}`, {
      method: body === undefined ? "GET" : "PUT",
      headers: { "x-kernel-test-principal": principal, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const path = `digital/${id}/studio`;

  beforeEach(async () => {
    await resetOrgs(ORG, OTHER_ORG);
    await seedOrg({ orgId: ORG, projectId: "proj-interview-studio" });
    await addOrgMember(ORG, USER, "consultant", null);
    await seedOrg({ orgId: OTHER_ORG, projectId: "proj-interview-studio-other" });
    await createDigitalInterviewDraft(
      { repo: new PgDigitalInterviewRepository(db), ids: { next: () => id } },
      {
        orgId: toOrgId(ORG), actorId: USER,
        scope: { kind: "none", projectId: null, researchProjectId: null },
        name: "第一场", tags: ["采购"], topic: "谁拥有采购否决权",
      },
    );
  });

  it.each(["sim", "real"] as const)("creates a %s interview over HTTP and restores both identity and studio after saving", async mode => {
    const scope = mode === "sim"
      ? { kind: "project", projectId: "proj-interview-studio", researchProjectId: null }
      : { kind: "none", projectId: null, researchProjectId: null };
    const draft = { name: "访谈设计", tags: [], scope, requestId: "studio-create-" + mode };
    const created = await fetch(base + "/interviews/digital", {
      method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(draft),
    });
    expect(created.status).toBe(201);
    const identity = interview.DigitalInterviewWorkflowView.parse(await created.json());
    const details = "digital/" + identity.interviewId;
    expect(await (await request(details)).json()).toMatchObject({ name: draft.name, tags: [], scope, version: 1 });
    const record = { ...data, mode, title: draft.name, tags: [], stage: mode + "-people", payload: {} };
    const saved = await request(details + "/studio", { expectedVersion: 0, data: record });
    expect(saved.status).toBe(200);
    expect(await (await request(details)).json()).toMatchObject({ name: draft.name, tags: [], scope, version: 1 });
    expect(await (await request(details + "/studio")).json()).toEqual({ version: 1, data: record });
  });

  it("keeps studio revisions independent, projects cards without transcripts and sorts by last edit", async () => {
    expect(await (await request(path)).json()).toEqual({ version: 0, data: null });
    const repo = new PgDigitalInterviewRepository(db);
    await createDigitalInterviewDraft({ repo, ids: { next: () => "itv-studio-second" } }, {
      orgId: toOrgId(ORG), actorId: USER, scope: { kind: "none", projectId: null, researchProjectId: null },
      name: "第二场", tags: ["采购"], topic: "测试排序",
    });
    expect((await (await request("digital")).json()).items[0].interviewId).toBe("itv-studio-second");
    expect((await request(path, { data, expectedVersion: 1 })).status).toBe(409);
    const created = await request(path, { data, expectedVersion: 0 });
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({ version: 1, data });
    expect((await request(path, { data, expectedVersion: 0 })).status).toBe(409);
    const next = { ...data, stage: "report", payload: { ...data.payload, text: "长转录".repeat(15_000) } };
    const saves = await Promise.all([0, 1].map(() => request(path, { data: next, expectedVersion: 1 })));
    expect(saves.map(response => response.status).sort()).toEqual([200, 409]);
    const read = await request(path);
    expect(read.headers.get("cache-control")).toContain("no-store");
    expect(await read.json()).toEqual({ version: 2, data: next });
    const { payload: _private, ...card } = next;
    expect(await (await request("digital-studios")).json()).toEqual({ items: [{ interviewId: id, version: 2, data: card }] });
    const history = await (await request("digital")).json();
    expect(history.items[0]).toMatchObject({ interviewId: id, status: "draft" });
    expect(JSON.stringify(history)).not.toContain("私有答复");
    const original = await (await request(`digital/${id}/markdown`)).json();
    expect(original).toMatchObject({ version: 1, documents: [] });
    expect(JSON.stringify(original)).not.toContain("私有答复");
  });

  it("keeps simulated questions private and requires authentication and active membership", async () => {
    expect((await fetch(`${base}/interviews/${path}`)).status).toBe(401);
    const sim = { ...data, mode: "sim", payload: { selected: [0], items: [{ id: "q1", owner: 0, text: "怎样验证？" }] } };
    const response = await request(path, { expectedVersion: 0, data: sim });
    expect(await response.json()).toEqual({ version: 1, data: sim });
    expect(await (await request(path)).json()).toEqual({ version: 1, data: sim });
    await db.withTenant(toOrgId(ORG), tx => tx.query(
      "DELETE FROM org_memberships WHERE org_id=$1 AND user_id=$2", [ORG, USER],
    ));
    expect((await request(path)).status).toBe(404);
    expect((await request(path, { expectedVersion: 1, data: sim })).status).toBe(404);
    expect(await (await request("digital-studios")).json()).toEqual({ items: [] });
  });

  it("denies collaborators, other organizations and archived sessions without disclosing existence", async () => {
    const colleague = "studio-other-member";
    await addOrgMember(ORG, colleague, "consultant", null);
    await addOrgMember(OTHER_ORG, USER, "consultant", null);
    await db.withTenant(toOrgId(ORG), tx => tx.query(
      "INSERT INTO interview_collaborators (org_id, interview_id, user_id, added_by) VALUES ($1,$2,$3,$4)",
      [ORG, id, colleague, USER],
    ));
    const viewer = `${colleague}:${ORG}`;
    const before = (await (await request("digital", undefined, viewer)).json()).items.find((row: { interviewId: string }) => row.interviewId === id);
    expect(before).toMatchObject({ interviewId: id, canManage: false });
    expect((await request(path, { data, expectedVersion: 0 })).status).toBe(200);
    for (const actor of [viewer, `${USER}:${OTHER_ORG}`]) {
      expect(await (await request("digital-studios", undefined, actor)).json()).toEqual({ items: [] });
      for (const body of [undefined, { data, expectedVersion: 1 }]) {
        const denied = await request(path, body, actor);
        expect(denied.status).toBe(404);
        expect(await denied.text()).not.toContain("私有答复");
      }
    }
    expect((await (await request("digital", undefined, viewer)).json()).items).toContainEqual(before);
    expect((await request("digital/nonexistent/studio")).status).toBe(404);
    await new PgDigitalInterviewRepository(db).archive({ orgId: toOrgId(ORG), actorId: USER, interviewId: id });
    expect((await request(path)).status).toBe(404);
    expect((await request(path, { data, expectedVersion: 1 })).status).toBe(404);
    expect(await (await request("digital-studios")).json()).toEqual({ items: [] });
  });

  it("rejects invalid request envelopes, spoofed actors and excessive transcript size", async () => {
    for (const body of [
      { expectedVersion: 0, data, actorId: "another-user" },
      { expectedVersion: -1, data },
      { expectedVersion: 0, data: { ...data, mode: "other" } },
      { expectedVersion: 0, data: { ...data, payload: [] } },
      { expectedVersion: 0, data: { ...data, payload: { note: "\u0000" } } },
    ]) expect((await request(path, body)).status).toBe(400);
    const text = "x".repeat(interview.DIGITAL_INTERVIEW_STUDIO_MAX_BYTES);
    expect((await request(path, { expectedVersion: 0, data: { ...data, payload: { text } } })).status).toBe(413);
    expect(await (await request(path)).json()).toEqual({ version: 0, data: null });
  });
});
