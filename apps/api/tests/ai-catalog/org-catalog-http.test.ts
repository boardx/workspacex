import { randomUUID } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Entry, OrganizationList, Page, Review } from "@repo/contracts/ai-catalog-admin";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { z } from "zod";
import { resetCredentials } from "../support/auth";
import {
  addCredential, addOrgMember, asOwner, ensureDatabase, migrateOnce, resetOrgs, seedOrg,
} from "../support/db";

type Query = z.infer<typeof OrganizationList>;
const org = "org-directory-http";
const other = "org-directory-other";
const admin = "directory-admin";
const peer = "directory-second-admin";
const member = "directory-member";
const ops = "directory-ops";
const email = "directory-ops@example.test";
const local = `/organizations/${org}/ai-catalog`;
const platform = "/platform/ai-catalog";
let app: NestExpressApplication;
let base: string;
let otherTeam: string;

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  for (const orgId of [org, other, "org-platform"]) {
    const fixture = await seedOrg({ orgId, projectId: `${orgId}-directory-project` });
    if (orgId === org) otherTeam = fixture.teams.energy!;
  }
  await addOrgMember(org, admin, "admin", null);
  await addOrgMember(org, peer, "admin", null);
  await addOrgMember(org, member, "consultant", null);
  await addCredential(ops, email, "Operator");
  vi.stubEnv("PLATFORM_SUPERUSER_EMAILS", email);
  vi.stubEnv("KERNEL_ALLOW_TEST_PRINCIPAL", "1");
  vi.stubEnv("KERNEL_QUIET", "1");
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
}, 240_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.close();
  await asOwner(c => c.query("DELETE FROM ai_catalog_submissions WHERE org_id=$1", [org]));
  await resetOrgs(org, other, "org-platform");
  await resetCredentials([ops], [email]);
});

function request(user: string, path: string, body?: unknown, method = body ? "POST" : "GET") {
  return fetch(base + path, {
    method,
    headers: { "content-type": "application/json", "x-kernel-test-principal": `${user}:${org}` },
    body: JSON.stringify(body),
  });
}

async function write(user: string, path: string, body: unknown, patch = false) {
  const res = await request(user, path, body, patch ? "PATCH" : "POST");
  expect(res.status).toBe(patch ? 200 : 201);
  return Entry.parse(await res.json());
}

function definition(kind: Query["kind"], name: string, description = "Catalog fixture") {
  const input = kind === "agent"
    ? { name, description, instructions: "Prepare a report.", modelId: null }
    : { name, description, stableName: name, content: "# Prepare a report" };
  return { kind, input };
}

async function entries(kind: Query["kind"], view?: Query["view"]) {
  const query = new URLSearchParams({ kind, ...(view ? { view } : {}) });
  const rows: z.infer<typeof Entry>[] = [];
  const cursors = new Set<string>();
  for (;;) {
    const res = await request(admin, `${local}?${query}`);
    expect(res.status).toBe(200);
    const page = Page.parse(await res.json());
    expect(page.entries.length).toBeLessThanOrEqual(20);
    rows.push(...page.entries);
    if (!page.nextCursor) break;
    expect(page.entries).toHaveLength(20);
    expect(cursors.has(page.nextCursor)).toBe(false);
    cursors.add(page.nextCursor);
    query.set("cursor", page.nextCursor);
  }
  expect(new Set(rows.map(row => `${row.entityType}:${row.id}`)).size).toBe(rows.length);
  return rows;
}

it.each(["skill", "agent"] as const)("filters the complete authorized %s catalog before paging", async kind => {
  const create = (user: string) => write(user, user === ops ? platform : local, definition(kind, randomUUID()));
  const drafts = new Set<string>();
  for (let i = 0; i < 21; i++) drafts.add((await create(admin)).id);
  const privateDraft = await create(peer);
  const internal = await create(peer);
  await write(peer, `${local}/${kind}/${internal.id}/publish`, { audience: "internal" });
  const restricted = await create(ops);
  await write(ops, `${platform}/${kind}/${restricted.id}/publish`, { audience: "organizations", targetOrgIds: [other] });
  const offered = await create(ops);
  const path = `${platform}/${kind}/${offered.id}`;
  const released = await write(ops, `${path}/publish`, { audience: "all" });

  const all = await entries(kind);
  const ids = all.map(row => row.id);
  expect(ids).toEqual(expect.arrayContaining([...drafts, internal.id, offered.id]));
  expect(ids).not.toContain(privateDraft.id);
  expect(ids).not.toContain(restricted.id);
  expect((await entries(kind, "all")).map(row => row.id)).toEqual(ids);
  const mine = await entries(kind, "drafts");
  expect(mine.map(row => row.id)).toEqual(ids.filter(id => drafts.has(id)));
  expect(mine.every(row => row.authoredByMe)).toBe(true);

  const active = async () => (await entries(kind, "library")).map(row => row.id);
  const available = async () => (await entries(kind, "public")).map(row => row.id);
  const library = await active();
  const offers = await available();
  expect(library).toContain(internal.id);
  expect(library).not.toContain(offered.id);
  expect(offers).toContain(offered.id);
  expect(offers).not.toContain(restricted.id);
  for (const subset of [library, offers]) {
    expect(subset).toEqual(ids.filter(id => subset.includes(id)));
    expect(subset.some(id => drafts.has(id))).toBe(false);
  }
  const memberCatalog = `/organizations/${org}/public-ai-catalog`;
  const usage = async (enabled: boolean, tenantDisabled: boolean) => {
    const memberPage = await request(member, `${memberCatalog}?kind=${kind}`);
    const expected = { tenantEnabled: enabled, tenantDisabled };
    const published = Page.parse(await memberPage.json()).entries;
    expect(published.find(row => row.id === offered.id)).toMatchObject(expected);
    expect((await entries(kind)).find(row => row.id === offered.id)).toMatchObject(expected);
    if (!enabled) {
      expect((await entries(kind, "public")).find(row => row.id === offered.id)).toMatchObject(expected);
    }
  };
  const disable = () => request(admin, `${memberCatalog}/disable`, {
    kind, id: offered.id, versionId: released.versionId,
  });
  const enable = () => request(admin, `${memberCatalog}/enable`, {
    kind, id: offered.id, versionId: released.versionId, idempotencyKey: randomUUID(),
  });
  expect(await (await disable()).json()).toEqual({ disabled: false });
  await usage(false, false);
  expect((await enable()).status).toBe(201);
  await usage(true, false);
  expect(await (await disable()).json()).toEqual({ disabled: true });
  await usage(false, true);
  expect((await enable()).status).toBe(201);
  await usage(true, false);
  expect(await active()).toContain(offered.id);
  expect(await available()).not.toContain(offered.id);
  await write(ops, path, definition(kind, offered.name, "Revised description"), true);
  await write(ops, `${path}/publish`, { audience: "all" });
  // The pinned version still works while a newer one can be enabled.
  await usage(true, false);
  expect(await active()).toContain(offered.id);
  expect(await available()).toContain(offered.id);
  expect((await entries(kind)).filter(row => row.id === offered.id)).toHaveLength(1);
  if (kind === "agent") {
    await write(ops, path, definition(kind, "Restricted update", "New audience only"), true);
    await write(ops, `${path}/publish`, { audience: "organizations", targetOrgIds: [other] });
    const pinned = (await entries(kind, "library")).find(row => row.id === offered.id);
    expect(pinned).toMatchObject({ tenantEnabled: true, versionId: released.versionId });
    expect(pinned?.name).not.toBe("Restricted update");
    expect(pinned?.description).not.toBe("New audience only");
  }
}, 60_000);

it("does not list a team-only Skill for an administrator outside that team", async () => {
  const draft = await write(peer, local, definition("skill", randomUUID()));
  await write(peer, `${local}/skill/${draft.id}/publish`, { audience: "internal" });
  expect((await entries("skill", "library")).some(row => row.id === draft.id)).toBe(true);
  const updated = await asOwner(c => c.query(
    "UPDATE capability_listings SET scope='team-only',owner_team_id=$3 WHERE org_id=$1 AND id=$2",
    [org, draft.id, otherTeam],
  ));
  expect(updated.rowCount).toBe(1);
  for (const view of ["all", "library"] as const) {
    expect((await entries("skill", view)).some(row => row.id === draft.id)).toBe(false);
  }
});

it("keeps a private Agent revision and an approved offer on one authored row", async () => {
  const draft = await write(admin, local, definition("agent", "Submitted agent"));
  const path = `${local}/agent/${draft.id}`;
  const frozen = await write(admin, `${path}/publish`, { audience: "all" });
  expect((await entries("agent", "drafts")).some(row => row.id === draft.id)).toBe(false);
  await write(admin, path, definition("agent", "Private revision"), true);
  expect((await entries("agent", "drafts")).find(row => row.id === draft.id)).toMatchObject({ hasDraft: true });
  const queue = await request(ops, `${platform}/reviews`);
  const review = Review.array().parse((await queue.json()).entries).find(row => row.entityId === draft.id);
  expect(review).toBeDefined();
  expect((await request(ops, `${platform}/reviews/${review!.id}`, { decision: "approve" })).status).toBe(201);
  for (const view of ["all", "drafts", "public"] as const) {
    const matching = (await entries("agent", view)).filter(row => row.id === draft.id);
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({ authoredByMe: true, hasDraft: true, offer: { versionId: frozen.versionId } });
  }
});

it("guards the organization catalog and rejects client-supplied ownership", async () => {
  expect((await request(member, `${local}?kind=skill&view=all`)).status).toBe(403);
  expect((await request(admin, `/organizations/${other}/ai-catalog?kind=agent&view=library`)).status).toBe(404);
  expect((await request(admin, `${local}?kind=skill&view=drafts&orgId=${other}`)).status).toBe(400);
  expect((await request(admin, `${local}?kind=agent&view=drafts&creator=${peer}`)).status).toBe(400);
});
