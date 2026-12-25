import type { NestExpressApplication } from "@nestjs/platform-express";
import { SkillReviewPage } from "@repo/contracts/ai-catalog-admin";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  addCredential, addOrgMember, asOwner, ensureDatabase, migrateOnce, resetOrgs, seedOrg,
} from "../support/db";

const orgA = "org-review-page-a";
const orgB = "org-review-page-b";
const ops = "review-page-ops";
const authorA = "review-page-author-a";
const authorB = "review-page-author-b";
const path = "/platform/ai-catalog/reviews";
const counts = { pending: 20, approved: 1, rejected: 1 };
let app: NestExpressApplication;
let base: string;

function request(user: string, route: string, body?: unknown, org = orgA) {
  return fetch(base + route, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-kernel-test-principal": `${user}:${org}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function page(params: Record<string, string> = {}) {
  const query = new URLSearchParams({ kind: "skill", search: "ReviewList", ...params });
  const response = await request(ops, `${path}?${query}`);
  expect(response.status).toBe(200);
  return SkillReviewPage.parse(await response.json());
}

async function submit(index: number, kind: "skill" | "agent" = "skill") {
  const [org, author] = index % 2 ? [orgB, authorB] as const : [orgA, authorA] as const;
  const catalog = `/organizations/${org}/ai-catalog`;
  const name = `ReviewList ${index === 1 ? "计划%_Ｂ" : index}`;
  const input = kind === "skill"
    ? { name, stableName: `review-list-${index}`, description: "A skill", content: "# Frozen" }
    : { name, description: "An agent", instructions: "Answer questions", modelId: null };
  const created = await request(author, catalog, { kind, input }, org);
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const published = await request(author, `${catalog}/${kind}/${id}/publish`, { audience: "all" }, org);
  expect(published.status).toBe(201);
  return id as string;
}

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  for (const orgId of [orgA, orgB, "org-platform"]) {
    await seedOrg({ orgId, projectId: `${orgId}-review-page` });
  }
  await addOrgMember(orgA, authorA, "admin", null);
  await addOrgMember(orgB, authorB, "admin", null);
  await addCredential(ops, "review-page@example.test", "Operator");
  vi.stubEnv("PLATFORM_SUPERUSER_EMAILS", "review-page@example.test");
  vi.stubEnv("KERNEL_ALLOW_TEST_PRINCIPAL", "1");
  vi.stubEnv("KERNEL_QUIET", "1");
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();

  for (let index = 0; index < 22; index++) {
    const entityId = await submit(index);
    if (index > 1) continue;
    const [row] = (await page({ search: entityId })).entries;
    const decision = index === 0 ? { decision: "approve" } : { decision: "return", reason: "Revise" };
    expect((await request(ops, `${path}/${row!.id}`, decision)).status).toBe(201);
  }
  await submit(22, "agent");
  const returned = await submit(23, "agent");
  const [row] = (await page({ kind: "agent", search: returned })).entries;
  expect((await request(ops, `${path}/${row!.id}`, { decision: "return", reason: "Clarify" })).status).toBe(201);
}, 240_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.close();
  await asOwner(c => c.query("DELETE FROM ai_catalog_submissions WHERE org_id IN ($1,$2)", [orgA, orgB]));
  await resetOrgs(orgA, orgB, "org-platform");
});

it("pages all Skill submissions across organizations, pending first, excluding Agents", async () => {
  const first = await page();
  expect(first.counts).toEqual(counts);
  expect(first.entries).toHaveLength(20);
  expect(first.entries.every(row => row.kind === "skill" && row.status === "pending")).toBe(true);
  expect(new Set(first.entries.map(row => row.orgId))).toEqual(new Set([orgA, orgB]));
  expect(first.nextCursor).toBeTruthy();
  const last = await page({ cursor: first.nextCursor! });
  expect(last.counts).toEqual(counts);
  expect(last.entries.map(row => row.status).sort()).toEqual(["approved", "rejected"]);
  expect(last.nextCursor).toBeNull();
  expect(new Set([...first.entries, ...last.entries].map(row => row.id)).size).toBe(22);
});

it("pages Agent reviews across organizations with independent counters and no Skill rows", async () => {
  const query = { kind: "agent", limit: "1" };
  const agentCounts = { pending: 1, approved: 0, rejected: 1 };
  expect(await page({ ...query, countsOnly: "true" })).toEqual({
    entries: [], nextCursor: null, counts: agentCounts,
  });
  const first = await page(query);
  expect(first.entries).toMatchObject([{ kind: "agent", status: "pending", orgId: orgA }]);
  expect(first.counts).toEqual(agentCounts);
  expect(first.nextCursor).toBeTruthy();
  const last = await page({ ...query, cursor: first.nextCursor! });
  expect(last.entries).toMatchObject([{ kind: "agent", status: "rejected", orgId: orgB }]);
  expect(last.nextCursor).toBeNull();
  expect(await page({ ...query, status: "rejected" })).toEqual(last);
});

it("filters before pagination, preserves cross-status counts and searches literal normalized terms", async () => {
  const returned = await page({ status: "rejected" });
  expect(returned.counts).toEqual(counts);
  expect(returned.entries).toHaveLength(1);
  const row = returned.entries[0]!;
  expect(row).toMatchObject({ submittedBy: authorB, orgId: orgB, rejectionReason: "Revise" });
  const search = `ＲＥＶＩＥＷｌｉｓｔ   计划%_b\t${authorB} ${orgB} ${row.versionId}`;
  expect((await page({ search })).entries).toEqual([row]);
  expect((await page({ search: "ReviewList %_" })).entries).toEqual([row]);
  expect(await page({ search, status: "approved" })).toEqual({
    entries: [], nextCursor: null, counts: { pending: 0, approved: 0, rejected: 1 },
  });
});

it("restricts both submissions and counters to platform operators", async () => {
  expect(await page({ countsOnly: "true" })).toEqual({ counts, entries: [], nextCursor: null });
  for (const kind of ["skill", "agent"]) {
    for (const suffix of ["", "&countsOnly=true"]) {
      expect((await request(authorA, `${path}?kind=${kind}${suffix}`)).status).toBe(403);
    }
  }
});
