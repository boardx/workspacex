/**
 * WorkspaceX Local calls this script with no arguments during its owner bootstrap.
 * For a deployed API use application credentials and pin one enabled pack:
 *   pnpm --filter @repo/api exec tsx scripts/backfill-standard-skill-packs.ts --pack standard-methods --check
 *   pnpm --filter @repo/api exec tsx scripts/backfill-standard-skill-packs.ts --pack standard-methods --apply
 * Exit 0 on success, 1 on failure (including incomplete readback), 2 on invalid arguments.
 */
import { isCliEntry } from "./cli-entry";
import { PLATFORM_ORG_ID, toOrgId } from "../src/domain/org-id";
import { PgDatabase } from "../src/infrastructure/db/pg-database";
import { appConfig, migrationConfig } from "../src/infrastructure/db/pg-config";
import { SERVICE_ACTOR_ID } from "../src/infrastructure/skill/ensure-platform-skill-catalog";
import {
  enabledPlatformSkillPacks,
  ensureStandardSkillPacksSeeded,
  type StandardPackSeedOutcome,
} from "../src/infrastructure/skill/ensure-standard-skill-packs";
import {
  canRepairStandardSkillPack,
  checkStandardSkillPack,
} from "../src/infrastructure/skill/standard-skill-pack-health";

const prefix = "[backfill-standard-skill-packs]";

class PackFailure extends Error {
  constructor(readonly code: string) { super(); }
}

export async function backfillStandardSkillPacks(): Promise<readonly StandardPackSeedOutcome[]> {
  const db = new PgDatabase(migrationConfig());
  try {
    return await ensureStandardSkillPacksSeeded(db, SERVICE_ACTOR_ID);
  } finally {
    await db.close();
  }
}

function reportBootstrap(outcomes: readonly StandardPackSeedOutcome[]): number {
  const created = outcomes.filter((o) => o.ok && o.created).map((o) => o.packId);
  const existed = outcomes.filter((o) => o.ok && !o.created).map((o) => o.packId);
  const failed = outcomes.filter((o) => !o.ok);
  console.log(
    `${prefix} 完成：新导入 ${String(created.length)} 个` +
    (created.length > 0 ? `（${created.join(", ")}）` : "") +
    `，${String(existed.length)} 个已存在跳过` +
    (existed.length > 0 ? `（${existed.join(", ")}）` : "") + "。",
  );
  for (const f of failed) console.error(`${prefix} ${f.packId}@${f.packVersion} seed_failed`);
  return failed.length > 0 ? 1 : 0;
}

async function runTargeted(argv: readonly string[]): Promise<number> {
  // Only the two exact forms are accepted. Never discard arguments to recover the owner bootstrap.
  const [flag, id, mode] = argv[0] === "--pack" ? argv : [argv[1], argv[2], argv[0]];
  if (argv.length !== 3 || flag !== "--pack" || !id?.trim() || (mode !== "--check" && mode !== "--apply")) {
    console.error(`${prefix} invalid_arguments --pack <packId> (--check | --apply)`);
    return 2;
  }
  const pack = enabledPlatformSkillPacks().find((p) => p.packId === id);
  if (!pack) {
    console.error(`${prefix} unknown_or_disabled_pack`);
    return 2;
  }

  let db: PgDatabase;
  try {
    db = new PgDatabase(appConfig());
  } catch {
    console.error(`${prefix} invalid_db_config`);
    return 1;
  }
  const label = `${prefix} ${pack.packId}@${pack.packVersion}`;
  const checkOrRepair = async () => {
    let health = await checkStandardSkillPack(db, pack);
    if (mode === "--apply" && !health.ok && canRepairStandardSkillPack(health.code)) {
      const outcomes = await ensureStandardSkillPacksSeeded(db, SERVICE_ACTOR_ID, [pack]);
      const [outcome] = outcomes;
      if (outcomes.length !== 1 || !outcome?.ok || outcome.retiredSkillIds?.length ||
          outcome.packId !== pack.packId || outcome.packVersion !== pack.packVersion) {
        throw new PackFailure("seed_failed");
      }
      health = await checkStandardSkillPack(db, pack);
    }
    if (!health.ok) {
      const code = /^[a-z0-9_]{1,80}$/i.test(health.code) ? health.code : "check_failed";
      throw new PackFailure(`${code} missing=${health.missing.length}`);
    }
  };
  try {
    // Nested withTenant calls share this transaction. A failed readback must roll back the import.
    if (mode === "--apply") {
      await db.withTenant(toOrgId(PLATFORM_ORG_ID), async session => {
        await session.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [PLATFORM_ORG_ID]);
        await checkOrRepair();
      });
    } else await checkOrRepair();
    console.log(`${label} ok`);
    return 0;
  } catch (error) {
    if (!(error instanceof PackFailure)) throw error;
    console.error(`${label} ${error.code}`);
    return 1;
  } finally {
    await db.close();
  }
}

export async function runBackfillStandardSkillPacks(argv: readonly string[]): Promise<number> {
  try {
    if (argv.length === 0) return reportBootstrap(await backfillStandardSkillPacks());
    return await runTargeted(argv);
  } catch {
    console.error(`${prefix} backfill_failed`);
    return 1;
  }
}

if (isCliEntry(import.meta.url)) {
  process.exitCode = await runBackfillStandardSkillPacks(process.argv.slice(2));
}
