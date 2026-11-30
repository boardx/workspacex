import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { dataProfileTrialScript, prepareDataProfileTrial, readDataProfileDraft } from "../../src/application/skill/prepare-data-profile-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("synthetic-s157"), userId: "member-a" };
const project = "fixture-project";
const baseline = {
  syntheticOnly: true, mode: "profile", basis: "full", rowCount: 10,
  grainKeys: Array.from({ length: 10 }, (_, i) => i),
  metrics: [{ name: "units", values: Array.from({ length: 10 }, (_, i) => i + 1) }],
};

function fixture(document: unknown = baseline) {
  const bytes = Buffer.from(JSON.stringify(document));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const metadata = { artifactId: "metric-fixture", versionId: "fixture-v1", contentHash: sha256, sizeBytes: bytes.byteLength };
  const request = { compatibility: "S157-project-profile-v1", versionId: metadata.versionId, sha256 };
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (orgId, userId, projectId, locator) => {
    expect([orgId, userId, projectId, locator]).toEqual([
      actor.orgId, actor.userId, project, { versionId: metadata.versionId, expectedSha256: sha256 },
    ]);
    return { metadata, bytes };
  });
  const policy = { resolveProject: vi.fn().mockResolvedValue(project) };
  return { request, metadata, readCurrentBytes, policy, prepare: (raw: unknown = request) =>
    prepareDataProfileTrial(policy, { readCurrentBytes }, actor, raw) };
}

function archivedSkill() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-data-profile/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-data-profile", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("Expected S157 archive");
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(skillContentDigest(skill)).toBe("15c53f49438b3eaa9ed4fe8f1ea42ca9bf931fa01657f0fba216450077668cc1");
  return skill;
}

it("executes the exact S157 worker on current synthetic data with traceable aggregate results", async () => {
  const archive = archivedSkill();
  const cases = [
    { fixture: baseline, grain: "verified", column: "profiled" },
    { fixture: { ...baseline, basis: "sample" }, grain: "unverified", column: "profiled" },
    { fixture: { ...baseline, grainKeys: [0, 0, ...baseline.grainKeys.slice(2)],
      metrics: [{ name: "units", values: [null, ...Array.from({ length: 9 }, () => 1)] }] },
      grain: "refuted", column: "suppressed-small-cell" },
  ];
  for (const scenario of cases) {
    const current = fixture(scenario.fixture);
    const input = await current.prepare();
    if (!input) throw new Error("Expected current fixture");
    const execution = await executeScript({
      script: dataProfileTrialScript(input), timeoutMs: 5000,
      inputFiles: archive.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const output = readDataProfileDraft(input, execution.files);
    expect(output).toMatchObject({
      source: { datasetId: current.metadata.artifactId, versionId: current.metadata.versionId, sha256: current.metadata.contentHash },
      grain: { status: scenario.grain }, columns: [{ status: scenario.column }], humanReviewRequired: true,
    });
    if (scenario.column === "profiled") expect(output?.columns[0]?.numeric).toMatchObject({ p50: 5, p99: 10 });
  }
});

it("refuses missing trusted scope, caller-defined source or bytes mismatching the artifact receipt", async () => {
  const current = fixture();
  expect(await current.prepare({ ...current.request, projectId: project })).toBeNull();
  current.policy.resolveProject.mockResolvedValueOnce(null);
  expect(await current.prepare()).toBeNull();
  expect(current.readCurrentBytes).not.toHaveBeenCalled();
  current.readCurrentBytes.mockResolvedValueOnce({
    metadata: current.metadata, bytes: Buffer.alloc(current.metadata.sizeBytes, 0x20),
  });
  expect(await current.prepare()).toBeNull();
  expect(await fixture({ ...baseline, source: { datasetId: "self-reported" } }).prepare()).toBeNull();
});
