// @global-scope-fixture platform-org-write: 平台定义的 org_id 为空，按 org-platform 发布台账确认跨组织可见。
// @global-scope-fixture seeder:ensurePlatformSkillCatalogSeeded: 平台不可变版本不会随 resetOrgs 删除，按归属过滤，见 #2982。
import { readFileSync } from 'node:fs';
import { skills as SkillContracts } from "@repo/contracts";
import { beforeAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ensureDatabase, migrateOnce, asApp, seedOrg, addOrgMember, resetOrgs } from '../support/db';
import { ensurePlatformOrgSeeded, ensurePlatformSkillCatalogAtStartup, ensurePlatformSkillCatalogSeeded } from '../../src/infrastructure/skill/ensure-platform-skill-catalog';
import { appConfig } from '../../src/infrastructure/db/pg-config';
import { PgDatabase } from '../../src/infrastructure/db/pg-database';
import { catalogRecordEnablement } from '../../src/infrastructure/ai-catalog/catalog-storage';
import { enabledPlatformSkillPacks } from '../../src/infrastructure/skill/ensure-standard-skill-packs';
import { PLATFORM_ORG_ID, toOrgId } from '../../src/domain/org-id';

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
}, 300_000);

// Require both the immutable version and the matching platform release. A published
// version without its directory entry is the exact regression in #8569.
const platformSkillFiles = `
  FROM skills s
  JOIN skill_versions v ON v.skill_id = s.id AND v.org_id IS NOT DISTINCT FROM s.org_id
  JOIN skill_version_files f ON f.version_id = v.id AND f.org_id IS NOT DISTINCT FROM v.org_id
  JOIN ai_catalog_managed m ON m.kind = 'skill' AND m.entity_id = s.id
  JOIN ai_catalog_publications p ON p.kind = m.kind AND p.entity_id = s.id AND p.version_id = v.id
  WHERE s.org_id IS NULL AND s.status = 'enabled' AND v.published
    AND p.publisher_org_id = $1 AND p.audience = 'all' AND cardinality(p.target_org_ids) = 0`;

async function release(stableName: string) {
  const { rows } = await asApp(PLATFORM_ORG_ID, c => c.query<{ id: string; version_id: string }>(
    `SELECT s.id, v.id AS version_id ${platformSkillFiles}
      AND s.stable_name = $2 AND f.path = 'SKILL.md'`, [PLATFORM_ORG_ID, stableName]));
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

it('publishes shipped complete workflow packages through the existing importer and replays without duplicate versions',async()=>{
  const first=await ensurePlatformSkillCatalogSeeded();expect(first.ok).toBe(true);
  if(!first.ok)throw first.error;
  expect(first.report.standardPacks.map(p=>p.packId)).toEqual(enabledPlatformSkillPacks().map(p=>p.packId));
  const releases = () => asApp(PLATFORM_ORG_ID,c=>c.query(`SELECT s.stable_name,v.id,count(f.path)::int AS files
    ${platformSkillFiles}
    AND s.stable_name IN ('knowledge-grounded-answer','document-understanding','skill-authoring','visual-content','audio-transcription','meeting-minutes')
    GROUP BY s.stable_name,v.id ORDER BY s.stable_name,v.id`,[PLATFORM_ORG_ID]));
  const rows = await releases();
  expect(rows.rows).toHaveLength(6);expect(rows.rows.find(r=>r.stable_name==='knowledge-grounded-answer')?.files).toBe(5);expect(rows.rows.find(r=>r.stable_name==='document-understanding')?.files).toBe(3);expect(rows.rows.find(r=>r.stable_name==='skill-authoring')?.files).toBe(4);expect(rows.rows.find(r=>r.stable_name==='visual-content')?.files).toBe(4);
  for(const name of ['audio-transcription','meeting-minutes']) expect(rows.rows.find(r=>r.stable_name===name)?.files).toBe(4);
  const second=await ensurePlatformSkillCatalogSeeded();expect(second.ok).toBe(true);
  if(!second.ok)throw second.error;
  expect(second.report.standardPacks.every(p=>!p.created)).toBe(true);
  expect(second.report.standardPacks.map(p=>p.result)).toEqual(first.report.standardPacks.map(p=>p.result));
  expect((await releases()).rows).toEqual(rows.rows);
},120000);

it('publishes search and MAAU through hosted startup and lists each for ordinary members in two organizations',async()=>{
  await ensurePlatformOrgSeeded();
  const runtimeDb = new PgDatabase(appConfig());
  try {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('MIGRATION_DB_PASSWORD', undefined);
    const seeded = await ensurePlatformSkillCatalogAtStartup(runtimeDb);
    if (!seeded.ok) throw seeded.error;
    expect(seeded.report.org).toBeUndefined();
    expect(seeded.report.standardPacks.find(pack => pack.packId === 'standard-web')).toMatchObject({ ok: true });
    expect(seeded.report.standardPacks.find(pack => pack.packId === 'standard-methods')).toMatchObject({ ok: true });
  } finally {
    vi.unstubAllEnvs();
    await runtimeDb.close();
  }
  const orgs=['standard-a-'+randomUUID(),'standard-b-'+randomUUID()];
  const keys={KERNEL_ALLOW_TEST_PRINCIPAL:'1',KERNEL_AGENT_RUN_AUTOSTART:'0',KERNEL_QUIET:'1'};
  const previous=Object.fromEntries(Object.keys(keys).map(k=>[k,process.env[k]]));Object.assign(process.env,keys);
  for (const orgId of orgs) {
    await seedOrg({orgId,projectId:'project-'+orgId});
    await addOrgMember(orgId,'reader','consultant',null);
    await addOrgMember(orgId,'catalog-admin','admin',null);
  }
  const app=await (await import('../../src/main')).createApp();
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    for (const [stableName, name] of [['free-web-search', '免费多引擎搜索'], ['maau-canvas', 'MAAU 模板']] as const) {
      const { id, version_id: versionId } = await release(stableName);
      for (const orgId of orgs) {
        const list = async () => {
          const response = await fetch(`${base}/skills?entry=library&q=${encodeURIComponent(name)}`, {
            headers: { 'x-kernel-test-principal': `reader:${orgId}` },
          });
          expect(response.status).toBe(200);
          return SkillContracts.operations.listSkills.out.parse(await response.json()).items;
        };
        expect(await list()).toEqual([]);
        const enabled = await fetch(`${base}/organizations/${orgId}/public-ai-catalog/enable`, {
          method: 'POST',
          headers: { 'x-kernel-test-principal': `catalog-admin:${orgId}`, 'content-type': 'application/json' },
          body: JSON.stringify({ kind: 'skill', id, versionId, idempotencyKey: randomUUID() }),
        });
        expect(enabled.status).toBe(201);
        expect(await list()).toMatchObject([{ skillId: id, currentVersionId: versionId, name, status: '已启用' }]);
      }
    }
  }finally{await app.close();for(const [k,v]of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}await resetOrgs(orgs);}
},120000);

/**
 * 发货版本 = 组织**实际收到的正文**，不是一个版本号字符串。
 *
 * #3150 的裁决是把 `standard-web` 的发货版本从 1.1.1 升到 1.1.2。1.1.2 相对 1.1.1 的
 * 唯一实质差异在 `web-artifact`：`SKILL.md` 从 **3384** 字节（semanticVersion 1.0.1）
 * 变成 **5439** 字节（1.0.2，多出有界执行计划 / HTML 必须按 `text/html` 发布 / 证据
 * 措辞硬边界三节）。所以这条断言直接钉**平台组织里生效版本的字节数**——只钉版本号
 * 会在「号升了、正文没下发」时照样绿，那正是 #3181 之前的故障形态
 * （`platform-builtin:standard-web:1.1.2 | failed | SKILL_STARTER_PACK_CONFLICT`
 * 而 `web-artifact` 停在 3384 字节）。
 *
 * ⚠ 反证记录（本 PR 落地时实测）：把 `STANDARD_PLATFORM_PACKS` 的 `standard-web`
 *   改回 1.1.1，这条用例红在 `expected 3384 to be 5439`——它确实在测正文，不是在
 *   复述常量。
 *
 * 后半段钉「其余包不受影响」：全部启用包都 `ok`，一个都没被 standard-web 的升级
 * 连累（#3181 的 per-pack 隔离在真实发货清单上的体现）。
 */
it('ships free web search and preserves the published web-artifact in the platform org', async () => {
  const seeded = await ensurePlatformSkillCatalogSeeded();
  expect(seeded.ok).toBe(true);
  if (!seeded.ok) throw seeded.error;

  // 每个启用包都应导入成功。
  expect(seeded.report.standardPacks.map(p => p.packId)).toEqual(enabledPlatformSkillPacks().map(p => p.packId));
  expect(seeded.report.standardPacks.filter(p => !p.ok)).toEqual([]);

  const rows = await asApp(PLATFORM_ORG_ID, c => c.query<{ semantic_label: string; bytes: number }>(
    `SELECT v.semantic_label, octet_length(f.content)::int AS bytes
       ${platformSkillFiles}
        AND s.stable_name = 'web-artifact' AND f.path = 'SKILL.md'
      ORDER BY v.created_at DESC, v.id DESC
      LIMIT 1`, [PLATFORM_ORG_ID]));
  expect(rows.rows).toHaveLength(1);
  expect(rows.rows[0]!.bytes).toBe(5439);
  expect(rows.rows[0]!.semantic_label).toBe('1.0.2');
  const free = await asApp(PLATFORM_ORG_ID, c => c.query<{ name: string; content: string }>(
    `SELECT s.name, convert_from(f.content, 'UTF8') AS content
       ${platformSkillFiles}
        AND s.stable_name = 'free-web-search' AND f.path = 'SKILL.md'`, [PLATFORM_ORG_ID]));
  expect(free.rows).toEqual([{
    name: '免费多引擎搜索',
    content: readFileSync(new URL('../../../../skills/standard-web/free-web-search/SKILL.md', import.meta.url), 'utf8'),
  }]);
}, 300000);

/**
 * 人类直接指令（2026-09-10）：「新建一个 skill 叫做 MAAU 模板……我可以在 chat 里面说
 * 生成 MAAU 模板，就可以触发这个技能」。这条用例钉的是那句话里的**「在 chat 里面能看到」**
 * ——不是「build.ts 里加了一行」，也不是「starter-pack JSON 里有这个名字」。
 *
 * 与上面 standard-web 那条同一套纪律：钉**平台组织里生效版本的真实字节**，不钉版本号。
 * `standard-methods` 从 1.0.1 升到 1.1.0 的唯一实质差异就是新增 `maau-canvas`
 * （前两个 skill 逐字节不变，由 `skills/standard-methods/scripts/verify.ts` 断言），
 * 所以「号升了、正文没下发」在这里会红在字节数上，而不是悄悄绿掉。
 *
 * ⚠ 反证记录（实测）：把 `STANDARD_PLATFORM_PACKS` 的 `standard-methods` 改回更早的版本，
 *   这条用例会红——1.0.1 时红在 `expected [] to have a length of 2 but got +0`（平台组织里
 *   根本查不到 `maau-canvas`），1.1.0 时红在正文断言（下发的还是调 `wx_image_generate` 的
 *   那一版）。它确实在测下发结果，不是在复述常量。
 */
/** 编辑源的真实字节数——不抄成常量：抄一份就是同一事实第二处声明，改了正文忘了改数字
 *  这条会以"数字没跟上"的形态红，读起来像下发坏了，其实是断言自己过期了。
 *  `scripts/verify.ts` 已经断言过"包里的字节 == 编辑源的字节"，这里再断言"库里的字节 ==
 *  编辑源的字节"，两条接起来就是"库里生效的正文 == 仓库里的正文"。 */
const editingSourceBytes = (path: string): number =>
  readFileSync(new URL(`../../../../skills/standard-methods/maau-canvas/${path}`, import.meta.url)).length;

it('publishes the shipped maau-canvas 3.0.0 with both canvas and sequence diagram fences', async () => {
  const seeded = await ensurePlatformSkillCatalogSeeded();
  expect(seeded.ok).toBe(true);
  if (!seeded.ok) throw seeded.error;
  expect(seeded.report.standardPacks.filter(p => !p.ok)).toEqual([]);

  const rows = await asApp(PLATFORM_ORG_ID, c => c.query<{ name: string; semantic_label: string; path: string; bytes: number }>(
    `SELECT s.name, v.semantic_label, f.path, octet_length(f.content)::int AS bytes
       ${platformSkillFiles}
        AND s.stable_name = 'maau-canvas'
      ORDER BY f.path COLLATE "C"`, [PLATFORM_ORG_ID]));
  expect(rows.rows).toHaveLength(2);
  // 目录里显示的名字就是用户会说出口的那四个字——它是模型匹配这个技能的抓手。
  expect(rows.rows.every(r => r.name === 'MAAU 模板' && r.semantic_label === '3.0.0')).toBe(true);
  expect(rows.rows.map(r => [r.path, r.bytes])).toEqual([
    ['SKILL.md', editingSourceBytes('SKILL.md')],
    ['references/canvas-template.md', editingSourceBytes('references/canvas-template.md')],
  ]);
  // 换代的实质不在版本号上：平台组织里生效的那份正文必须是「不调图像模型、改出 A3 版式」的
  // 那一版。只钉 semantic_label='2.0.0' 会在「号升了、正文还是旧的」时照样绿。
  const entry = await asApp(PLATFORM_ORG_ID, c => c.query<{ body: string }>(
    `SELECT convert_from(f.content,'UTF8') AS body
       ${platformSkillFiles}
        AND s.stable_name = 'maau-canvas' AND f.path = 'SKILL.md'`, [PLATFORM_ORG_ID]));
  const body = entry.rows[0]!.body;
  expect(body).toContain('browser_take_screenshot');
  expect(body).toContain('A3');
  expect(body).not.toContain('wx_image_generate');
  // 3.0.0 的换代实质：默认交付是两个围栏（fabric 画布模板 + 顺序图），A3 退成按需。
  expect(body).toContain('模板: maau');
  expect(body).toContain('sequenceDiagram');
}, 300000);

/**
 * issue #4578 / #4589 / #4613：standard-methods 1.4.0 新增 `design-methods`（设计方法卡片库，WX-S023），
 * 1.5.0 把它升到 1.1.0、加上可执行模板 `references/templates.md`，1.5.1 把它升到 1.1.1、修卡片「产出」
 * 未指向画布模板导致模型绕过 canvas 的问题，1.5.2 把它升到 1.1.2——1.1.1 上线后真实模型复测仍然
 * 绕过 canvas（SKILL.md「能力检查」自己把 journey 列进 mermaid 白名单，比卡片更早影响模型），
 * 1.1.2 在「能力检查」和步骤 5 里各加一条禁止性规则堵住这条路。同上一条的纪律：钉**平台组织里
 * 生效版本的真实字节**等于仓库编辑源，不钉版本号——「号升了、卡片没下发」或「只下发了 SKILL.md、
 * 卡片文件丢了」都会红在这里。
 */
const designMethodsBytes = (path: string): number =>
  readFileSync(new URL(`../../../../skills/standard-methods/design-methods/${path}`, import.meta.url)).length;

it('publishes design-methods 1.1.2 with its index, all four card files and the executable templates', async () => {
  const seeded = await ensurePlatformSkillCatalogSeeded();
  expect(seeded.ok).toBe(true);
  if (!seeded.ok) throw seeded.error;
  expect(seeded.report.standardPacks.filter(p => !p.ok)).toEqual([]);

  const rows = await asApp(PLATFORM_ORG_ID, c => c.query<{ name: string; semantic_label: string; path: string; bytes: number }>(
    `SELECT s.name, v.semantic_label, f.path, octet_length(f.content)::int AS bytes
       ${platformSkillFiles}
        AND s.stable_name = 'design-methods'
      ORDER BY f.path COLLATE "C"`, [PLATFORM_ORG_ID]));
  expect(rows.rows.every(r => r.name === '设计方法卡片库' && r.semantic_label === '1.1.2')).toBe(true);
  const paths = ['SKILL.md', 'references/cards-define.md', 'references/cards-deliver.md', 'references/cards-develop.md',
    'references/cards-discover.md', 'references/method-index.md', 'references/templates.md'];
  expect(rows.rows.map(r => [r.path, r.bytes])).toEqual(paths.map(p => [p, designMethodsBytes(p)]));
}, 300000);

it('puts the authored Qwen visual skill in the actual general-assistant enabled snapshot',async()=>{
 const seeded=await ensurePlatformSkillCatalogSeeded();if(!seeded.ok)throw seeded.error;
 const {PgEnabledSkillVersionReader}=await import('../../src/infrastructure/skill/pg-enabled-skill-version-reader');
 const {PgAgentRunRepository}=await import('../../src/infrastructure/agent-run/pg-agent-run-repository');
 const {discloseDecided}=await import('../../src/application/security/permission-filter');
 const orgId='qwen-snapshot-'+randomUUID();await seedOrg({orgId,projectId:'project-'+orgId});const db=new PgDatabase(appConfig());
 try{
  await addOrgMember(orgId, 'catalog-admin', 'admin', null);
  const { id, version_id: versionId } = await release('visual-content');
  await db.withTenant(toOrgId(orgId), s => catalogRecordEnablement(
    s, orgId, 'skill', id, versionId, id, versionId, 'catalog-admin', randomUUID(),
  ));
  const guarded=await new PgEnabledSkillVersionReader(db).currentEnabledSkillVersionIds(toOrgId(orgId),{projectId:'project-'+orgId,threadId:'thread-'+orgId});
  const disclosed=discloseDecided(guarded,{allowed:true,decisionId:'qwen-snapshot'} as never);
  if(!('payload' in disclosed))throw new Error('snapshot not disclosed');
  expect(disclosed.payload).toContain(versionId);
  const content=await new PgAgentRunRepository(db).readPinnedSkills(toOrgId(orgId),disclosed.payload);
  const visual=content.filter(skill=>skill.stableName==='visual-content');expect(visual).toHaveLength(1);
  expect(visual[0]!.content).toContain('version: 1.0.2');
  for(const name of ['qwen-image-3.0','qwen-image-3.0-pro','z-image-turbo','wx_image_generate','wx_artifact_publish'])expect(visual[0]!.content).toContain(name);
  expect(visual[0]!.content).toBe(readFileSync(new URL('../../../../skills/standard-visual/visual-content/SKILL.md',import.meta.url),'utf8'));
 }finally{await db.close();await resetOrgs([orgId]);}
},120000);
