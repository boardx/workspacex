// @global-scope-fixture seeder:backfillPlatformSkills: 写 `org-platform` 名下的平台 skill 行。跨 org 可见是产品事实
//   （`pg-skill-contract-repository` 的 `OR sk.org_id = PLATFORM_ORG_ID`），`resetOrgs(<自己的 org>)`
//   碰不到它、`wave2_skill_immutable_trg` 又挡着删除 ⇒ **没有文件能收敛它**。断言侧一律按归属
//   过滤（`withoutPlatformOwnedSkills`），不要按名字——见 issue #2982 / PR #2978。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addOrgMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { backfillPlatformOrg } from "../../scripts/backfill-platform-org";
import { backfillPlatformSkills, OFFICIAL_SKILLS } from "../../scripts/backfill-platform-skills";
import { PgAssetFileRepository } from "../../src/infrastructure/asset/pg-asset-file-repository";
import { FixtureAssetFileRepository } from "../../src/infrastructure/asset/fixture-asset-file-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { toOrgId } from "../../src/domain/org-id";

const ORG = "org-i-platform-asset-file-repo";
const PLATFORM_SKILL = OFFICIAL_SKILLS.find((s) => s.stableName === "xlsx-create")!;

let repo: PgAssetFileRepository;

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  // 同 `platform-owned-skills-real-stack.test.ts`：平台组织/skill 都不由迁移种，
  // 显式跑一次 backfill（2026-08-26 事故先例，见该文件头注）。
  await backfillPlatformOrg();
  await backfillPlatformSkills();
  await resetOrgs(ORG);
  await seedOrg({ orgId: ORG, projectId: "proj-i-platform-asset-file-repo" });
  await addOrgMember(ORG, "asset-file-reader", "admin", null);
  repo = new PgAssetFileRepository(new PgDatabase(appConfig()), new FixtureAssetFileRepository());
}, 180_000);

afterAll(async () => {
  await resetOrgs(ORG);
  // ⚠ 不清理 org-platform 下的 skill 行——同 `platform-owned-skills-real-stack.test.ts`
  // 头注：发布过的 `skill_versions`/`skill_version_files` 被不可变触发器拒绝
  // DELETE/UPDATE，且 org-platform 是跨测试文件常驻的全局共享事实。
});

describe("PgAssetFileRepository -- 平台官方 skill 对全新 org 只读可见（本次修复）", () => {
  it("① 全新 org 从未导入过任何 skill，getDirectory 仍能读到平台 skill 的真实目录，readOnly=true", async () => {
    const dir = await repo.getDirectory(toOrgId(ORG), "skill", PLATFORM_SKILL.skillId, "asset-file-reader");
    expect(dir).not.toBeNull();
    expect(dir!.rootFile).toBe("SKILL.md");
    expect(dir!.entries.map((e) => e.path)).toContain("SKILL.md");
    expect(dir!.currentVersionId).not.toBeNull();
    expect(dir!.readOnly).toBe(true);
  });

  it("① readFile 读到平台 skill SKILL.md 的真实正文（官方 skill 定义本身，不是 fixture/mock）", async () => {
    const file = await repo.readFile(toOrgId(ORG), "skill", PLATFORM_SKILL.skillId, "SKILL.md", "asset-file-reader");
    expect(file).not.toBeNull();
    expect(file!.body).toContain(PLATFORM_SKILL.displayName);
  });

  it("③ 反证：调用方对平台 skill 的 writeFile 仍然返回 null——不会把平台版本写成组织自己的新版本", async () => {
    const file = await repo.readFile(toOrgId(ORG), "skill", PLATFORM_SKILL.skillId, "SKILL.md", "asset-file-reader");
    const written = await repo.writeFile(
      toOrgId(ORG), "skill", PLATFORM_SKILL.skillId, "SKILL.md", `${file!.body}\n\n<!-- 篡改 -->\n`,
    );
    expect(written).toBeNull();

    // 平台那一份原样未变（不是"写成功了但这个会话看不到"）。
    const after = await repo.readFile(toOrgId(ORG), "skill", PLATFORM_SKILL.skillId, "SKILL.md", "asset-file-reader");
    expect(after!.body).toBe(file!.body);
  });
});
