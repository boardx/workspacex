import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, expect, it } from "vitest";
import { IDENTITY_REPOSITORY, type IdentityRepository } from "../../src/application/identity/ports";
import { DATABASE_PORT, type DatabasePort } from "../../src/application/ports/database.port";
import { importSkillStarterPack } from "../../src/application/skill-import/import-skill-starter-pack";
import { SKILL_STARTER_IMPORT_REPOSITORY, SKILL_STARTER_PACK_SOURCE, type SkillStarterImportRepository, type SkillStarterPackSource } from "../../src/application/skill-import/ports";
import { buildOfficialAgentRolePack } from "../../src/domain/agent/official-role-packs";
import { toOrgId } from "../../src/domain/org-id";
import { resolveOfficialRoleSkillRefs } from "../../src/infrastructure/agent/resolve-official-role-skill-refs";
import { addOrgMember, asOwner, migrateOnce, resetOrgs, seedOrg } from "../support/db";

process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
process.env.KERNEL_QUIET = "1";

const target = toOrgId("org-s003-exact-target");
const other = toOrgId("org-s003-exact-other");
const digest = "7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd";
let app: NestExpressApplication;
let base: string;

beforeAll(async () => {
  await migrateOnce();
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  if (!address || typeof address === "string") throw new Error("missing isolated HTTP address");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await app?.close();
  await resetOrgs(target, other);
});

async function install(orgId: typeof target, admin: string, member: string) {
  const org = await seedOrg({ orgId, projectId: `${orgId}-project` });
  await addOrgMember(orgId, admin, "admin", org.teams.energy!);
  await addOrgMember(orgId, member, "consultant", org.teams.energy!);
  // A normal import fixture with optional gate judge and workflow follow-up absent.
  const result = await importSkillStarterPack({
    identities: app.get<IdentityRepository>(IDENTITY_REPOSITORY),
    packs: app.get<SkillStarterPackSource>(SKILL_STARTER_PACK_SOURCE),
    imports: app.get<SkillStarterImportRepository>(SKILL_STARTER_IMPORT_REPOSITORY),
  }, { actorId: admin, orgId, packId: "work-research", packVersion: "1.0.1", idempotencyKey: `s003-${orgId}` });
  expect(result.created).toBe(true);
  const db = app.get<DatabasePort>(DATABASE_PORT);
  const search = await db.withTenant(orgId, async (session) => session.query<{
    skill_id: string; version_id: string; content_digest: string;
  }>(
    `SELECT s.id AS skill_id, v.id AS version_id, v.content_digest
       FROM skills s JOIN skill_versions v ON v.org_id = s.org_id AND v.skill_id = s.id
      WHERE s.org_id = $1 AND s.stable_name = 'enterprise-search' AND v.semantic_label = '1.0.1' AND v.published`,
    [orgId],
  ));
  expect(search.rows).toHaveLength(1);
  expect(search.rows[0]!.content_digest).toBe(digest);
  return search.rows[0]!;
}

function read(actor: string, orgId: typeof target, skillId: string, versionId: string) {
  return fetch(`${base}/skills/catalog/${encodeURIComponent(skillId)}?versionId=${encodeURIComponent(versionId)}`, {
    headers: { "x-kernel-test-principal": `${actor}:${orgId}` },
  });
}

it("allows ordinary members to read exactly S003 1.0.1 catalog metadata without satisfying the D002 1.0.0 pin", async () => {
  const item = await install(target, "s003-exact-admin", "s003-exact-member");
  const outside = await install(other, "s003-other-admin", "s003-other-member");
  const allowed = await read("s003-exact-member", target, item.skill_id, item.version_id);
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).toMatchObject({
    stableId: "S003", currentVersionLabel: "1.0.1", currentVersionId: item.version_id,
    channel: "candidate", canManageChannel: false,
  });
  for (const response of [
    await read("s003-other-member", other, item.skill_id, item.version_id),
    await read("s003-exact-member", target, item.skill_id, outside.version_id),
  ]) {
    expect(response.status).toBe(404);
    const body = await response.text();
    expect(body).not.toContain(digest);
    expect(body).not.toContain("enterprise-search");
  }

  const db = app.get<DatabasePort>(DATABASE_PORT);
  const pack = buildOfficialAgentRolePack();
  const role = pack.agents.find((agent) => agent.authoredSkillBindings?.some((binding) => binding.stableId === "S003"));
  expect(role).toBeDefined();
  const bindings = await db.withTenant(target, (session) => resolveOfficialRoleSkillRefs(session, target, pack));
  expect(bindings.get(role!.stableName)?.pins).not.toContain(item.version_id);
  expect(bindings.get(role!.stableName)?.pending).toContainEqual(expect.objectContaining({
    stableId: "S003", reason: "missing_version",
  }));

  const qualification = await asOwner((client) => client.query(
    "SELECT skill_version_id FROM skill_gate_records WHERE org_id IN ($1, $2)", [target, other],
  ));
  expect(qualification.rows).toEqual([]);
});
