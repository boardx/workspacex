/**
 * #7857: Org Tools <-> Work Skill Capability Binding HTTP + real PostgreSQL tests.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { operations as workSkillOps } from "@repo/contracts/work-skill-meta";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addOrgMember, asOwner, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack, RESEARCH, writeWorkPack } from "./support/catalog-fixture";

process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
process.env.KERNEL_QUIET = "1";

const ORG = "org-m3-cap-grants";
const OTHER_ORG = "org-m3-cap-grants-other";
const ADMIN = "u-m3-cap-admin";
const MEMBER = "u-m3-cap-member";
const OUTSIDER = "u-m3-cap-outsider";
const PACK = "m3-cap-pack";

let app: NestExpressApplication;
let base = "";
let packRoot = "";
let skillId = "";

const headersOf = (user: string, org: string) => ({
  "x-kernel-test-principal": `${user}:${org}`,
  "content-type": "application/json",
});

async function getReadiness(user = ADMIN, org = ORG) {
  const res = await fetch(`${base}/skills/catalog/${skillId}/readiness`, {
    headers: { "x-kernel-test-principal": `${user}:${org}` },
  });
  return { status: res.status, body: await res.json() as any };
}

beforeAll(async () => {
  packRoot = mkdtempSync(join(tmpdir(), "m3-cap-packs-"));
  process.env.SKILL_STARTER_PACK_ROOT = packRoot;
  writeWorkPack(packRoot, PACK, "1.0.0", [RESEARCH]);
  ensureDatabase();
  await migrateOnce();
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

afterAll(async () => {
  await app?.close();
  await resetOrgs(ORG, OTHER_ORG);
  rmSync(packRoot, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetOrgs(ORG, OTHER_ORG);
  const fixture = await seedOrg({ orgId: ORG, projectId: `${ORG}-project` });
  await addOrgMember(ORG, ADMIN, "admin", fixture.teams.energy!);
  await addOrgMember(ORG, MEMBER, "consultant", fixture.teams.energy!);
  const other = await seedOrg({ orgId: OTHER_ORG, projectId: `${OTHER_ORG}-project` });
  await addOrgMember(OTHER_ORG, OUTSIDER, "admin", other.teams.energy!);
  skillId = (await importWorkPack(base, `${ADMIN}:${ORG}`, PACK, "1.0.0")).skillIds[0]!;
});

describe("#7857 Org Tools Capability Grants API", () => {
  it("admin binds, toggles, denies, and deletes a tool grant, updating live Work Skill readiness", async () => {
    expect((await getReadiness()).body).toMatchObject({
      overall: "not_ready",
      missingRequired: 1,
      items: [
        { category: "knowledge.search", kind: "required", state: "missing", reasonCode: "NO_ENABLED_TOOL" },
        { category: "web.fetch", kind: "optional", state: "missing", reasonCode: "NO_ENABLED_TOOL" },
      ],
    });

    // 1. Bind & enable granted tool
    const putGranted = await fetch(`${base}/admin/tools/capability-grants`, {
      method: "PUT",
      headers: headersOf(ADMIN, ORG),
      body: JSON.stringify({
        category: "knowledge.search",
        toolRef: "mcp:kb-server",
        enabled: true,
        grantState: "granted",
      }),
    });
    expect(putGranted.status).toBe(200);
    const grantedItem = workSkillOps.upsertOrgToolCapabilityGrant.out.parse(await putGranted.json());
    expect(grantedItem).toMatchObject({
      category: "knowledge.search",
      toolRef: "mcp:kb-server",
      enabled: true,
      grantState: "granted",
      updatedBy: ADMIN,
    });

    const listRes = await fetch(`${base}/admin/tools/capability-grants?category=knowledge.search`, {
      headers: { "x-kernel-test-principal": `${ADMIN}:${ORG}` },
    });
    expect(listRes.status).toBe(200);
    const listed = workSkillOps.listOrgToolCapabilityGrants.out.parse(await listRes.json());
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]!.toolRef).toBe("mcp:kb-server");

    expect((await getReadiness()).body).toMatchObject({
      overall: "ready",
      missingRequired: 0,
      items: [
        { category: "knowledge.search", kind: "required", state: "satisfied", reasonCode: "OK", grantHref: null },
        { category: "web.fetch", kind: "optional", state: "missing", reasonCode: "NO_ENABLED_TOOL" },
      ],
    });

    // 2. Disable tool -> NO_ENABLED_TOOL
    const putDisabled = await fetch(`${base}/admin/tools/capability-grants`, {
      method: "PUT",
      headers: headersOf(ADMIN, ORG),
      body: JSON.stringify({
        category: "knowledge.search",
        toolRef: "mcp:kb-server",
        enabled: false,
        grantState: "granted",
      }),
    });
    expect(putDisabled.status).toBe(200);
    expect((await getReadiness()).body).toMatchObject({
      overall: "not_ready",
      items: [
        { category: "knowledge.search", state: "missing", reasonCode: "NO_ENABLED_TOOL" },
        { category: "web.fetch", state: "missing", reasonCode: "NO_ENABLED_TOOL" },
      ],
    });

    // 3. Re-enable as denied -> GRANT_DENIED
    const putDenied = await fetch(`${base}/admin/tools/capability-grants`, {
      method: "PUT",
      headers: headersOf(ADMIN, ORG),
      body: JSON.stringify({
        category: "knowledge.search",
        toolRef: "mcp:kb-server",
        enabled: true,
        grantState: "denied",
      }),
    });
    expect(putDenied.status).toBe(200);
    expect((await getReadiness()).body).toMatchObject({
      overall: "not_ready",
      items: [
        { category: "knowledge.search", state: "denied", reasonCode: "GRANT_DENIED" },
        { category: "web.fetch", state: "missing", reasonCode: "NO_ENABLED_TOOL" },
      ],
    });

    // 4. Delete binding -> NO_ENABLED_TOOL and empty list
    const delRes = await fetch(
      `${base}/admin/tools/capability-grants?category=knowledge.search&toolRef=${encodeURIComponent("mcp:kb-server")}`,
      { method: "DELETE", headers: { "x-kernel-test-principal": `${ADMIN}:${ORG}` } },
    );
    expect(delRes.status).toBe(200);
    expect(workSkillOps.deleteOrgToolCapabilityGrant.out.parse(await delRes.json())).toEqual({ deleted: true });
    expect((await getReadiness()).body.items[0]).toMatchObject({ state: "missing", reasonCode: "NO_ENABLED_TOOL" });
  });

  it("enforces admin 403, non-member 404, unauthenticated 401, unregistered 422, and validation 422", async () => {
    // Unauthenticated -> 401
    expect((await fetch(`${base}/admin/tools/capability-grants`)).status).toBe(401);

    // Non-admin member -> 403 on GET / PUT / DELETE, with zero DB writes
    expect((await fetch(`${base}/admin/tools/capability-grants`, { headers: { "x-kernel-test-principal": `${MEMBER}:${ORG}` } })).status).toBe(403);
    const memberPut = await fetch(`${base}/admin/tools/capability-grants`, {
      method: "PUT",
      headers: headersOf(MEMBER, ORG),
      body: JSON.stringify({ category: "knowledge.search", toolRef: "mcp:kb", enabled: true, grantState: "granted" }),
    });
    expect(memberPut.status).toBe(403);
    expect((await memberPut.json()).code).toBe("WORK_SKILL_ADMIN_REQUIRED");
    expect((await fetch(`${base}/admin/tools/capability-grants?category=knowledge.search&toolRef=mcp:kb`, {
      method: "DELETE",
      headers: { "x-kernel-test-principal": `${MEMBER}:${ORG}` },
    })).status).toBe(403);

    // Non-member -> 404
    const outsiderPut = await fetch(`${base}/admin/tools/capability-grants`, {
      method: "PUT",
      headers: headersOf(OUTSIDER, ORG),
      body: JSON.stringify({ category: "knowledge.search", toolRef: "mcp:kb", enabled: true, grantState: "granted" }),
    });
    expect(outsiderPut.status).toBe(404);
    expect((await outsiderPut.json()).code).toBe("WORK_SKILL_NOT_FOUND");
    expect((await fetch(`${base}/admin/tools/capability-grants`, {
      headers: { "x-kernel-test-principal": `${OUTSIDER}:${ORG}` },
    })).status).toBe(404);

    // Unregistered category -> 422 WORK_SKILL_CAPABILITY_UNREGISTERED
    const unregPut = await fetch(`${base}/admin/tools/capability-grants`, {
      method: "PUT",
      headers: headersOf(ADMIN, ORG),
      body: JSON.stringify({ category: "legacy.retired", toolRef: "mcp:kb", enabled: true, grantState: "granted" }),
    });
    expect(unregPut.status).toBe(422);
    expect((await unregPut.json()).code).toBe("WORK_SKILL_CAPABILITY_UNREGISTERED");

    // Invalid syntax -> 422 VALIDATION_FAILED
    const badPut = await fetch(`${base}/admin/tools/capability-grants`, {
      method: "PUT",
      headers: headersOf(ADMIN, ORG),
      body: JSON.stringify({ category: "Invalid Category", toolRef: "", enabled: true, grantState: "granted" }),
    });
    expect(badPut.status).toBe(422);
    expect((await badPut.json()).code).toBe("VALIDATION_FAILED");

    const count = await asOwner(async (c) =>
      Number((await c.query<{ n: string }>("SELECT count(*) AS n FROM org_tool_capability_grants WHERE org_id = $1", [ORG])).rows[0]!.n),
    );
    expect(count).toBe(0);
  });
});
