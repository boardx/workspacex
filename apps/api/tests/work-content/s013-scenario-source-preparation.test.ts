import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { ScenarioAnalysisCandidateOutput } from "@repo/contracts/scenario-analysis-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactScenarioAnalysisCandidate, prepareScenarioAnalysisTrial } from "../../src/application/skill/prepare-scenario-analysis-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s013-testing"), userId: "member" };
const projectId = "synthetic-forecast-plan";
const scenarioFixture = {
  compatibility: "S013-synthetic-two-axis-v1",
  focalQuestion: "How would volume and service capacity affect a synthetic program?",
  decisionObject: "Synthetic program sizing", horizonUntil: "2027-06-30",
  baseline: { metricId: "served", value: 100, asOf: "2026-09-01", unit: "orders", direction: "higher-better" },
  independentAxes: true,
  axes: [
    { driverId: "demand", impact: 4, uncertainty: 4, values: [
      { valueId: "low", delta: -20, signpost: { signal: "Weekly arrivals", threshold: "<90", observeVia: "Synthetic order log" } },
      { valueId: "high", delta: 20, signpost: { signal: "Weekly arrivals", threshold: ">110", observeVia: "Synthetic order log" } },
    ] },
    { driverId: "capacity", impact: 5, uncertainty: 4, values: [
      { valueId: "limited", delta: -10, signpost: { signal: "Available machine hours", threshold: "<12", observeVia: "Synthetic shift log" } },
      { valueId: "extended", delta: 10, signpost: { signal: "Available machine hours", threshold: ">16", observeVia: "Synthetic shift log" } },
    ] },
  ],
};

function projectFixture(body: unknown = scenarioFixture) {
  const bytes = Buffer.from(JSON.stringify(body));
  const metadata = {
    artifactId: "scenario-worksheet", versionId: "worksheet-v1", sizeBytes: bytes.byteLength,
    contentHash: versionContentHash([computeContentHash(bytes)]),
  };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const request = { compatibility: "S013-project-scenario-v1", source: { versionId: metadata.versionId, sha256: metadata.contentHash } };
  const prepare = (input: unknown = request) => prepareScenarioAnalysisTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { request, bytes, metadata, resolveProject, readCurrentBytes, prepare };
}

it("executes exact source-bound S013 1.0.1, with four distinct scenarios and no probabilities or choice", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-scenario-analysis/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-scenario-analysis", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S013 candidate package");
  const pinned = {
    versionId: "s013-v1", stableName: skill.stableName, name: skill.name, content: "",
    package: { versionId: "s013-v1", skillId: "s013", files: [...skill.files] },
  };
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(isExactScenarioAnalysisCandidate(pinned)).toBe(true);
  expect(isExactScenarioAnalysisCandidate({ ...pinned, versionId: "another" })).toBe(false);

  const cases = [
    { id: "four-distinct-corners", fixture: scenarioFixture },
    { id: "dependent-axes", fixture: { ...scenarioFixture, independentAxes: false }, code: "E_AXES_NOT_INDEPENDENT" },
    { id: "weak-uncertainty", fixture: { ...scenarioFixture, axes: [{ ...scenarioFixture.axes[0], uncertainty: 2 }, scenarioFixture.axes[1]] },
      code: "E_INSUFFICIENT_UNCERTAINTY" },
    { id: "backwards-horizon", fixture: { ...scenarioFixture, horizonUntil: "2026-08-31" }, code: "E_INVALID_INPUT" },
  ];
  const records = [];
  for (const item of cases) {
    const project = projectFixture(item.fixture);
    const prepared = await project.prepare();
    if (!prepared) throw new Error("expected authorized candidate input");
    expect(project.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
      versionId: project.metadata.versionId, expectedSha256: project.metadata.contentHash,
    });
    const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { scenarios } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/scenarios.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(scenarios(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    expect(execution.files.map(file => file.name)).toEqual(["result.json"]);
    const output = ScenarioAnalysisCandidateOutput.parse(JSON.parse(Buffer.from(execution.files[0]!.contentBase64, "base64").toString("utf8")));
    if (item.code) {
      expect(output).toEqual({ ok: false, error: { code: item.code } });
    } else {
      if (!output.ok) throw new Error(output.error.code);
      expect(output.source).toEqual(prepared.source);
      expect(output.scenarios.map(scenario => scenario.metric.result)).toEqual([70, 90, 110, 130]);
      expect(output.scenarios.map(scenario => scenario.isDownside)).toEqual([true, true, false, false]);
      expect(new Set(output.scenarios.map(scenario => JSON.stringify(scenario.assignment))).size).toBe(4);
      expect(output.scenarios.every(scenario => scenario.probability === null && scenario.signposts.length === 2)).toBe(true);
      expect(output.warnings).toEqual(["W_PROBABILITY_OMITTED"]);
      expect(output).not.toHaveProperty("recommendation");
    }
    records.push({ id: item.id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S013_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S013_DEV_EVIDENCE, JSON.stringify({
      stableId: "S013", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-only exact source adapter and local package; no product runtime, forecast or formal gate",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("rejects supplied facts, missing trusted scope and unavailable or altered source bytes", async () => {
  const fixture = projectFixture();
  expect(await fixture.prepare({ ...fixture.request, projectId: "other", axes: scenarioFixture.axes })).toBeNull();
  fixture.resolveProject.mockResolvedValueOnce(null);
  expect(await fixture.prepare()).toBeNull();
  expect(fixture.readCurrentBytes).not.toHaveBeenCalled();
  fixture.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await fixture.prepare()).toBeNull();
  fixture.readCurrentBytes.mockResolvedValueOnce({ bytes: Buffer.alloc(fixture.bytes.byteLength, 0x41), metadata: fixture.metadata });
  expect(await fixture.prepare()).toBeNull();
});
