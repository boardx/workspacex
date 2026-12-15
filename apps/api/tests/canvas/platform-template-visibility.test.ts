import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { asOwner, resetOrgs, seedOrg, addOrgMember, ensureDatabase, migrateOnce } from "../support/db";
import { backfillPlatformOrg } from "../../scripts/backfill-platform-org";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import { AIDT_SHEET_CODES, defaultAidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import { seedPlatformAidtSheetTemplates, PgCanvasTemplateRepository } from "../../src/infrastructure/canvas/pg-canvas-template-repository";
import { createTemplate } from "../../src/application/canvas/create-template";
import { publishTemplate } from "../../src/application/canvas/publish-template";
import { listTemplates } from "../../src/application/canvas/list-templates";
import { mintTemplateVersion } from "../../src/application/canvas/mint-template-version";
import { PLATFORM_ORG_ID } from "../../src/domain/canvas/platform-org";
import { toOrgId } from "../../src/domain/org-id";

const ORG_A = "org-platform-vis-a";
const ORG_B = "org-platform-vis-b";
const ADMIN_A = "u-platform-vis-a";
const ADMIN_B = "u-platform-vis-b";
const SVC = "svc-platform-templates";
const KEY = "persona";

let db: PgDatabase;
let deps: {
  identity: PgIdentityRepository;
  templates: PgCanvasTemplateRepository;
  ids: { next: () => string };
};

const SECTIONS = [
  {
    sectionId: "s1", name: "用户描述", order: 0, required: false, capacity: null,
    key: "description", type: "便利贴列表" as const, aiHint: null,
    layout: { col: 1, row: 1, w: 4, h: 4, cols: 3, max: 6, tone: 0, overflow: "缩小字号" as const },
  },
];

beforeAll(async () => {
  // ⚠ 迁移由各测试自己重放（见 `vitest.config.ts` 那段注释）——漏掉这一步的表现是
  //   `relation "organizations" does not exist`，读起来像"库坏了"，实际是没建。
  ensureDatabase();
  await migrateOnce();
  // ⚠ 平台组织**不**由迁移种（2026-08-26 实测事故：种在迁移里会让每个新迁移出来的
  //   测试库都多一个"有 admin 的组织"，把别的 backfill 脚本的单测计数顶偏）。
  //   同 `backfill-canvas-builtin-templates.ts` 那条纪律，显式跑一次。
  await backfillPlatformOrg();
  db = new PgDatabase(appConfig());
  deps = {
    identity: new PgIdentityRepository(db),
    templates: new PgCanvasTemplateRepository(db),
    ids: { next: () => "d-platform-vis" },
  };
});

afterAll(async () => {
  await db.close();
  await resetOrgs(ORG_A, ORG_B);
  await asOwner((c) => c.query(`DELETE FROM canvas_templates WHERE org_id = $1`, [PLATFORM_ORG_ID]));
});

beforeEach(async () => {
  await resetOrgs(ORG_A, ORG_B);
  await asOwner((c) => c.query(`DELETE FROM canvas_templates WHERE org_id = $1`, [PLATFORM_ORG_ID]));
  for (const [org, admin] of [[ORG_A, ADMIN_A], [ORG_B, ADMIN_B]] as const) {
    const fixture = await seedOrg({ orgId: org, projectId: `${org}-ws` });
    await addOrgMember(org, admin, "admin", fixture.teams.energy ?? null);
  }
  // 平台母版：走**真实用例**（create + publish），与回填脚本同一条路径。
  await createTemplate({ backfill: deps.identity, templates: deps.templates }, {
    userId: SVC, orgId: toOrgId(PLATFORM_ORG_ID), key: KEY,
    displayName: "用户画像", underlyingType: "canvas",
    sections: SECTIONS, visibility: "org-wide", tags: ["工作坊"],
  });
  await publishTemplate({ backfill: deps.identity, templates: deps.templates }, {
    userId: SVC, orgId: toOrgId(PLATFORM_ORG_ID), key: KEY, version: 1, visibility: "org-wide",
  });
});

describe("平台画布模板库", () => {
  it("keeps the published AIDT version visible until its replacement is published and respects archives on restart", async () => {
    const counts = await Promise.all([seedPlatformAidtSheetTemplates(db), seedPlatformAidtSheetTemplates(db)]);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(AIDT_SHEET_CODES.length);
    const orgId = toOrgId(ORG_A), userId = "u-aidt-template-member";
    await addOrgMember(ORG_A, userId, "consultant", null);
    const memberTemplates = async () => (await listTemplates(deps, { orgId, userId, filter: "published", forBinding: true })).templates;
    const before = await memberTemplates();
    for (const code of AIDT_SHEET_CODES) {
      const template = defaultAidtSheetTemplate(code);
      expect(before.find(row => row.key === template.key)).toMatchObject({ ...template, platform: true, status: "published" });
    }
    const master = defaultAidtSheetTemplate("3-1");
    const admin = { backfill: deps.identity, templates: deps.templates };
    const actor = { orgId: toOrgId(PLATFORM_ORG_ID), userId: SVC };
    const redesigned = master.sections.map(section => section.key === "name" ? { ...section, name: "受访者代称" } : section);
    const draft = await mintTemplateVersion(admin, { ...actor, key: master.key, displayName: master.displayName,
      underlyingType: "canvas", visibility: "org-wide", sections: redesigned, size: master.size,
      gridCols: master.gridCols, gridRows: master.gridRows });
    expect(draft.version).toBe(2);
    expect((await memberTemplates()).find(row => row.key === master.key)?.version).toBe(1);
    await publishTemplate(admin, { ...actor, key: master.key, version: draft.version, visibility: "org-wide" });
    expect((await memberTemplates()).find(row => row.key === master.key)).toMatchObject({
      platform: true, version: 2, sections: redesigned, size: "A1",
    });
    await db.withTenant(actor.orgId, s => s.query(
      "UPDATE canvas_templates SET status='archived', archived_from='published' WHERE org_id=$1 AND key=$2 AND status='published'",
      [actor.orgId, master.key],
    ));
    expect(await seedPlatformAidtSheetTemplates(db)).toBe(0);
    expect((await memberTemplates()).filter(row => row.key === master.key)).toHaveLength(0);
  });

  it("① 两个互不相干的组织**都**看得见同一份母版", async () => {
    for (const [org, admin] of [[ORG_A, ADMIN_A], [ORG_B, ADMIN_B]] as const) {
      const { templates } = await listTemplates(deps, {
        userId: admin, orgId: toOrgId(org), filter: "all",
      });
      const master = templates.find((t) => t.key === KEY);
      expect(master, `org=${org} 应当看得见平台母版`).toBeDefined();
      expect(master!.platform).toBe(true);
      expect(master!.status).toBe("published");
    }
  });

  it("② 母版对组织**只读** —— 是 RLS 层面的事实，不是前端的一句 if", async () => {
    // 以 ORG_A 的租户上下文去改平台那一行：RLS 的 USING 只放 SELECT，
    // 写策略仍然严格按 app.current_org ⇒ 影响 0 行。
    const affected = await db.withTenant(toOrgId(ORG_A), async (s) => {
      // ⚠ `s.query` 的返回类型没有 `rowCount`（会话封装只暴露 `rows`），所以用
      //   `RETURNING` 把被改的行数变成**行**——这比 rowCount 更直接：它同时证明
      //   「哪一行被改了」，而 rowCount 只给一个数字。
      const r = await s.query<{ key: string }>(
        `UPDATE canvas_templates SET display_name = '被别的组织改了'
          WHERE org_id = $1 AND key = $2
       RETURNING key`,
        [PLATFORM_ORG_ID, KEY],
      );
      return r.rows.length;
    });
    expect(affected).toBe(0);

    // 反证：库里那一行确实没被改（只断言 rowCount 不够——0 行也可能是没匹配上）。
    const after = await asOwner((c) =>
      c.query<{ display_name: string }>(
        `SELECT display_name FROM canvas_templates WHERE org_id = $1 AND key = $2`,
        [PLATFORM_ORG_ID, KEY],
      ),
    );
    expect(after.rows[0]?.display_name).toBe("用户画像");
  });

  it("legacy organization rows stay private and cannot shadow a published platform version", async () => {
    await db.withTenant(toOrgId(ORG_A), s => s.query(
      `INSERT INTO canvas_templates
        (org_id, key, version, display_name, status, builtin, visibility, underlying_type, sections)
       VALUES ($1,$2,1,'Private persona','published',false,'org-wide','canvas','[]'),
              ($1,'legacy-private',1,'Private','published',false,'org-wide','canvas','[]')`,
      [ORG_A, KEY],
    ));
    for (const [org, userId] of [[ORG_A, ADMIN_A], [ORG_B, ADMIN_B]] as const) {
      const { templates } = await listTemplates(deps, { orgId: toOrgId(org), userId });
      expect(templates).toEqual([expect.objectContaining({ key: KEY, displayName: "用户画像", platform: true })]);
    }
    const legacy = await db.withTenant(toOrgId(ORG_A), s => s.query(
      "SELECT key FROM canvas_templates WHERE org_id = $1", [ORG_A],
    ));
    expect(legacy.rows).toHaveLength(2);
  });
});
