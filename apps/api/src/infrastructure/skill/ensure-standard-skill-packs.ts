import { AIDT_OPT_IN_SKILL_PACKS, isAidtModuleEnabled } from '../aidt/aidt-module';
import { catalogMarkManaged, catalogMarkPublished } from '../ai-catalog/catalog-publication-ledger';
import type { DatabasePort } from '../../application/ports/database.port';
import { importSkillStarterPack, SkillStarterPackConflictError } from '../../application/skill-import/import-skill-starter-pack';
import { PLATFORM_ORG_ID, toOrgId } from '../../domain/org-id';
import { PgIdentityRepository } from '../identity/pg-identity-repository';
import { FileSkillStarterPackSource, REPO_SKILL_STARTER_PACK_ROOT, resolveSkillStarterPackRoot } from './file-skill-starter-pack-source';
import { PgSkillStarterImportRepository } from './pg-skill-starter-import-repository';

/** Shipped release manifests, not model-selected paths or mutable remote candidates. */
export const STANDARD_PLATFORM_PACKS = [
  {packId:'standard-web',packVersion:'1.1.4'},
  {packId:'data-workflows',packVersion:'1.0.0'},
  {packId:'standard-methods',packVersion:'1.5.3'},
  {packId:'standard-context',packVersion:'1.1.1'},
  {packId:'standard-canvas',packVersion:'1.0.1'},
  {packId:'standard-document',packVersion:'1.2.0'},
  {packId:'standard-authoring',packVersion:'1.0.0'},
  {packId:'standard-visual',packVersion:'1.0.2'},
  {packId:'standard-audio',packVersion:'1.1.2'},
  {packId:'maau-diagnostics',packVersion:'2.0.1'},
] as const;

/** Include shipped AIDT packs alongside the existing platform catalog. */
export function enabledPlatformSkillPacks(): readonly { readonly packId: string; readonly packVersion: string }[] {
  return isAidtModuleEnabled() ? [...AIDT_OPT_IN_SKILL_PACKS, ...STANDARD_PLATFORM_PACKS] : STANDARD_PLATFORM_PACKS;
}

/**
 * 一个包炸掉，**不许**让后面的包收不到。
 *
 * ## 这是独立缺陷，不是升级路径的附属品
 *
 * 真实 Postgres 实测（全新库，把第一项 `standard-web` 指向一个不存在的版本
 * `9.9.9` 让它必然失败）：`starter_pack_imports` 里**只有一行**
 * `platform-builtin:standard-web:9.9.9`，其余八个包**零行**——第一个包抛出来的
 * 异常直接把整个 for 循环掀了，`ensurePlatformSkillCatalogSeeded` 的外层 catch
 * 把它折成 `{ok:false}`，日志里看到的是「种子失败」这一句笼统的话，而实际后果是
 * **九个包一个都没进去**。`standard-web` 恰好排在第一项，所以任何让它失败的原因
 * （版本写错、包文件损坏、名字撞了……）都等价于「全部标准 skill 集体消失」。
 *
 * per-pack 边界让爆炸半径回到它应有的大小：失败的那个包记成 `failed` 并带上原因，
 * 其余八个照常导入。返回值里如实带上每个包的成败，调用方决定怎么记日志——
 * 这里不吞掉任何东西，只是不让一个包的失败替其它八个包做决定。
 */
export interface StandardPackSeedOutcome {
  readonly packId: string;
  readonly packVersion: string;
  readonly ok: boolean;
  readonly created?: boolean;
  readonly result?: Awaited<ReturnType<typeof importSkillStarterPack>>["result"];
  /** 这一版不再发货、本次被下线的旧 skill（issue #3733；重放也会算）。 */
  readonly retiredSkillIds?: readonly string[];
  readonly error?: unknown;
}

/**
 * 这段自愈逻辑从哪儿读 pack 文件。
 *
 * ⚠ 此前只有写死的仓库相对路径，而运行中的 API 走的是 DI 里的 `SKILL_STARTER_PACK_ROOT`
 *   （`kernel.module.ts`）——**同一件事的两份声明**。两份在开发机上恰好都对，在别处不一定：
 *   桌面/单机形态把仓库子集解包到 bundle 里运行，相对路径是否还指向那堆 pack 取决于打包
 *   布局，而不取决于这里写了什么。部署显式配置过的那一份是更可信的那一份，优先用它；
 *   没配时才退回相对路径，既有部署逐字不变。
 */
export function standardPackRoot(): string {
  // 标准包自愈 seed 一直带仓库相对路径兜底（生产亦然），保持不变；配置解析走同一个入口。
  return resolveSkillStarterPackRoot() ?? REPO_SKILL_STARTER_PACK_ROOT;
}

export function standardPackKey(pack: { packId: string; packVersion: string }): string {
  return `platform-builtin:${pack.packId}:${pack.packVersion}`;
}

export async function ensureStandardSkillPacksSeeded(
  db: DatabasePort,
  actorId: string,
  packs: readonly { readonly packId: string; readonly packVersion: string }[] = enabledPlatformSkillPacks(),
): Promise<readonly StandardPackSeedOutcome[]> {
  const aidtEnabled = isAidtModuleEnabled();
  const selected = packs.filter((pack) => !AIDT_OPT_IN_SKILL_PACKS.some(optional => optional.packId === pack.packId) || aidtEnabled);
  if (selected.length === 0) return [];
  const source = new FileSkillStarterPackSource(standardPackRoot());
  const deps = { identities: new PgIdentityRepository(db), packs: source, imports: new PgSkillStarterImportRepository(db) };
  const reports: StandardPackSeedOutcome[] = [];
  const orgId = toOrgId(PLATFORM_ORG_ID);
  const importAndPublish = async (pack: { packId: string; packVersion: string }) => {
    const outcome = await importSkillStarterPack(deps, {
      actorId, orgId, packId: pack.packId, packVersion: pack.packVersion,
      idempotencyKey: standardPackKey(pack),
    });
    await db.withTenant(orgId, async session => {
      for (const [index, skillId] of outcome.result.skillIds.entries()) {
        const versionId = outcome.result.versionIds[index];
        if (!versionId) throw new Error("platform_pack_version_missing");
        await catalogMarkManaged(session, "skill", skillId);
        await catalogMarkPublished(session, "skill", skillId, versionId, actorId);
      }
    });
    return outcome;
  };

  // A pre-ledger installation may have the complete shipped release but no
  // successful receipt. Only the platform seeder can re-establish its lineage.
  // Keep the ordinary importer (including its tenant conflict checks) unchanged.
  const recover = async (pack: typeof selected[number], conflict: unknown) => {
    if (!(conflict instanceof SkillStarterPackConflictError)) throw conflict;
    const { SERVICE_ACTOR_ID } = await import("./ensure-platform-skill-catalog");
    if (actorId !== SERVICE_ACTOR_ID) throw conflict;
    const { matchingLegacyPack, checkStandardSkillPack } = await import("./standard-skill-pack-health");
    return db.withTenant(orgId, async session => {
      await session.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [orgId]);
      const prior = await matchingLegacyPack(db, pack);
      if (!prior) throw conflict;
      for (const entry of prior.entries) {
        await catalogMarkManaged(session, "skill", entry.skillId);
        await catalogMarkPublished(session, "skill", entry.skillId, entry.versionId, actorId);
      }
      // Register the exact historical release first. The usual upgrade path now
      // owns the old IDs and appends only versions whose content has changed.
      const restored = await importAndPublish(prior);
      if (restored.retiredSkillIds.length || prior.entries.some(({ skillId, versionId }, i) =>
          restored.result.skillIds[i] !== skillId || restored.result.versionIds[i] !== versionId)) throw conflict;
      const outcome = prior.packVersion === pack.packVersion ? restored : await importAndPublish(pack);
      if (outcome.retiredSkillIds.length || prior.entries.some(e => !outcome.result.skillIds.includes(e.skillId)) ||
          !(await checkStandardSkillPack(db, pack)).ok) throw conflict;
      return outcome;
    });
  };
  for (const pack of selected) {
    try {
      const outcome = await importAndPublish(pack).catch((error: unknown) => recover(pack, error));
      reports.push({ ...pack, ok: true, ...outcome });
    } catch (error) {
      reports.push({ ...pack, ok: false, error });
    }
  }
  return reports;
}
