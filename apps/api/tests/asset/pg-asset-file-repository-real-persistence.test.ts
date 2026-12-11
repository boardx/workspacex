// @global-scope-fixture platform-org-write: each published probe has a UUID and is disabled in afterAll.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { backfillPlatformOrg } from "../../scripts/backfill-platform-org";
import { asApp, addOrgMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { PgAssetFileRepository } from "../../src/infrastructure/asset/pg-asset-file-repository";
import { FixtureAssetFileRepository } from "../../src/infrastructure/asset/fixture-asset-file-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { toOrgId } from "../../src/domain/org-id";
import { sha256 } from "../../src/domain/skill/starter-pack";

const ORG = "org-i785-asset-file-repo";
const SKILL_ID = `sk-i785-${randomUUID()}`;
const ACTOR = "u-i785-seeder";

let repo: PgAssetFileRepository;

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  await backfillPlatformOrg();
  await resetOrgs(ORG);
  await seedOrg({ orgId: ORG, projectId: "proj-i785-asset-file-repo" });
  await addOrgMember(ORG, "asset-file-reader", "admin", null);
  repo = new PgAssetFileRepository(new PgDatabase(appConfig()), new FixtureAssetFileRepository());
}, 180_000);

afterAll(async () => {
  await asApp("org-platform", s => s.query("UPDATE skills SET status='disabled' WHERE id=$1", [SKILL_ID]));
  await resetOrgs(ORG);
});

/**
 * Seeds one published skill with two files -- deliberately NOT matching any of
 * `FixtureAssetFileRepository`'s `SK_TREE` bodies, so a test that accidentally still hits the
 * fixture would fail on content, not just be "green for the wrong reason".
 */
async function seedPublishedSkill(opts: {
  skillId: string;
  rootBody: string;
  refBody: string;
}): Promise<void> {
  const versionId = `sv_${randomUUID()}`;
  const now = new Date().toISOString();
  await asApp("org-platform", async (c) => {
    await c.query(
      `INSERT INTO skills (id, org_id, stable_name, name, status, creator_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,'enabled',$5,$6,$6)`,
      [opts.skillId, null, opts.skillId, `真实种入的 skill ${opts.skillId}`, ACTOR, now],
    );
    await c.query(
      `INSERT INTO skill_versions
         (id, org_id, skill_id, semantic_label, content_digest, manifest, creator_id, created_at, published)
       VALUES ($1,$2,$3,'v1',$4,'{}'::jsonb,$5,$6,false)`,
      [versionId, null, opts.skillId, sha256(opts.rootBody), ACTOR, now],
    );
    await c.query(
      `INSERT INTO skill_version_files (org_id, version_id, path, content, media_type, digest)
       VALUES ($1,$2,'SKILL.md',$3,'text/markdown',$4)`,
      [null, versionId, Buffer.from(opts.rootBody, "utf8"), sha256(opts.rootBody)],
    );
    await c.query(
      `INSERT INTO skill_version_files (org_id, version_id, path, content, media_type, digest)
       VALUES ($1,$2,'references/real-content.md',$3,'text/markdown',$4)`,
      [null, versionId, Buffer.from(opts.refBody, "utf8"), sha256(opts.refBody)],
    );
    await c.query("SELECT wave2_publish_skill_version($1, $2)", ["org-platform", versionId]);
    await c.query("INSERT INTO ai_catalog_publications(kind,entity_id,version_id,published_by) VALUES('skill',$1,$2,$3)",[opts.skillId,versionId,ACTOR]);
  });
}

describe("PgAssetFileRepository -- getDirectory / readFile 读到的是真实种入的字节，不是 fixture", () => {
  const ROOT_BODY = "---\nname: 真实技能\n---\n\n# 真实技能\n\n不是 fixture 的 MECE 假设拆解。\n";
  const REF_BODY = "# 真实引用文件\n\n这段内容只应该来自 skill_version_files，不应该来自 FixtureAssetFileRepository。\n";

  beforeAll(async () => {
    await seedPublishedSkill({ skillId: SKILL_ID, rootBody: ROOT_BODY, refBody: REF_BODY });
  });

  it("getDirectory 返回真实的两个文件路径与真实字节数，fixture 的 references/output-schema.md 等路径不出现", async () => {
    const dir = await repo.getDirectory(toOrgId(ORG), "skill", SKILL_ID, "asset-file-reader");
    expect(dir).not.toBeNull();
    expect(dir!.rootFile).toBe("SKILL.md");
    expect(dir!.entries.map((e) => e.path).sort()).toEqual(["SKILL.md", "references/real-content.md"]);
    const ref = dir!.entries.find((e) => e.path === "references/real-content.md")!;
    expect(ref.sizeBytes).toBe(Buffer.byteLength(REF_BODY, "utf8"));
    // Fixture-only paths must never appear on a real-backed skill.
    expect(dir!.entries.map((e) => e.path)).not.toContain("references/output-schema.md");
    expect(dir!.entries.map((e) => e.path)).not.toContain("scripts/validate.py");
  });

  it("readFile 读到与种入时逐字节相同的内容", async () => {
    const rootFile = await repo.readFile(toOrgId(ORG), "skill", SKILL_ID, "SKILL.md", "asset-file-reader");
    expect(rootFile).not.toBeNull();
    expect(rootFile!.body).toBe(ROOT_BODY);

    const refFile = await repo.readFile(toOrgId(ORG), "skill", SKILL_ID, "references/real-content.md", "asset-file-reader");
    expect(refFile).not.toBeNull();
    expect(refFile!.body).toBe(REF_BODY);
  });

  it("组织调用方的写入、删除、重命名均不改变已发布快照", async () => {
    const org = toOrgId(ORG);
    const before = await repo.getDirectory(org, "skill", SKILL_ID, "asset-file-reader");
    expect(before?.readOnly).toBe(true);
    expect(await repo.writeFile(org, "skill", SKILL_ID, "SKILL.md", "new")).toBeNull();
    expect(await repo.deleteFile(org, "skill", SKILL_ID, "references/real-content.md")).toBeNull();
    expect(await repo.renameFile(org, "skill", SKILL_ID, "references/real-content.md", "new.md")).toBeNull();
    expect(await repo.getDirectory(org, "skill", SKILL_ID, "asset-file-reader")).toEqual(before);
  });

  it("未知路径 -> null；未知 assetId -> null（与 fixture 同一个折叠出口）", async () => {
    expect(await repo.readFile(toOrgId(ORG), "skill", SKILL_ID, "no/such/path.md", "asset-file-reader")).toBeNull();
    expect(await repo.getDirectory(toOrgId(ORG), "skill", "sk-does-not-exist", "asset-file-reader")).toBeNull();
  });
});

describe("PgAssetFileRepository -- 非 skill 的 AssetKind 委派给 fixture，不碰 Postgres", () => {
  it("agent 仍然是 FixtureAssetFileRepository 的固定文件树", async () => {
    const dir = await repo.getDirectory(toOrgId(ORG), "agent", "ag-any-id");
    expect(dir).not.toBeNull();
    expect(dir!.rootFile).toBe("AGENT.md");
    expect(dir!.entries.map((e) => e.path)).toContain("prompts/system.md");
  });
});
