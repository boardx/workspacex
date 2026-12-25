import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, it, expect } from "vitest";
import { Page } from "@repo/contracts/ai-catalog-admin";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  createCatalogSkill,
  publishCatalogSkill,
} from "../../src/infrastructure/skill/ai-catalog-skill-storage";
import {
  ensureDatabase,
  migrateOnce,
  seedOrg,
  addCredential,
  addOrgMember,
  resetOrgs,
  asApp,
} from "../support/db";
import { catalogMarkPublished } from "../../src/infrastructure/ai-catalog/catalog-publication-ledger";
import { seedGateRecord } from "../work-eval/support/gate-record";
const ORG = "org-catalog-skill-http",
  PLATFORM = "org-platform",
  OPS = "catalog-skill-ops",
  DRAFT_OPS = `drafts-${randomUUID()}`,
  ADMIN = "catalog-skill-admin",
  MEMBER = "catalog-skill-member";
let app: NestExpressApplication, base: string;
const previous = process.env.PLATFORM_SUPERUSER_EMAILS;
beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  for (const orgId of [ORG, PLATFORM])
    await seedOrg({ orgId, projectId: `${orgId}-catalog-test` });
  await addCredential(OPS, "catalog-skill-ops@example.test", "Ops");
  await addCredential(DRAFT_OPS, `${DRAFT_OPS}@example.test`, "Draft operator");
  await addOrgMember(ORG, ADMIN, "admin", null);
  await addOrgMember(ORG, MEMBER, "consultant", null);
  process.env.PLATFORM_SUPERUSER_EMAILS = `catalog-skill-ops@example.test,${DRAFT_OPS}@example.test`;
  process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
  process.env.KERNEL_QUIET = "1";
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
}, 120000);
afterAll(async () => {
  await app?.close();
  await resetOrgs(ORG, PLATFORM);
  if (previous === undefined) delete process.env.PLATFORM_SUPERUSER_EMAILS;
  else process.env.PLATFORM_SUPERUSER_EMAILS = previous;
});
function request(user: string, path: string, body?: unknown) {
  return fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "content-type": "application/json",
      "x-kernel-test-principal": `${user}:${ORG}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
it("paginates only the current operator's unpublished catalog Skills before applying the limit", async () => {
  const ids = await asApp(PLATFORM, async (s) => {
    // Read-only contracts sort before the drafts in the unfiltered catalog.
    await s.query(
      `INSERT INTO skill_contracts(id,org_id,name,duty,source,status,visibility,created_by)
       VALUES($1,NULL,$1,'Legacy','自建','草稿','org-wide',$2)`,
      [`legacy-${DRAFT_OPS}`, DRAFT_OPS],
    );
    const create = (tag: string, actor = DRAFT_OPS) =>
      createCatalogSkill(s, PLATFORM, actor, {
        name: `${DRAFT_OPS}-${tag}`,
        stableName: `${DRAFT_OPS}-${tag}`,
        description: "Catalog paging",
        content: "# Draft",
      });
    await create("other", OPS);
    // Freezing an imported version does not publish the entry in the catalog.
    const frozen = await create("frozen");
    await publishCatalogSkill(s, PLATFORM, frozen.id, frozen.versionId);
    const released = await create("released");
    await publishCatalogSkill(s, PLATFORM, released.id, released.versionId);
    await catalogMarkPublished(s, "skill", released.id, released.versionId, DRAFT_OPS);
    const own = [frozen.id];
    for (let i = 0; i < 20; i++) own.push((await create(String(i))).id);
    return own.sort();
  });
  const path = "/platform/ai-catalog?kind=skill&view=drafts&limit=20";
  expect((await request(ADMIN, path)).status).toBe(403);
  const first = Page.parse(await (await request(DRAFT_OPS, path)).json());
  expect(first.entries.map((row) => row.id)).toEqual(ids.slice(0, 20));
  expect(first.entries.every((row) => row.authoredByMe && row.hasDraft)).toBe(true);
  expect(first.nextCursor).toBeTruthy();
  const next = await request(DRAFT_OPS, `${path}&cursor=${first.nextCursor}`);
  const last = Page.parse(await next.json());
  expect(last.entries.map((row) => row.id)).toEqual(ids.slice(20));
  expect(last.nextCursor).toBeNull();
});

it("public Skill requires an active organization enablement for its exact version", async () => {
  const path = `/platform/organizations/${PLATFORM}/ai-catalog`;
  expect(
    (
      await request(ADMIN, path, {
        kind: "skill",
        input: {
          name: "Forbidden",
          stableName: "forbidden",
          description: "No",
          content: "# No",
        },
      })
    ).status,
  ).toBe(403);
  const created = await request(OPS, path, {
    kind: "skill",
    input: {
      name: "Public HTTP Skill",
      stableName: "public-http-skill",
      description: "Public short description",
      content: "# Public HTTP Skill\n\nUse this Skill.",
    },
  });
  expect(created.status).toBe(201);
  const source = await created.json();
  expect(source.id).toBeTruthy();
  const offer = () =>
    request(MEMBER, `/organizations/${ORG}/public-ai-catalog?kind=skill`).then(
      (r) => r.json(),
    );
  expect(
    (await offer()).entries.some((x: { id: string }) => x.id === source.id),
  ).toBe(false);
  expect(
    (
      await asApp(ORG, (s) =>
        s.query("SELECT id FROM skills WHERE id=$1", [source.id]),
      )
    ).rows,
  ).toHaveLength(0);
  const published = await request(
    OPS,
    `${path}/skill/${source.id}/publish`,
    {},
  );
  expect(published.status).toBe(201);
  const out = await published.json();
  expect(out.published).toBe(true);
  expect(
    (await offer()).entries.find((x: { id: string }) => x.id === source.id)
      ?.enabled,
  ).toBe(false);
  const body = {
    kind: "skill",
    id: source.id,
    versionId: out.versionId,
    idempotencyKey: "skill-enable-http",
  };
  expect(
    (
      await request(
        MEMBER,
        `/organizations/${ORG}/public-ai-catalog/enable`,
        body,
      )
    ).status,
  ).toBe(403);
  const enabled = await request(
    ADMIN,
    `/organizations/${ORG}/public-ai-catalog/enable`,
    body,
  );
  expect(enabled.status).toBe(201);
  const local = await enabled.json();
  const repeated = await request(
    ADMIN,
    `/organizations/${ORG}/public-ai-catalog/enable`,
    body,
  );
  expect(repeated.status).toBe(201);
  expect((await repeated.json()).id).toBe(local.id);
  expect(local.originVersionId).toBe(out.versionId);
  expect(local.id).toBe(source.id);
  expect((await offer()).entries.find((row:{id:string})=>row.id===source.id)).toMatchObject({enabled:true,tenantEnabled:true});
  const draft2=await fetch(base+`${path}/skill/${source.id}`,{method:'PATCH',headers:{'content-type':'application/json','x-kernel-test-principal':`${OPS}:${ORG}`},body:JSON.stringify({kind:'skill',input:{name:'Public HTTP Skill',stableName:'public-http-skill',description:'Second draft description',content:'# Second immutable version'}})});expect(draft2.status).toBe(200);
  expect((await offer()).entries.find((x:{id:string})=>x.id===source.id)).toMatchObject({versionId:out.versionId,description:'Public short description'});
  const pub2=await request(OPS,`${path}/skill/${source.id}/publish`,{});expect(pub2.status).toBe(201);const version2=await pub2.json();
  const upgrade=await request(ADMIN,`/organizations/${ORG}/public-ai-catalog/enable`,{...body,versionId:version2.versionId,idempotencyKey:'skill-enable-v2'});expect(upgrade.status).toBe(201);const upgraded=await upgrade.json();expect(upgraded.id).toBe(local.id);expect(upgraded.versionId).not.toBe(local.versionId);
  expect((await offer()).entries.find((row:{id:string})=>row.id===source.id)).toMatchObject({versionId:version2.versionId,enabled:true});
  const disableBody={kind:"skill",id:source.id,versionId:version2.versionId};
  const disablePath=`/organizations/${ORG}/public-ai-catalog/disable`;
  expect((await request(MEMBER,disablePath,disableBody)).status).toBe(403);
  expect(await (await request(ADMIN,disablePath,disableBody)).json()).toEqual({disabled:true});
  expect(await (await request(ADMIN,disablePath,disableBody)).json()).toEqual({disabled:false});
  expect((await request(ADMIN,`/organizations/${ORG}/public-ai-catalog/enable`,body)).status).toBe(201);
  expect((await offer()).entries.find((row:{id:string})=>row.id===source.id)).toMatchObject({enabled:false,tenantEnabled:false});
  const versions=await asApp(ORG,s=>s.query("SELECT id FROM skill_versions WHERE id=$1",[version2.versionId]));
  expect(versions.rows).toEqual([]);

});

it("requires a verified exact G5 result for direct Work Skill use and preserves legacy copies", async () => {
  const path = `/platform/organizations/${PLATFORM}/ai-catalog`;
  const created = await request(OPS, path, {
    kind: "skill",
    input: { name: "S020", stableName: "public-work-s020", description: "Skill", content: "# Work Skill" },
  });
  expect(created.status).toBe(201);
  const source = await created.json();
  await asApp(PLATFORM, async (s) => {
    const workVersionId = `${source.versionId}-work`;
    await s.query(
      `INSERT INTO skill_versions (id,org_id,skill_id,semantic_label,content_digest,manifest,creator_id,created_at,published)
       SELECT $3,org_id,skill_id,semantic_label || '-work',content_digest,manifest || $4::jsonb,creator_id,
              GREATEST(now(), created_at + interval '1 millisecond'),false
         FROM skill_versions WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND id=$2`,
      [PLATFORM, source.versionId, workVersionId, JSON.stringify({ work: { stableId: "S020" } })],
    );
    await s.query(
      `INSERT INTO skill_version_files (org_id,version_id,path,content,media_type,digest)
       SELECT org_id,$3,path,content,media_type,digest FROM skill_version_files WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND version_id=$2`,
      [PLATFORM, source.versionId, workVersionId],
    );
  });
  const published = await request(OPS, `${path}/skill/${source.id}/publish`, {});
  expect(published.status).toBe(201);
  const { versionId } = await published.json();
  const offer = await request(MEMBER, `/organizations/${ORG}/public-ai-catalog?kind=skill`);
  expect(offer.status).toBe(200);
  expect((await offer.json()).entries.find((row: { id: string }) => row.id === source.id))
    .toBeUndefined();
  const sharedVersionAndGate = () => asApp(ORG, async s => ({
    versions: (await s.query("SELECT id FROM skill_versions WHERE id=$1", [versionId])).rows,
    privateGate: (await s.query("SELECT skill_version_id FROM skill_gate_records WHERE skill_version_id=$1", [versionId])).rows,
  }));
  expect(await sharedVersionAndGate()).toEqual({ versions: [], privateGate: [] });
  await asApp(PLATFORM, s => s.query(
    `INSERT INTO skill_catalog_entries (org_id, skill_id, stable_id, domain, channel, updated_by, updated_at)
     VALUES ($1,$2,'S020','test','candidate',$3,now())`, [PLATFORM, source.id, OPS],
  ));
  await seedGateRecord(PLATFORM, source.id, "S020", "pass", OPS);
  expect((await sharedVersionAndGate()).versions).toEqual([]);
  await asApp(PLATFORM, s => s.query(
    "UPDATE skill_catalog_entries SET channel='verified' WHERE org_id=$1 AND skill_id=$2", [PLATFORM, source.id],
  ));
  expect(await sharedVersionAndGate()).toEqual({versions:[],privateGate:[]});
  const enabled = await request(ADMIN, `/organizations/${ORG}/public-ai-catalog/enable`, {
    kind: "skill", id: source.id, versionId, idempotencyKey: "work-skill-enable",
  });
  expect(enabled.status).toBe(201);
  const { id: localId } = await enabled.json();
  const refreshed = await request(MEMBER, `/organizations/${ORG}/public-ai-catalog?kind=skill`);
  expect((await refreshed.json()).entries.find((row: { id: string }) => row.id === source.id))
    .toMatchObject({ workSkillId: "S020", versionId, enabled: true });
  const library = await request(MEMBER, `/skills?orgId=${ORG}`);
  expect(library.status).toBe(200);
  expect((await library.json()).items.find((row: { skillId: string }) => row.skillId === localId))
    .toMatchObject({ workSkillId: "S020" });
  expect(await sharedVersionAndGate()).toEqual({versions:[{id:versionId}],privateGate:[]});
  await seedGateRecord(PLATFORM, source.id, "S020", "tie", OPS);
  expect(await sharedVersionAndGate()).toEqual({versions:[],privateGate:[]});
});

it("platform operator cannot read another creator's private legacy contract",async()=>{
 await asApp(ORG,async s=>{ await s.query("SELECT set_config('app.current_user_id',$1,true)",[ADMIN]); return s.query(`INSERT INTO skill_contracts(id,org_id,name,duty,source,status,visibility,created_by) VALUES('legacy-http-private',$1,'Private legacy','Private definition','自建','草稿','org-wide',$2)`,[ORG,ADMIN]);});
 const path=`/platform/organizations/${ORG}/ai-catalog/skill/legacy-http-private?entityType=skill-contract`;
 expect((await request(MEMBER,path)).status).toBe(403);
 expect((await request(OPS,path)).status).toBe(404);
});
