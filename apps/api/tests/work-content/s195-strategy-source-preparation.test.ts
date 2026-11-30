import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { StrategyReviewCandidateOutput } from "@repo/contracts/strategy-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactStrategyReviewCandidate, prepareStrategyReviewTrial } from "../../src/application/skill/prepare-strategy-review-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s195-testing"), userId: "member" };
const projectId = "synthetic-strategy";
const strategy = {
  compatibility: "S195-synthetic-strategy-v1", horizon: { start: "2027-01-01", end: "2027-12-31" },
  kernel: { diagnosis: "section:diagnosis", guidingPolicy: "section:policy", coherentActions: null, explicitTradeoffs: [] },
  priorities: [{ priorityId: "declared", anchor: "section:priority-a", minimumShareBps: 4000 }],
  bets: [{ betId: "retention", leadingIndicator: "section:indicator", killCriterion: null, reviewDate: null, owner: "section:owner" }],
};
const budget = {
  compatibility: "S195-synthetic-budget-v1", currency: "USD",
  rows: [{ priorityId: "declared", quantity: 30 }, { priorityId: "undeclared", quantity: 70 }],
};
const headcount = {
  compatibility: "S195-synthetic-headcount-v1", unit: "fte-hundredths",
  rows: [{ priorityId: "declared", quantity: 20 }, { priorityId: "undeclared", quantity: 80 }],
};

function upload(artifactId: string, data: unknown) {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const contentHash = versionContentHash([computeContentHash(bytes)]);
  return { bytes, metadata: { artifactId, versionId, contentHash, sizeBytes: bytes.length } };
}

function fixture(inaccessible: readonly string[] = []) {
  const rows = [upload("strategy", strategy), upload("budget", budget), upload("headcount", headcount)];
  const locate = (row: typeof rows[number]) => ({ versionId: row.metadata.versionId, sha256: row.metadata.contentHash });
  const request = { compatibility: "S195-project-strategy-review-v1", strategy: locate(rows[0]!),
    budget: locate(rows[1]!), headcount: locate(rows[2]!) };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (orgId, userId, project, locator) => {
    expect({ orgId, userId, project }).toEqual({ ...actor, project: projectId });
    const hit = rows.find(row => row.metadata.versionId === locator.versionId &&
      row.metadata.contentHash === locator.expectedSha256);
    if (!hit || inaccessible.includes(hit.metadata.artifactId)) throw new Error("not visible");
    return hit;
  });
  const prepare = (input: unknown = request) => prepareStrategyReviewTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { request, rows, resolveProject, readCurrentBytes, prepare };
}

it("runs source-bound S195 using only visible dimensions with no recommendation", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-strategy-review/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-strategy-review", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S195 candidate package");
  const pinned = {
    versionId: "s195-new", stableName: skill.stableName, name: skill.name, content: "",
    package: { versionId: "s195-new", skillId: "s195", files: [...skill.files] },
  };
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(isExactStrategyReviewCandidate(pinned)).toBe(true);
  expect(isExactStrategyReviewCandidate({ ...pinned, versionId: "different" })).toBe(false);

  const cases = [
    { id: "two-visible-dimensions", missing: [] as string[], gap: "under-resourced", budgetShare: 0.3, headcountShare: 0.2 },
    { id: "headcount-not-visible", missing: ["headcount"], gap: "cannot-assess", budgetShare: 0.3, headcountShare: "not-visible" },
    { id: "no-allocation-visible", missing: ["budget", "headcount"], gap: "cannot-assess", budgetShare: "not-visible", headcountShare: "not-visible" },
  ];
  const records = [];
  for (const item of cases) {
    const project = fixture(item.missing);
    const prepared = await project.prepare();
    if (!prepared) throw new Error("authorized strategy preparation refused");
    expect(project.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
      versionId: project.request.strategy.versionId, expectedSha256: project.request.strategy.sha256,
    });
    const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(review(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "result.json");
    if (!raw) throw new Error("missing strategy draft");
    const output = StrategyReviewCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    expect(output).toMatchObject({
      ok: true, status: "draft", sensitivity: "exec-confidential", source: prepared.source,
      kernel: { guidingPolicy: { state: "weak", explicitTradeoffs: [] }, coherentActions: { state: "missing", anchor: null } },
      statedVsRevealed: [{ priorityId: "declared", gap: item.gap, budgetShare: item.budgetShare, headcountShare: item.headcountShare }],
      betHygiene: [{ betId: "retention", missing: ["killCriterion", "reviewDate"] }],
    });
    expect(output).not.toHaveProperty("recommendation");
    if (!output.ok) throw new Error(output.error);
    if (item.id === "two-visible-dimensions") {
      expect(output.undeclaredAllocation).toEqual([{ priorityId: "undeclared", budgetShare: 0.7, headcountShare: 0.8 }]);
      expect(output.allocations).toEqual({ budget: prepared.budget?.source, headcount: prepared.headcount?.source });
    }
    if (item.missing.includes("headcount")) expect(output.allocations).not.toHaveProperty("headcount");
    records.push({ id: item.id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S195_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S195_DEV_EVIDENCE, JSON.stringify({
      stableId: "S195", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "exact synthetic structured source and local package only",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("rejects missing trusted scope, caller facts and stale or altered primary material", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, projectId: "other", strategyBody: strategy })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();
  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  const row = scoped.rows[0]!;
  scoped.readCurrentBytes.mockResolvedValueOnce({ ...row, bytes: Buffer.alloc(row.bytes.byteLength, 0x41) });
  expect(await scoped.prepare()).toBeNull();
});
