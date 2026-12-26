import { createHash, randomUUID } from "node:crypto";
import { insertAgentVersionFromDraft } from "../../src/infrastructure/agent/agent-version-insert";
import { DATABASE_PORT } from "../../src/application/ports/database.port";
import { PgPublishedAgentReader } from "../../src/infrastructure/chat/pg-chat-message-command-repository";
import { PgWorkflowAccess } from "../../src/infrastructure/workflow/pg-workflow-access";
import { toOrgId } from "../../src/domain/org-id";
import type {
  DatabasePort,
} from "../../src/application/ports/database.port";
import { beforeAll, afterAll, it, expect } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  ensureDatabase,
  migrateOnce,
  seedOrg,
  addCredential,
  addOrgMember,
  resetOrgs,
  asApp,
  asOwner,
} from "../support/db";
const ORG = "org-catalog-agent-http",
  OTHER = "org-catalog-agent-other",
  PUBLIC = "org-platform",
  OPS = "catalog-agent-ops",
  ADMIN = "catalog-agent-admin",
  MEMBER = "catalog-agent-member";
let app: NestExpressApplication, base: string;
const previous = process.env.PLATFORM_SUPERUSER_EMAILS;
beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  for (const orgId of [ORG, OTHER, PUBLIC])
    await seedOrg({ orgId, projectId: `${orgId}-agent-test` });
  await addCredential(OPS, "catalog-agent-ops@example.test", "Ops");
  await addOrgMember(ORG, ADMIN, "admin", null);
  await addOrgMember(ORG, MEMBER, "consultant", null);
  process.env.PLATFORM_SUPERUSER_EMAILS = "catalog-agent-ops@example.test";
  process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
  process.env.KERNEL_QUIET = "1";
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
}, 240000);
afterAll(async () => {
  await app?.close();
  await asOwner(c => c.query("DELETE FROM ai_catalog_submissions WHERE org_id=$1", [ORG]));
  await resetOrgs(ORG, OTHER, PUBLIC);
  if (previous === undefined) delete process.env.PLATFORM_SUPERUSER_EMAILS;
  else process.env.PLATFORM_SUPERUSER_EMAILS = previous;
});
const call = (user: string, path: string, body?: unknown) =>
  fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "content-type": "application/json",
      "x-kernel-test-principal": `${user}:${ORG}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const input = {
  name: "Public executable agent",
  description: "Simple work partner",
  instructions: "You are a helpful work partner.",
  modelId: null,
};
it("operators cannot assign an organization owner and ordinary administrators cannot use platform routes", async () => {
  const path = `/platform/organizations/${OTHER}/ai-catalog`;
  expect((await call(ADMIN, path, { kind: "agent", input })).status).toBe(403);
  const r = await call(OPS, path, { kind: "agent", input });
  expect(r.status).toBe(409);
  expect(await r.json()).toMatchObject({reasonCode:"CATALOG_PLATFORM_WRITE_REQUIRED"});

});
it("keeps org drafts private and returns the submitted skill version for platform review", async () => {
  const secondAdmin = "catalog-second-admin";
  await addOrgMember(ORG, secondAdmin, "admin", null);
  const path = `/organizations/${ORG}/ai-catalog`;
  const draft = { kind: "skill", input: { name: "Private skill", stableName: `private-${Date.now()}`, description: "Initial submission", content: "# Private instructions" } };
  expect((await call(MEMBER, path, draft)).status).toBe(403);
  const created = await call(ADMIN, path, draft);
  expect(created.status).toBe(201);
  const {id, versionId} = await created.json();
  const entityPath = `${path}/skill/${id}`;
  expect((await call(secondAdmin,entityPath)).status).toBe(404);
  expect((await call(secondAdmin,entityPath + "/publish",{audience:"internal"})).status).toBe(404);
  expect((await call(ADMIN,entityPath + "/publish",{audience:"all"})).status).toBe(201);
  const queue = await call(OPS,"/platform/ai-catalog/reviews");
  expect(queue.status).toBe(200);
  const review = (await queue.json()).entries.find((item:{entityId:string}) => item.entityId === id);
  expect(review).toMatchObject({versionId,definition:draft,status:"pending"});
  const decision = `/platform/ai-catalog/reviews/${review.id}`;
  expect((await call(ADMIN,decision,{decision:"approve"})).status).toBe(403);
  expect((await call(OPS,decision,{decision:"return",reason:"  "})).status).toBe(400);
  const returned = await call(OPS,decision,{decision:"return",reason:"  Explain expected output.  "});
  expect(returned.status).toBe(201);
  const audit = {submittedAt:review.submittedAt,reviewedAt:expect.any(String),reviewedBy:OPS,rejectionReason:"Explain expected output."};
  expect(await returned.json()).toMatchObject(audit);
  expect((await (await call(ADMIN,entityPath)).json()).entry.reviewAudit).toMatchObject(audit);
  expect((await call(OPS,decision,{decision:"approve"})).status).toBe(409);
});
it("platform operators create, edit and publish organization-free catalog definitions", async () => {
  const path = "/platform/ai-catalog";
  const suffix = Date.now().toString();
  for (const definition of [
    { kind: "agent", input: { ...input, name: `Shared agent ${suffix}` } },
    { kind: "skill", input: { name: `Shared skill ${suffix}`, stableName: `shared-${suffix}`, description: "Shared skill", content: "# Shared skill" } },
  ]) {
    const created = await call(OPS, path, definition);
    expect(created.status).toBe(201);
    const entry = await created.json();
    expect(entry.orgId).toBeNull();
    const target = `${path}/${definition.kind}/${entry.id}`;
    expect((await call(OPS, target)).status).toBe(200);
    const edited = await fetch(base + target, {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-kernel-test-principal": `${OPS}:${ORG}` },
      body: JSON.stringify({ ...definition, input: { ...definition.input, description: "Updated shared definition" } }),
    });
    expect(edited.status).toBe(200);
    const release = await call(OPS, target + "/publish", {});
    expect(release.status).toBe(201);
    const published = await release.json();
    expect(published.versionId).toBeTruthy();
    const versions = definition.kind === "agent" ? "agent_versions" : "skill_versions";
    const stored = await asOwner(c => c.query(`SELECT org_id FROM ${versions} WHERE id=$1`, [published.versionId]));
    expect(stored.rows).toEqual([{ org_id: null }]);
    expect((await call(OPS, target + "/disable", {})).status).toBe(201);
  }
});
it("published public Agent requires administrator enablement and becomes a real member-directory candidate; disabled originals cannot be newly enabled", async () => {
  const path = "/platform/ai-catalog";
  expect((await call(MEMBER, path, { kind: "agent", input })).status).toBe(403);
  expect((await call(OPS, path, { kind: "agent", input, orgId: OTHER })).status).toBe(400);
  const created = await call(OPS, path, { kind: "agent", input });
  expect(created.status).toBe(201);
  const source = await created.json();
  await asApp(PUBLIC, (s) =>
    s.query("UPDATE agents SET avatar=$2::jsonb WHERE id=$1", [
      source.id,
      JSON.stringify({
        kind: "illustration",
        key: "person-1",
        alt: "Public avatar",
      }),
    ]),
  );
  const offer = () =>
    call(MEMBER, `/organizations/${ORG}/public-ai-catalog?kind=agent`).then(
      (r) => r.json(),
    );
  expect(
    (await offer()).entries.some((x: { id: string }) => x.id === source.id),
  ).toBe(false);
  const pub = await call(OPS, `${path}/agent/${source.id}/publish`, {});
  expect(pub.status).toBe(201);
  const published = await pub.json();
  const body = {
    kind: "agent",
    id: source.id,
    versionId: published.versionId,
    idempotencyKey: "agent-enable-one",
  };
  expect(
    (await call(MEMBER, `/organizations/${ORG}/public-ai-catalog/enable`, body))
      .status,
  ).toBe(403);
  const enabled = await call(
    ADMIN,
    `/organizations/${ORG}/public-ai-catalog/enable`,
    body,
  );
  expect(enabled.status).toBe(201);
  const local = await enabled.json();
  expect(
    (
      await asApp(ORG, (s) =>
        s.query<{ avatar: { key: string } }>(
          "SELECT avatar FROM agent_versions WHERE id=$1",
          [local.versionId],
        ),
      )
    ).rows[0]?.avatar?.key,
  ).toBe("person-1");
  expect(
    (
      await call(ADMIN, `/organizations/${ORG}/public-ai-catalog/enable`, {
        ...body,
        kind: "skill",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await call(ADMIN, `/organizations/${ORG}/public-ai-catalog/enable`, {
        ...body,
        id: "another-id",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await call(ADMIN, `/organizations/${ORG}/public-ai-catalog/enable`, {
        ...body,
        versionId: "another-version",
      })
    ).status,
  ).toBe(409);
  const directory = await call(MEMBER, "/agents/directory");
  expect(directory.status).toBe(200);
  const data = await directory.json();
  expect(JSON.stringify(data)).toContain(local.id);
  expect(
    (
      await asApp(ORG, (s) =>
        s.query(
          "SELECT id FROM agent_versions WHERE org_id IS NULL AND id=$1 AND instructions=$2",
          [local.versionId, input.instructions],
        ),
      )
    ).rows,
  ).toHaveLength(1);
  const db = app.get<DatabasePort>(DATABASE_PORT);
  const reader = new PgPublishedAgentReader(db);
  const workflow = new PgWorkflowAccess(db);
  expect(await reader.resolvePublished(toOrgId(ORG), local.id)).not.toBeNull();
  expect(
    await workflow.runnableAgentVersion(ORG, MEMBER, local.id, "fixture"),
  ).toBe(local.versionId);
  expect((await call(OPS, `${path}/agent/${source.id}/disable`, {})).status).toBe(201);
  expect(await reader.resolvePublished(toOrgId(ORG), local.id)).toBeNull();
  expect(
    await workflow.runnableAgentVersion(ORG, MEMBER, local.id, "fixture"),
  ).toBeNull();
  expect(
    await workflow.publishedWorkflowAllowlist(ORG, MEMBER, local.id),
  ).toBeNull();
  expect(
    (await call(OPS, `${path}/agent/${source.id}/disable`, {})).status,
  ).toBe(201);
  expect(
    (
      await call(ADMIN, `/organizations/${ORG}/public-ai-catalog/enable`, {
        ...body,
        idempotencyKey: "after-disable",
      })
    ).status,
  ).toBe(404);
  expect(await reader.resolvePublished(toOrgId(PUBLIC), source.id)).toBeNull();
  const stoppedPublish = await call(
    OPS,
    `${path}/agent/${source.id}/publish`,
    {},
  );
  expect(stoppedPublish.status).toBe(409);
  expect(await stoppedPublish.json()).toMatchObject({
    reasonCode: "CATALOG_ENTRY_NOT_DRAFT",
  });
});
it("draft edits preserve executable instructions, bounded pagination and real actor audit; invalid definitions do not publish", async () => {
  const path = `/platform/ai-catalog`;
  const draftResponse = await call(OPS, path, {
    kind: "agent",
    input: { ...input, name: "Editable draft", instructions: "" },
  });
  expect(draftResponse.status).toBe(201);
  const draft = await draftResponse.json();
  const rejected = await call(OPS, `${path}/agent/${draft.id}/publish`, {});
  expect(rejected.status).toBe(409);
  expect(await rejected.json()).toMatchObject({
    reasonCode: "AGENT_NO_EXECUTABLE_DEFINITION",
  });
  const edit = await fetch(base + `${path}/agent/${draft.id}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      "x-kernel-test-principal": `${OPS}:${ORG}`,
    },
    body: JSON.stringify({
      kind: "agent",
      input: { ...input, name: "Edited draft" },
    }),
  });
  expect(edit.status).toBe(200);
  const detail = await call(OPS, `${path}/agent/${draft.id}`);
  expect(detail.status).toBe(200);
  expect(await detail.json()).toMatchObject({
    entry: { name: "Edited draft" },
    definition: { kind: "agent", input: { instructions: input.instructions } },
  });
  const pageResponse = await call(
    OPS,
    `/platform/ai-catalog?kind=agent&limit=1`,
  );
  expect(pageResponse.status).toBe(200);
  const page = await pageResponse.json();
  expect(page.entries).toHaveLength(1);
  expect(page.nextCursor).toBeTruthy();
  const second = await call(
    OPS,
    `/platform/ai-catalog?kind=agent&limit=1&cursor=${encodeURIComponent(page.nextCursor)}`,
  );
  expect(second.status).toBe(200);
  expect((await second.json()).entries[0].id).not.toBe(page.entries[0].id);
  const audit = await asApp(PUBLIC, (s) =>
    s.query<{ actor_id: string; action: string }>(
      "SELECT actor_id,action FROM ai_catalog_changes WHERE org_id=$1 AND entity_id=$2 ORDER BY id",
      [PUBLIC, draft.id],
    ),
  );
  expect(audit.rows).toEqual([
    { actor_id: OPS, action: "create" },
    { actor_id: OPS, action: "update" },
  ]);
});
it("excludes historical tenant copies before paging the platform catalog, even for their creator", async () => {
  const path = "/platform/ai-catalog";
  const name = "项目与运营经理";
  const copies = [`agent-legacy-${randomUUID()}`, `agent-legacy-${randomUUID()}`];
  // Historical imports retained their tenant grants but lost org_id in the shared catalog migration.
  await asOwner(async c => {
    await c.query(
      `INSERT INTO agents (id,org_id,stable_name,name,status,creator_id,created_at,updated_at,catalog_source)
       SELECT id,NULL,'legacy-operations',$2,'enabled',$3,now(),now(),'official' FROM unnest($1::text[]) id`,
      [copies, name, OPS],
    );
    await c.query(
      `INSERT INTO ai_catalog_legacy_access(org_id,kind,entity_id)
       SELECT org,'agent',id FROM unnest($1::text[],$2::text[]) AS legacy(org,id)`,
      [[ORG, OTHER], copies],
    );
  });
  try {
    const created = await call(OPS, path, { kind: "agent", input: { ...input, name } });
    expect(created.status).toBe(201);
    const platform = await created.json();
    for (const view of ["", "&view=drafts"]) {
      const response = await call(OPS, `${path}?kind=agent&limit=100${view}`);
      expect(response.status).toBe(200);
      const matches = (await response.json()).entries.filter((row: { name: string }) => row.name === name);
      expect(matches).toEqual([platform]);
    }
    const legacy = `${path}/agent/${copies[0]}`;
    expect((await call(OPS, legacy)).status).toBe(404);
    expect((await call(OPS, legacy + "/disable", {})).status).toBe(404);
    expect((await call(OPS, legacy + "/publish", {})).status).toBe(404);
    expect((await call(OPS, `${path}?kind=agent&orgId=${ORG}`)).status).toBe(400);
  } finally {
    await asOwner(c => c.query("DELETE FROM agents WHERE id=ANY($1::text[])", [copies]));
  }
});
it("platform pagination includes unpublished drafts which member catalogs cannot see", async () => {
  const privateResponse = await call(
    OPS,
    `/platform/ai-catalog`,
    { kind: "agent", input: { ...input, name: "Private only" } },
  );
  expect(privateResponse.status).toBe(201);
  const privateEntry = await privateResponse.json();
  const mine = await call(OPS, "/platform/ai-catalog?kind=agent&view=drafts");
  expect(mine.status).toBe(200);
  const drafts = (await mine.json()).entries;
  expect(drafts).toContainEqual(expect.objectContaining({ id: privateEntry.id, authoredByMe: true }));
  expect(drafts).not.toContainEqual(expect.objectContaining({ published: true, hasDraft: false }));
  const seen = new Set<string>();
  let cursor: string | null = null;
  let pages = 0;
  do {
    const r = await call(
      OPS,
      `/platform/ai-catalog?kind=agent&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    expect(r.status).toBe(200);
    const page = await r.json();
    expect(page.entries).toHaveLength(1);
    expect(seen.has(page.entries[0].id)).toBe(false);
    seen.add(page.entries[0].id);
    cursor = page.nextCursor;
    expect(++pages).toBeLessThan(50);
  } while (cursor);
  expect(seen.has(privateEntry.id)).toBe(true);
  const offers = await call(
    MEMBER,
    `/organizations/${ORG}/public-ai-catalog?kind=agent`,
  );
  expect(JSON.stringify(await offers.json())).not.toContain(privateEntry.id);
  expect(
    (await call(MEMBER, `/agents/directory/${privateEntry.id}`)).status,
  ).toBe(404);
  const disabled = await call(
    OPS,
    `/platform/ai-catalog/agent/${privateEntry.id}/disable`,
    {},
  );
  expect(disabled.status).toBe(201);
  const audit = await asApp(PUBLIC, (s) =>
    s.query<{ actor_id: string; action: string }>(
      "SELECT actor_id,action FROM ai_catalog_changes WHERE entity_id=$1 ORDER BY id",
      [privateEntry.id],
    ),
  );
  expect(audit.rows).toEqual([
    { actor_id: OPS, action: "create" },
    { actor_id: OPS, action: "disable" },
  ]);
});
it("editing a published Agent stages a new revision without changing the running immutable version", async () => {
  const path = `/platform/ai-catalog`;
  const created = await call(OPS, path, {
    kind: "agent",
    input: { ...input, name: "Versioned Agent" },
  });
  expect(created.status).toBe(201);
  const agent = await created.json();
  const published = await call(OPS, `${path}/agent/${agent.id}/publish`, {});
  expect(published.status).toBe(201);
  const v1 = await published.json();
  const revised = {
    ...input,
    name: "Revised Agent",
    instructions: "Version two instructions, explicitly authored.",
  };
  const edit = await fetch(base + `${path}/agent/${agent.id}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      "x-kernel-test-principal": `${OPS}:${ORG}`,
    },
    body: JSON.stringify({ kind: "agent", input: revised }),
  });
  expect(edit.status).toBe(200);
  const detail = await call(OPS, `${path}/agent/${agent.id}`);
  expect(detail.status).toBe(200);
  expect(await detail.json()).toMatchObject({
    entry: { versionId: v1.versionId },
    definition: { kind: "agent", input: revised },
  });
  const reader = new PgPublishedAgentReader(
    app.get<DatabasePort>(DATABASE_PORT),
  );
  // The publishing tenant can read its release. OTHER has never enabled it.
  expect(await reader.resolvePublished(toOrgId(OTHER), agent.id)).toBeNull();
  expect(
    (await reader.resolvePublished(toOrgId(PUBLIC), agent.id))?.instructions,
  ).toBe(input.instructions);
  const oldModel = (await reader.resolvePublished(toOrgId(PUBLIC), agent.id))!;
  const previousDefault = process.env.KERNEL_DEFAULT_AGENT_MODEL_ID;
  process.env.KERNEL_DEFAULT_AGENT_MODEL_ID =
    "a-new-default-that-must-not-replace-frozen-model";
  let publishAgain: Response;
  try {
    publishAgain = await call(OPS, `${path}/agent/${agent.id}/publish`, {});
  } finally {
    if (previousDefault === undefined)
      delete process.env.KERNEL_DEFAULT_AGENT_MODEL_ID;
    else process.env.KERNEL_DEFAULT_AGENT_MODEL_ID = previousDefault;
  }
  expect(
    (await reader.resolvePublished(toOrgId(PUBLIC), agent.id))?.modelId,
  ).toBe(oldModel.modelId);
  expect(
    (await reader.resolvePublished(toOrgId(PUBLIC), agent.id))?.modelProvider,
  ).toBe(oldModel.modelProvider);
  expect(publishAgain.status).toBe(201);
  const v2 = await publishAgain.json();
  expect(v2.versionId).not.toBe(v1.versionId);
  expect(
    (await reader.resolvePublished(toOrgId(PUBLIC), agent.id))?.instructions,
  ).toBe(revised.instructions);
  const immutable = await asApp(PUBLIC, (s) =>
    s.query<{ id: string; instructions: string }>(
      "SELECT id,instructions FROM agent_versions WHERE org_id IS NULL AND agent_id=$1 ORDER BY id",
      [agent.id],
    ),
  );
  expect(immutable.rows).toEqual(
    expect.arrayContaining([
      { id: v1.versionId, instructions: input.instructions },
      { id: v2.versionId, instructions: revised.instructions },
    ]),
  );
});
it("frozen dependencies in an imported base cannot be silently dropped by an empty draft definition", async () => {
  const path = `/platform/ai-catalog`;
  const created = await call(OPS, path, {
    kind: "agent",
    input: { ...input, name: "Imported runtime base" },
  });
  expect(created.status).toBe(201);
  const agent = await created.json();
  expect(
    (await call(OPS, `${path}/agent/${agent.id}/publish`, {})).status,
  ).toBe(201);
  const reader = new PgPublishedAgentReader(
    app.get<DatabasePort>(DATABASE_PORT),
  );
  const base = (await reader.resolvePublished(toOrgId(PUBLIC), agent.id))!;
  const importedVersion = `agent-version-imported-${agent.id}`;
  await asApp(PUBLIC, async (s) => {
    await insertAgentVersionFromDraft(s, {
      versionId: importedVersion,
      orgId: PUBLIC,
      agentId: agent.id,
      semanticLabel: "imported-frozen-capabilities",
      instructionDigest: createHash("sha256")
        .update(base.instructions)
        .digest("hex"),
      instructions: base.instructions,
      skillVersionIds: ["skill-version-imported-frozen-pin"],
      modelProvider: base.modelProvider,
      modelId: "imported-model-snapshot",
      toolPolicy: [],
      creatorId: OPS,
      at: new Date().toISOString(),
    });
    await s.query(
      "UPDATE agents SET published_version_id=$2 WHERE org_id IS NULL AND id=$1",
      [agent.id, importedVersion],
    );
  });
  const raw = await asApp(PUBLIC, (s) =>
    s.query<{ skill_mounts: unknown[]; tool_whitelist: unknown[] }>(
      "SELECT skill_mounts,tool_whitelist FROM agents WHERE org_id IS NULL AND id=$1",
      [agent.id],
    ),
  );
  expect(raw.rows[0]).toMatchObject({ skill_mounts: [], tool_whitelist: [] });
  const patch = await fetch(baseUrl(path, agent.id), {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      "x-kernel-test-principal": `${OPS}:${ORG}`,
    },
    body: JSON.stringify({
      kind: "agent",
      input: { ...input, instructions: "Attempted replacement" },
    }),
  });
  expect(patch.status).toBe(200);
  const published = await call(OPS, `${path}/agent/${agent.id}/publish`, {});
  expect(published.status).toBe(409);
  expect(await published.json()).toMatchObject({
    reasonCode: "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION",
  });
  // A missing Skill pin prevents execution. Check the unchanged frozen version at its source.
  expect(await reader.resolvePublished(toOrgId(OTHER), agent.id)).toBeNull();
  const after = await asApp(PUBLIC, async s => (await s.query(
    `SELECT v.id AS "agentVersionId", v.skill_version_ids AS "skillVersionIds",
            v.model_id AS "modelId", v.instructions
       FROM agents a JOIN agent_versions v ON v.agent_id=a.id AND v.id=a.published_version_id
      WHERE a.org_id IS NULL AND a.id=$1`, [agent.id],
  )).rows[0]);
  expect(after).toMatchObject({
    agentVersionId: importedVersion,
    skillVersionIds: ["skill-version-imported-frozen-pin"],
    modelId: "imported-model-snapshot",
    instructions: base.instructions,
  });
});
function baseUrl(path: string, id: string) {
  return `${base}${path}/agent/${id}`;
}
it("enabling a newer public Agent version upgrades the same local identity and rejects a private fork or a withdrawn release", async () => {
  const path = "/platform/ai-catalog";
  const content = {
    ...input,
    name: "Upgradeable public Agent",
    instructions: "Published public v1",
  };
  const created = await call(OPS, path, { kind: "agent", input: content });
  expect(created.status).toBe(201);
  const source = await created.json();
  async function sourcePublish(instructions: string) {
    if (instructions !== content.instructions) {
      const edit = await fetch(base + `${path}/agent/${source.id}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-kernel-test-principal": `${OPS}:${ORG}`,
        },
        body: JSON.stringify({
          kind: "agent",
          input: { ...content, instructions },
        }),
      });
      expect(edit.status).toBe(200);
    }
    const r = await call(OPS, `${path}/agent/${source.id}/publish`, {});
    expect(r.status).toBe(201);
    return r.json();
  }
  async function enable(versionId: string, key: string) {
    return call(ADMIN, `/organizations/${ORG}/public-ai-catalog/enable`, {
      kind: "agent",
      id: source.id,
      versionId,
      idempotencyKey: key,
    });
  }
  const v1 = await sourcePublish(content.instructions);
  const first = await enable(v1.versionId, "upgrade-agent-v1");
  expect(first.status).toBe(201);
  const installed = await first.json();
  const v2 = await sourcePublish("Published public v2");
  const second = await enable(v2.versionId, "upgrade-agent-v2");
  expect(second.status).toBe(201);
  const upgraded = await second.json();
  expect(upgraded.id).toBe(installed.id);
  expect(upgraded.versionId).not.toBe(installed.versionId);
  const snapshots = await asApp(PUBLIC, (s) =>
    s.query<{ id: string; instructions: string }>(
      "SELECT id,instructions FROM agent_versions WHERE org_id IS NULL AND agent_id=$1",
      [installed.id],
    ),
  );
  expect(snapshots.rows).toEqual(
    expect.arrayContaining([
      { id: installed.versionId, instructions: content.instructions },
      { id: upgraded.versionId, instructions: "Published public v2" },
    ]),
  );
  const reader = new PgPublishedAgentReader(
    app.get<DatabasePort>(DATABASE_PORT),
  );
  expect(
    (await reader.resolvePublished(toOrgId(ORG), installed.id))?.agentVersionId,
  ).toBe(upgraded.versionId);
  const fork = await fetch(
    base + `/platform/organizations/${ORG}/ai-catalog/agent/${installed.id}`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-kernel-test-principal": `${OPS}:${ORG}`,
      },
      body: JSON.stringify({
        kind: "agent",
        input: { ...content, instructions: "My private pending draft" },
      }),
    },
  );
  expect(fork.status).toBe(404);
  const v3 = await sourcePublish("Published public v3");
  const next = await enable(v3.versionId, "upgrade-agent-v3");
  expect(next.status).toBe(201);
  expect(await next.json()).toMatchObject({ id: source.id, versionId: v3.versionId });
  expect((await call(OPS, `${path}/agent/${source.id}/disable`, {})).status).toBe(201);
  expect((await enable(v3.versionId, "upgrade-agent-v3-disabled")).status).toBe(404);
});
