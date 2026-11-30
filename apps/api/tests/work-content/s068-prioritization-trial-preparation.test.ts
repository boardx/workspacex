import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS068PrioritizationSource } from "../../src/application/work-content/prepare-s068-prioritization-source";
import { isS068TrialDraft, prepareBoundS068Trial, prepareS068PrioritizationTrial } from "../../src/application/skill/prepare-s068-prioritization-trial";

vi.mock("../../src/application/work-content/prepare-s068-prioritization-source", () => ({ prepareS068PrioritizationSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-prioritization/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "prioritization", name: "S068", content: "candidate",
  package: { skillId: "skill-s068", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
const input = {
  syntheticOnly: true as const, candidates: [
    { candidateId: "candidate-a", impact: { value: 7, source: "estimate" as const }, confidence: { value: 5, source: "assumed" as const } },
    { candidateId: "candidate-b", impact: { value: 4, source: "estimate" as const }, confidence: { value: 8, source: "estimate" as const },
      ease: { value: 7, source: "estimate" as const } },
  ],
};
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS068PrioritizationSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS068PrioritizationTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "prioritization-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.scoreIce(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS068PrioritizationTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/rank.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS068PrioritizationTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS068PrioritizationTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS068Trial(undefined, sources, actor, skill, JSON.stringify(reference))).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS068Trial({ resolveProject }, sources, actor, skill, JSON.stringify(reference));
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS068Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits exactly one draft artifact without human selection or downstream handoff", () => {
  const payload = {
    status: "proposed", scope: "ice-scoring-only",
    scores: [{ candidateId: "candidate-b", confidenceUsed: 8, score: { value: 224, display: "band-only" } }],
    unestimated: ["candidate-a"],
  };
  const file = { name: "prioritization-draft.json", contentBase64: Buffer.from(JSON.stringify(payload)).toString("base64") };
  expect(isS068TrialDraft([file])).toBe(true);
  expect(isS068TrialDraft([file, file])).toBe(false);
  expect(isS068TrialDraft([{ ...file, name: "different.json" }])).toBe(false);
  expect(isS068TrialDraft([{ ...file, contentBase64: Buffer.from(JSON.stringify({
    ...payload, status: "accepted", solutionSelected: "candidate-b",
  })).toString("base64") }])).toBe(false);
});
