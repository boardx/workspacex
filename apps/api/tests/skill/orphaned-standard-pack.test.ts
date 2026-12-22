// @global-scope-fixture seeder:ensureStandardSkillPacksSeeded: 每例回滚到 1.5.2，afterAll 只删除本文件创建的独立库。
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { TenantSession } from "../../src/application/ports/database.port";
import {
  importSkillStarterPack, SkillStarterPackConflictError,
} from "../../src/application/skill-import/import-skill-starter-pack";
import { PLATFORM_ORG_ID, toOrgId } from "../../src/domain/org-id";
import { migrate } from "../../src/infrastructure/db/migrator";
import { appConfig, migrationConfig } from "../../src/infrastructure/db/pg-config";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import {
  ensurePlatformOrgSeeded, SERVICE_ACTOR_ID,
} from "../../src/infrastructure/skill/ensure-platform-skill-catalog";
import {
  ensureStandardSkillPacksSeeded, standardPackKey, standardPackRoot, type StandardPackSeedOutcome,
} from "../../src/infrastructure/skill/ensure-standard-skill-packs";
import { FileSkillStarterPackSource } from "../../src/infrastructure/skill/file-skill-starter-pack-source";
import { PgSkillStarterImportRepository } from "../../src/infrastructure/skill/pg-skill-starter-import-repository";
import { checkStandardSkillPack } from "../../src/infrastructure/skill/standard-skill-pack-health";
import { dropDatabaseAfterDraining } from "../support/drop-database";

const database = `wsx_orphan_${randomUUID().replaceAll("-", "")}`;
const platform = toOrgId(PLATFORM_ORG_ID);
const previous = { packId: "standard-methods", packVersion: "1.5.2" };
const current = { ...previous, packVersion: "1.5.3" };
let created = false;
let original: NonNullable<StandardPackSeedOutcome["result"]>;

async function withAdmin(fn: (client: pg.Client) => Promise<void>) {
  const admin = new pg.Client({ ...migrationConfig(), database: "postgres" });
  await admin.connect();
  try { await fn(admin); } finally { await admin.end(); }
}

beforeAll(async () => {
  await withAdmin(async admin => {
    await admin.query(`CREATE DATABASE ${database}`);
    created = true;
  });
  vi.stubEnv("PGDATABASE", database);
  await migrate(migrationConfig());
  await ensurePlatformOrgSeeded();
  const db = new PgDatabase(appConfig());
  try {
    const [seed] = await ensureStandardSkillPacksSeeded(db, SERVICE_ACTOR_ID, [previous]);
    if (!seed?.ok || !seed.result) throw seed?.error ?? new Error("missing_fixture_pack");
    original = seed.result;
    expect(original.skillIds).toHaveLength(4);
  } finally {
    await db.close();
  }
}, 300_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  if (created) await withAdmin(async admin => { await dropDatabaseAfterDraining(admin, database); });
});

async function receipts(s: TenantSession) {
  return (await s.query(
    `SELECT id, pack_version, status, failure_code, result_json
       FROM starter_pack_imports WHERE org_id=$1 AND pack_id=$2 ORDER BY pack_version`,
    [platform, current.packId],
  )).rows;
}

async function catalog(s: TenantSession) {
  return (await s.query(
    `SELECT sk.id, sk.stable_name, sk.name, sk.status, l.enabled,
            EXISTS(SELECT 1 FROM ai_catalog_managed m WHERE m.kind='skill' AND m.entity_id=sk.id) AS managed,
            ARRAY(SELECT v.id FROM skill_versions v WHERE v.skill_id=sk.id AND v.published
                  ORDER BY v.created_at, v.id) AS versions,
            ARRAY(SELECT p.version_id FROM ai_catalog_publications p
                  WHERE p.kind='skill' AND p.entity_id=sk.id AND p.publisher_org_id=$1
                  ORDER BY p.version_id) AS releases
       FROM skills sk
       LEFT JOIN capability_listings l ON l.org_id=$1 AND l.kind='skill' AND l.id=sk.id
      WHERE sk.org_id IS NULL AND sk.stable_name IN (
        SELECT stable_name FROM skills WHERE id=ANY($2::text[])
      ) ORDER BY array_position($2::text[], sk.id)`,
    [platform, original.skillIds],
  )).rows;
}

// Keep the real skill/version/file rows. Only owner setup can remove the receipt and ledger.
// The conflict, recovery and replay run with the same grants and RLS as the API.
async function withOrphans(test: (db: PgDatabase, s: TenantSession) => Promise<void>) {
  const db = new PgDatabase(migrationConfig());
  const rollback = new Error("rollback_fixture");
  try {
    await db.withTenant(platform, async s => {
      await s.query("DELETE FROM ai_catalog_publications WHERE kind='skill' AND entity_id=ANY($1::text[])", [original.skillIds]);
      await s.query("DELETE FROM ai_catalog_managed WHERE kind='skill' AND entity_id=ANY($1::text[])", [original.skillIds]);
      await s.query("DELETE FROM starter_pack_imports WHERE org_id=$1 AND id=$2", [platform, original.importId]);
      await s.query("SET LOCAL ROLE app_rw");
      const orphaned = await catalog(s);
      expect(orphaned).toHaveLength(4);
      orphaned.forEach((row, i) => expect(row).toMatchObject({
        id: original.skillIds[i], status: "enabled", enabled: true,
        versions: [original.versionIds[i]], managed: false, releases: [],
      }));
      expect(orphaned.map(row => row.stable_name)).toEqual([
        "interview-synthesis", "user-research-planning", "maau-canvas", "design-methods",
      ]);
      expect(orphaned[2]?.name).toBe("MAAU 模板");
      await expect(importSkillStarterPack({
        identities: new PgIdentityRepository(db), packs: new FileSkillStarterPackSource(standardPackRoot()),
        imports: new PgSkillStarterImportRepository(db),
      }, {
        ...current, orgId: platform, actorId: SERVICE_ACTOR_ID, idempotencyKey: standardPackKey(current),
      })).rejects.toBeInstanceOf(SkillStarterPackConflictError);
      expect(await receipts(s)).toMatchObject([
        { pack_version: current.packVersion, status: "failed", failure_code: "SKILL_STARTER_PACK_CONFLICT" },
      ]);
      await test(db, s);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await db.close();
  }
}

it("adopts the exact 1.5.2 release, upgrades all four entries in place and replays without duplicates", () =>
  withOrphans(async (db, s) => {
    const [failed] = await receipts(s);
    expect(await checkStandardSkillPack(db, current)).toMatchObject({ ok: false, code: "IMPORT_FAILED" });
    const [first] = await ensureStandardSkillPacksSeeded(db, SERVICE_ACTOR_ID, [current]);
    if (!first?.ok || !first.result) throw first?.error ?? new Error("missing_repaired_pack");
    const upgraded = first.result;
    expect(upgraded.skillIds).toEqual(original.skillIds);
    expect(upgraded.versionIds[0]).not.toBe(original.versionIds[0]);
    expect(upgraded.versionIds.slice(1)).toEqual(original.versionIds.slice(1));
    // The consumer selects the most recently published offer, even when both
    // versions were restored in the very same transaction.
    const offers = await s.query<{ version_id: string; newest: boolean }>(
      `SELECT version_id, published_at > min(published_at) OVER () AS newest
         FROM ai_catalog_offers('skill') WHERE available AND entity_id=$1
         ORDER BY published_at DESC, version_id DESC`, [original.skillIds[0]],
    );
    expect(offers.rows).toEqual([
      { version_id: upgraded.versionIds[0], newest: true },
      { version_id: original.versionIds[0], newest: false },
    ]);
    const imports = await receipts(s);
    expect(imports).toMatchObject([
      { pack_version: previous.packVersion, status: "succeeded", result_json: {
        skillIds: original.skillIds, versionIds: original.versionIds, packDigest: original.packDigest,
      } },
      { id: failed?.id, pack_version: current.packVersion, status: "succeeded", failure_code: null },
    ]);
    const restored = await catalog(s);
    expect(restored).toHaveLength(4);
    restored.forEach((row, i) => {
      const versions = [...new Set([original.versionIds[i], upgraded.versionIds[i]])];
      expect(row).toMatchObject({
        id: original.skillIds[i], status: "enabled", enabled: true, managed: true,
        versions, releases: [...versions].sort(),
      });
    });
    expect(await checkStandardSkillPack(db, current)).toMatchObject({ ok: true, missing: [] });

    const [again] = await ensureStandardSkillPacksSeeded(db, SERVICE_ACTOR_ID, [current]);
    expect(again).toMatchObject({ ok: true, created: false, result: upgraded });
    expect(await catalog(s)).toEqual(restored);
    expect(await receipts(s)).toEqual(imports);
  }));

it.each(["NAME_CHANGED", "SKILL_DISABLED"])("preserves the entire pack after an administrator change (%s)", (code) =>
  withOrphans(async (db, s) => {
    const id = original.skillIds[2];
    if (code === "NAME_CHANGED") {
      await s.query("UPDATE skills SET name=$1 WHERE id=$2", ["MAAU 管理员定制模板", id]);
    } else {
      await s.query("UPDATE capability_listings SET enabled=false WHERE org_id=$1 AND id=$2", [platform, id]);
    }
    const before = await catalog(s);
    expect(await checkStandardSkillPack(db, current)).toMatchObject({ ok: false, code });
    const [result] = await ensureStandardSkillPacksSeeded(db, SERVICE_ACTOR_ID, [current]);
    expect(result?.ok).toBe(false);
    expect(await catalog(s)).toEqual(before);
    expect(await receipts(s)).toMatchObject([{ pack_version: current.packVersion, status: "failed" }]);
  }));
