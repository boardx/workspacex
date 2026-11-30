import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS030PipelineStageSource } from "../../src/application/work-content/prepare-s030-pipeline-stage-source";
import { prepareS030PipelineStageTrial } from "../../src/application/skill/prepare-s030-pipeline-stage-trial";

vi.mock("../../src/application/work-content/prepare-s030-pipeline-stage-source", () => ({ prepareS030PipelineStageSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-pipeline-stage-review/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "pipeline-review", name: "S030", content: "candidate",
  package: { skillId: "skill-s030", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
const input = {
  syntheticOnly: true as const, asOf: "2026-11-30", evidenceFreshDays: 10,
  stages: [{ id: "qualify", exitCriteria: ["need"] }, { id: "proposal", exitCriteria: ["proposal-view"] }],
  opportunities: [{ id: "synth-deal", startStage: "qualify", currentStage: "proposal",
    observations: [{ criterionId: "need", valuePresent: true,
      evidence: { ref: "fixture:line-12", date: "2026-11-20" } }] }],
};
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS030PipelineStageSource);
const origin = { ...reference, projectId: "project", evidenceAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS030PipelineStageTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "pipeline-stage-evidence-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.review(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS030PipelineStageTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/review.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS030PipelineStageTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS030PipelineStageTrial(deps, context, skill, reference)).toBeNull();
});
