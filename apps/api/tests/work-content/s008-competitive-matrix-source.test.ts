import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { CompetitiveAnalysisCandidateOutput } from "@repo/contracts/competitive-analysis-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactCompetitiveAnalysisCandidate, prepareCompetitiveAnalysisTrial } from "../../src/application/skill/prepare-competitive-analysis-trial";
import { verifyCompetitiveAnalysisTrial } from "../../src/application/skill/verify-competitive-analysis-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s008-testing"), userId: "member" };
const projectId = "synthetic-market";
const basis = { geography: "US", edition: "Core", segment: "Sample teams" };
const observation = { competitorId: "competitor", basis, observedAt: "2026-06-01", anchor: "section:fixture-evidence" };
const body = {
  compatibility: "S008-synthetic-evidence-matrix-v1",
  comparisonBasis: { ...basis, asOf: "2026-09-01" },
  competitors: [{ competitorId: "our", tier: "self" }, { competitorId: "competitor", tier: "direct" }],
  capabilities: [{ featureId: "sso", attributeClass: "feature" }, { featureId: "price", attributeClass: "pricing" },
    { featureId: "integration", attributeClass: "integration" }, { featureId: "offline", attributeClass: "feature" }],
  observations: [
    { ...observation, evidenceId: "silent", featureId: "sso", sourceClass: "vendor-claim", position: "silent" },
    { ...observation, evidenceId: "unsupported-inferred", featureId: "sso", sourceClass: "vendor-claim", position: "no" },
    { ...observation, evidenceId: "other-edition", featureId: "sso", sourceClass: "third-party-review", position: "yes",
      basis: { ...basis, edition: "Enterprise" } },
    { ...observation, evidenceId: "old-price", featureId: "price", observedAt: "2026-02-10", sourceClass: "vendor-claim", position: "yes" },
    { ...observation, evidenceId: "fresh-integration", featureId: "integration", sourceClass: "third-party-review", position: "yes" },
    { ...observation, evidenceId: "vendor-explicit-no", featureId: "offline", sourceClass: "vendor-claim", position: "no", explicitUnsupported: true },
  ],
};
function fixture(data: unknown = body) {
  const bytes = Buffer.from(JSON.stringify(data));
  const metadata = { artifactId: "matrix", versionId: "matrix-v1", sizeBytes: bytes.byteLength,
    contentHash: versionContentHash([computeContentHash(bytes)]) };
  const request = { compatibility: "S008-project-competitive-matrix-v1",
    source: { versionId: metadata.versionId, sha256: metadata.contentHash } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const prepare = (input: unknown = request) => prepareCompetitiveAnalysisTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { request, metadata, bytes, resolveProject, readCurrentBytes, prepare };
}

it("uses scoped and dated S008 observations, never treating silence as a negative rating", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-competitive-analysis/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-competitive-analysis", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S008 package");
  expect(skill.semanticVersion).toBe("1.0.1");
  const pinned = {
    stableName: skill.stableName, name: skill.name, content: "", versionId: "s008-new",
    package: { skillId: "s008", versionId: "s008-new", files: [...skill.files] },
  };
  expect(isExactCompetitiveAnalysisCandidate(pinned)).toBe(true);
  expect(isExactCompetitiveAnalysisCandidate({ ...pinned, versionId: "other" })).toBe(false);

  const cases = [
    { id: "basis-and-freshness", data: body },
    { id: "conflicting-fresh-evidence", data: { ...body, observations: [...body.observations,
      { ...observation, evidenceId: "negative-integration", featureId: "integration", sourceClass: "hands-on-test", position: "no" }] } },
    { id: "future-source", data: { ...body, observations: [{ ...body.observations[0], observedAt: "2026-09-02" }] } },
  ];
  const records = [];
  for (const item of cases) {
    const selected = fixture(item.data);
    const input = await selected.prepare();
    if (!input) throw new Error("authorized worksheet did not prepare");
    expect(selected.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
      versionId: selected.metadata.versionId, expectedSha256: selected.metadata.contentHash,
    });
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { matrix } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/matrix.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'matrix.json'), JSON.stringify(matrix(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(item => item.name === "matrix.json");
    if (!raw) throw new Error("missing matrix");
    const output = CompetitiveAnalysisCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    const outputVerified = verifyCompetitiveAnalysisTrial(input, output);
    const corruptions: { case: string; accepted: boolean }[] = [];
    if (item.id === "future-source") {
      expect(outputVerified).toBe(false);
      expect(output).toEqual({ ok: false, error: "SCHEMA_INVARIANT_VIOLATED" });
    } else {
      if (!output.ok) throw new Error(output.error);
      expect(outputVerified).toBe(true);
      const corrupt = (name: string, modify: (result: Extract<typeof output, { ok: true }>) => void) => {
        const updated = structuredClone(output);
        modify(updated);
        const accepted = verifyCompetitiveAnalysisTrial(input, updated);
        expect(accepted, name).toBe(false);
        corruptions.push({ case: name, accepted });
      };
      corrupt("wrong-source", result => { result.source.versionId = "other"; });
      corrupt("wrong-scope", result => { result.comparisonBasis.edition = "Other"; });
      corrupt("silence-as-negative", result => { result.matrix[4]!.status = "no"; });
      corrupt("false-freshness", result => { result.matrix[5]!.stale = false; });
      corrupt("substituted-evidence", result => { result.matrix[6]!.evidenceIds = ["other-edition"]; });
      corrupt("missing-row", result => { result.matrix.pop(); });
      corrupt("dropped-unknown", result => { result.unknowns.pop(); });
      corrupt("invented-off-scope", result => { result.offScopeEvidenceIds.push("invented"); });
      expect(output.status).toBe("provisional");
      expect(output.source).toEqual(input.source);
      expect(output.offScopeEvidenceIds).toEqual(["other-edition"]);
      expect(output.matrix).toHaveLength(8);
      const cell = (featureId: string) => output.matrix.find(row => row.competitorId === "competitor" && row.featureId === featureId);
      expect(cell("sso")).toMatchObject({ status: "unknown", evidenceIds: [], strongestSourceClass: null });
      expect(cell("price")).toMatchObject({ status: "yes", stale: true, evidenceIds: ["old-price"] });
      expect(cell("offline")).toMatchObject({ status: "no", stale: false, evidenceIds: ["vendor-explicit-no"] });
      if (item.id === "conflicting-fresh-evidence") {
        expect(cell("integration")).toMatchObject({ status: "unknown", evidenceIds: ["fresh-integration", "negative-integration"] });
        expect(output.unknowns).toContainEqual({
          competitorId: "competitor", featureId: "integration", evidenceNeeded: "resolve-conflicting-observations",
        });
      } else {
        expect(cell("integration")).toMatchObject({ status: "yes", stale: false, strongestSourceClass: "third-party-review" });
      }
      expect(output).not.toHaveProperty("recommendation");
    }
    records.push({ id: item.id, exitCode: execution.exitCode, outputVerified, corruptions, output });
  }
  if (process.env.WORK_STACK_S008_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S008_DEV_EVIDENCE, JSON.stringify({
      stableId: "S008", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-only structured exact synthetic source and local process; no external collection or formal evaluation",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("refuses caller basis, absent exact worksheet basis, stale bytes and untrusted scope", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, projectId: "other", comparisonBasis: body.comparisonBasis })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();
  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  scoped.readCurrentBytes.mockResolvedValueOnce({ ...scoped, bytes: Buffer.alloc(scoped.bytes.byteLength, 0x41) });
  expect(await scoped.prepare()).toBeNull();
  expect(await fixture({ ...body, comparisonBasis: undefined }).prepare()).toBeNull();
});
