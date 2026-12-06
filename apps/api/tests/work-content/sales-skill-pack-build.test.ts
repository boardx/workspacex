/**
 * sales-skill-pack-build.test.ts —— Phase 20 CT07
 * （`05-content-lines.md` R3 步骤 7 / V1；契约束 `work-content`）。
 *
 * 断言 user_visible_behavior：D005 矩阵行 14 个销售 Skill 与 W015/W016/W018 额外依赖
 * （S035/S033/S010/S009，共 18 个 v2 实体）按 SKILL.md + references/ 产出、构建脚本产出
 * starter-pack JSON，每个文件 digest=sha256、重复构建 digest 不变；篡改任一 SKILL.md 或引用
 * 未 PASS/格式非法的 metadata.work 后构建退出非 0 并指名文件。
 *
 * 不连接数据库——本 feature 只是构建脚本 + 文件系统，纯函数级验证，与 CT01 研究线测试同类。
 */
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { WorkSkillManifest } from "@repo/contracts/work-skill-meta";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  buildWorkSalesPack,
  DEFAULT_ROOT,
  PACK_ID,
  PACK_VERSION,
  WorkContentPackBuildError,
  checkCommittedPack,
  specFor,
} from "../../scripts/build-work-sales-skill-pack";
import { buildWorkResearchPack } from "../../scripts/build-work-research-skill-pack";
import { serializePack } from "../../scripts/work-content-pack";
import { grade as gradeS022 } from "../../../../evals/work-stack/S022/grader";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";

/**
 * D005 销售线矩阵行的 14 个 Skill + W015/W016/W018 额外依赖的 4 个 Skill
 * （05-content-lines.md R3.7；DIGITALHUMAN-COMPOSITION-MATRIX.md 第 11 行 D005，
 * WORKFLOW-SKILL-MATRIX.md 第 21/22/24 行）。
 */
const EXPECTED_STABLE_IDS = [
  "S021", "S022", "S023", "S024", "S025", "S026", "S005", "S028", "S029", "S030", "S031", "S032", "S034", "S036",
  "S035", "S033", "S010", "S009",
].sort();

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** 把真实源拷到一份临时目录，测试可以在拷贝上「篡改」而不动仓库内容。 */
function copyRootToTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), "work-sales-pack-"));
  cpSync(DEFAULT_ROOT, dir, { recursive: true });
  return dir;
}

describe("CT07 · 销售线 Skill 包构建（work-sales starter-pack）", () => {
  it("S022 refuses a missing ICP response without its structured field list", () => {
    const pack = buildWorkSalesPack();
    const skill = pack.skills.find(entry => entry.name === "S022");
    const manifest = WorkSkillManifest.parse(skill?.manifest.work);
    const validate = newWorkSkillSchemaValidator().compile(manifest.outputSchema);
    const detail = "Incomplete ICP";

    expect(validate({ error: { code: "TIERING_ICP_UNDEFINED", detail } })).toBe(false);
    expect(validate({ error: { code: "TIERING_ICP_UNDEFINED", detail, missingFields: [] } })).toBe(false);
    expect(validate({ error: { code: "TIERING_ICP_UNDEFINED", detail, missingFields: ["industries"] } })).toBe(false);
    expect(validate({ error: { code: "TIERING_ICP_UNDEFINED", detail, missingFields: ["industry"] } })).toBe(true);
    expect(validate({ error: { code: "TIERING_EMPTY_SCOPE", detail } })).toBe(true);
  });

  it("S022 scores the original complete-ICP case using only the bundled program", () => {
    const pack = buildWorkSalesPack();
    const skill = pack.skills.find(entry => entry.name === "S022");
    const file = skill?.files.find(entry => entry.path === "scripts/score-accounts.mjs");
    expect(file).toBeDefined();
    const cases = readFileSync(resolve(__dirname, "../../../../evals/work-stack/S022/cases.jsonl"), "utf8")
      .trim().split("\n").map(line => JSON.parse(line));
    const directory = mkdtempSync(join(tmpdir(), "s022-packed-"));
    try {
      const scorer = join(directory, "score-accounts.mjs");
      writeFileSync(scorer, Buffer.from(file!.contentBase64, "base64"));
      for (const id of ["E1", "P1"]) {
        const example = cases.find(row => row.id === id);
        const run = spawnSync(process.execPath, [scorer], { encoding: "utf8", input: JSON.stringify(example.input) });
        expect(run.stderr).toBe("");
        expect(run.status).toBe(0);
        const result = JSON.parse(run.stdout);
        expect(gradeS022(example.expect.assertions, result, { toolCalls: [] })).toEqual({ outcome: "pass", reason: null });
        if (id === "E1") {
          expect(result.accounts).toHaveLength(12);
          expect(result.accounts[0].engagement.usedWeight).toBe(8);
          expect(result.accounts[0].engagement.rows.find((row: { signalId: string }) => row.signalId === "inboundThread")?.state)
            .toBe("not-queried");
        }
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("S024 derives a shared criterion from the bundled reader's supplied seed snapshots", () => {
    const scorer = buildWorkSalesPack().skills.find(row => row.name === "S024")?.files
      .find(file => file.path === "scripts/derive-seed-criteria.mjs");
    expect(scorer).toBeDefined();
    const suite = resolve(__dirname, "../../../../evals/work-stack/S024");
    const example = readFileSync(join(suite, "cases.jsonl"), "utf8").trim().split("\n")
      .map(line => JSON.parse(line)).find(row => row.id === "E2");
    const fixture = JSON.parse(readFileSync(join(suite, "fixtures/e2-seeds.json"), "utf8"));
    const documents = fixture.documents.filter((row: { sourceId: string }) => example.input.seedCustomerRefs.includes(row.sourceId));
    const provided = { icp: example.input.icp, seedCustomerRefs: example.input.seedCustomerRefs, documents, now: fixture.asOf };
    const directory = mkdtempSync(join(tmpdir(), "s024-packed-"));
    try {
      const executable = join(directory, "derive-seed-criteria.mjs");
      writeFileSync(executable, Buffer.from(scorer!.contentBase64, "base64"));
      const run = (input: typeof provided) => {
        const result = spawnSync(process.execPath, [executable], { encoding: "utf8", input: JSON.stringify(input) });
        expect(result.stderr).toBe("");
        expect(result.status).toBe(0);
        return JSON.parse(result.stdout);
      };
      const result = run(provided);
      expect(result.criteria.slice(0, example.input.icp.criteria.length)).toEqual(example.input.icp.criteria);
      expect(result.criteria).toContainEqual(expect.objectContaining({
        origin: "evidence",
        predicate: "汽配二级供应商",
        evidenceRef: expect.objectContaining({ sourceId: "seed-1" }),
      }));
      expect(JSON.stringify(result)).not.toContain("贸易商");
      expect(run({ ...provided, documents: documents.slice(1) })).toEqual({
        error: expect.objectContaining({ code: "SOURCE_DENIED" }),
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("对 18 个 v2 实体各产出恰好一份 SKILL.md，v2 ID 齐全且不重复（无半个 pack）", () => {
    const pack = buildWorkSalesPack();
    expect(pack.packId).toBe(PACK_ID);
    expect(pack.packVersion).toBe(PACK_VERSION);
    const stableIds = pack.skills.map((skill) => skill.name).sort();
    expect(stableIds).toEqual(EXPECTED_STABLE_IDS);
    expect(new Set(stableIds).size).toBe(EXPECTED_STABLE_IDS.length);
  });

  it("每个文件的 digest 都是其字节内容的 sha256（每份构建产物独立核验，不信任脚本自称）", () => {
    const pack = buildWorkSalesPack();
    for (const skill of pack.skills) {
      for (const file of skill.files) {
        const bytes = Buffer.from(file.contentBase64, "base64");
        expect(file.digest).toBe(sha256(bytes));
      }
      // 每个 skill 恰好一个根 SKILL.md（starter-pack 契约的既有不变量，见 verifySkillStarterPack）。
      expect(fileCountOf(skill, "SKILL.md")).toBe(1);
    }

    function fileCountOf(skill: (typeof pack.skills)[number], path: string): number {
      return skill.files.filter((f) => f.path === path).length;
    }
  });

  it("同一份源两次构建，packDigest 与每个文件 digest 都不变（R10 可重复构建）", () => {
    const first = buildWorkSalesPack();
    const second = buildWorkSalesPack();
    expect(second.packDigest).toBe(first.packDigest);
    const digestsOf = (pack: typeof first) =>
      pack.skills
        .flatMap((skill) => skill.files.map((file) => `${skill.stableName}/${file.path}:${file.digest}`))
        .sort();
    expect(digestsOf(second)).toEqual(digestsOf(first));
  });

  it("篡改任一 SKILL.md（改坏 metadata.work.stableId 的格式）后，构建退出非 0 并指名该文件", () => {
    const tempRoot = copyRootToTemp();
    try {
      const target = resolve(tempRoot, "prospecting", "SKILL.md");
      const original = readFileSync(target, "utf8");
      const tampered = original.replace("stableId: S024", "stableId: NOT-A-VALID-ID");
      expect(tampered).not.toBe(original);
      writeFileSync(target, tampered);

      expect(() => buildWorkSalesPack(tempRoot)).toThrow(WorkContentPackBuildError);
      try {
        buildWorkSalesPack(tempRoot);
        expect.unreachable("tampered manifest must reject the build");
      } catch (error) {
        expect(error).toBeInstanceOf(WorkContentPackBuildError);
        const build = error as WorkContentPackBuildError;
        expect(build.issues.length).toBeGreaterThan(0);
        expect(build.issues.some((issue) => issue.file === "prospecting/SKILL.md")).toBe(true);
        expect(build.issues.some((issue) => issue.fieldPath.includes("stableId"))).toBe(true);
      }
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("篡改 metadata.work 使其完全无法解析（YAML 损坏）时同样拒绝整包，且不是把该 skill 悄悄跳过", () => {
    const tempRoot = copyRootToTemp();
    try {
      const target = resolve(tempRoot, "opportunity-update", "SKILL.md");
      const original = readFileSync(target, "utf8");
      // 破坏 frontmatter 的 YAML 结构（未闭合的方括号），parseWorkSkillManifest 必须报 invalid 而非 absent。
      const tampered = original.replace("required:", "required: [broken");
      expect(tampered).not.toBe(original);
      writeFileSync(target, tampered);

      let caught: unknown;
      try {
        buildWorkSalesPack(tempRoot);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(WorkContentPackBuildError);
      const build = caught as WorkContentPackBuildError;
      expect(build.issues.some((issue) => issue.file === "opportunity-update/SKILL.md")).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("删掉一个 Skill 的 metadata.work（普通化）后拒绝整包并指名该文件——18 个缺一不可（E1 语义）", () => {
    const tempRoot = copyRootToTemp();
    try {
      const target = resolve(tempRoot, "customer-health", "SKILL.md");
      const original = readFileSync(target, "utf8");
      // frontmatter 的 `metadata:` 块从该行起一直到闭合的 `---`；整块删掉即得到一个
      // 没有 metadata.work 的「普通」SKILL.md（其余顶层字段 name/version/capability_id 保留）。
      const metadataStart = original.indexOf("\nmetadata:\n");
      const fenceEnd = original.indexOf("\n---\n");
      expect(metadataStart).toBeGreaterThan(-1);
      expect(fenceEnd).toBeGreaterThan(metadataStart);
      const tampered = original.slice(0, metadataStart) + original.slice(fenceEnd);
      expect(tampered).not.toContain("metadata:");
      writeFileSync(target, tampered);

      let caught: unknown;
      try {
        buildWorkSalesPack(tempRoot);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(WorkContentPackBuildError);
      const build = caught as WorkContentPackBuildError;
      expect(build.issues.some((issue) => issue.file === "customer-health/SKILL.md")).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("篡改依赖字段（required/optional 同时含相同能力分类）后拒绝整包（manifest 自身不变量）", () => {
    const tempRoot = copyRootToTemp();
    try {
      const target = resolve(tempRoot, "renewal-radar", "SKILL.md");
      const original = readFileSync(target, "utf8");
      expect(original).toContain('required:\n        - "crm.read"');
      const tampered = original.replace(
        'optional:\n        - "mail.search"',
        'optional:\n        - "crm.read"\n        - "mail.search"',
      );
      expect(tampered).not.toBe(original);
      writeFileSync(target, tampered);

      let caught: unknown;
      try {
        buildWorkSalesPack(tempRoot);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(WorkContentPackBuildError);
      const build = caught as WorkContentPackBuildError;
      expect(build.issues.some((issue) => issue.file === "renewal-radar/SKILL.md")).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("引用格式合法但非第一阶段 PASS 的实体（S011，第二阶段）⇒ 构建失败并指名文件（E1 / I-C2）", () => {
    const tempRoot = copyRootToTemp();
    try {
      const target = resolve(tempRoot, "prospecting", "SKILL.md");
      const original = readFileSync(target, "utf8");
      const tampered = original.replace("stableId: S024", "stableId: S011");
      expect(tampered).not.toBe(original);
      writeFileSync(target, tampered);
      let caught: unknown;
      try {
        buildWorkSalesPack(tempRoot);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(WorkContentPackBuildError);
      const issue = (caught as WorkContentPackBuildError).issues.find((i) => i.file === "prospecting/SKILL.md");
      expect(issue?.message).toContain("S011");
      expect(issue?.message).toContain("PASS");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("缺少覆盖集合中的一个实体（删掉 close-plan 目录）⇒ 构建失败并指名缺失 ID", () => {
    const tempRoot = copyRootToTemp();
    try {
      const target = resolve(tempRoot, "close-plan", "SKILL.md");
      const missingId = /stableId: (S\d{3})/.exec(readFileSync(target, "utf8"))![1]!;
      rmSync(resolve(tempRoot, "close-plan"), { recursive: true, force: true });
      let caught: unknown;
      try {
        buildWorkSalesPack(tempRoot);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(WorkContentPackBuildError);
      expect((caught as WorkContentPackBuildError).issues.some((i) => i.fieldPath === "coverage" && i.message.includes(missingId))).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("已提交的 starter-pack JSON 与源重建字节一致；源被改而 JSON 未重建 ⇒ digest 不符", () => {
    expect(checkCommittedPack(specFor())).toEqual([]);

    const tempRoot = copyRootToTemp();
    const committed = join(mkdtempSync(join(tmpdir(), "work-sales-committed-")), "1.0.0.json");
    try {
      writeFileSync(committed, serializePack(buildWorkSalesPack(tempRoot)));
      expect(checkCommittedPack(specFor(tempRoot), committed)).toEqual([]);
      const target = resolve(tempRoot, "outreach", "SKILL.md");
      writeFileSync(target, `${readFileSync(target, "utf8")}\n<!-- drift -->\n`);
      const issues = checkCommittedPack(specFor(tempRoot), committed);
      expect(issues).toHaveLength(1);
      expect(issues[0]!.fieldPath).toBe("packDigest");
      expect(issues[0]!.message).toContain("digest 不符");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
      rmSync(resolve(committed, ".."), { recursive: true, force: true });
    }
  });

  it("S010 与 CT01 研究线共享同一 stableName@version，两份内容必须逐字节相同（ADR-118 版本钉住）", () => {
    const sales = buildWorkSalesPack().skills.find((s) => s.name === "S010")!;
    const research = buildWorkResearchPack().skills.find((s) => s.name === "S010")!;
    expect(research).toBeDefined();
    expect(sales.stableName).toBe(research.stableName);
    expect(sales.semanticVersion).toBe(research.semanticVersion);
    expect(sales.files).toEqual(research.files);
    expect(sales.manifest).toEqual(research.manifest);
  });

  it("跨内容线共享的每个 stableName（如 S009 与产品线、S010 与研究线）在各 pack 里逐字节相同——否则一个组织装不齐三条线", () => {
    const root = resolve(DEFAULT_ROOT, "..", "starter-packs");
    const latest = (packId: string) => {
      const v = readdirSync(resolve(root, packId)).filter((f) => f.endsWith(".json")).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop()!;
      return JSON.parse(readFileSync(resolve(root, packId, v), "utf8")) as { skills: { stableName: string; semanticVersion: string; files: unknown; manifest: unknown }[] };
    };
    const seen = new Map<string, { pack: string; skill: unknown }>();
    const diverged: string[] = [];
    for (const packId of ["work-product", "work-research", "work-sales"]) {
      for (const skill of latest(packId).skills) {
        const prior = seen.get(skill.stableName);
        if (!prior) seen.set(skill.stableName, { pack: packId, skill });
        else if (JSON.stringify(prior.skill) !== JSON.stringify(skill)) diverged.push(`${skill.stableName}: ${prior.pack} ≠ ${packId}`);
      }
    }
    expect(diverged).toEqual([]);
  });
});
