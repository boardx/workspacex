import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS061DiscoveryCriteriaSource } from "../../src/application/work-content/prepare-s061-discovery-criteria-source";
import { isS061TrialDraft, prepareBoundS061Trial, prepareS061DiscoveryCriteriaTrial } from "../../src/application/skill/prepare-s061-discovery-criteria-trial";

vi.mock("../../src/application/work-content/prepare-s061-discovery-criteria-source", () => ({ prepareS061DiscoveryCriteriaSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-discovery-criteria/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "product-discovery", name: "S061", content: "candidate",
  package: { skillId: "skill-s061", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
import type { z } from "zod";
import type { DiscoveryCriteriaCandidateInput } from "@repo/contracts/discovery-criteria-candidate";

const input: z.infer<typeof DiscoveryCriteriaCandidateInput> = {
  syntheticOnly: true, tests: [{
    assumptionId: "A1", category: "desirability-problem", method: "interview-past-behavior", targetRung: "did-past",
    pass: { metric: "experienceParticipants", op: ">=", numerator: 4, denominator: 8, label: "At least half" },
    fail: { metric: "experienceParticipants", op: "<=", numerator: 1, denominator: 8 },
    minSample: { unit: "participants", n: 5 },
  }],
};
const sample = JSON.stringify({ compatibility: "S061-project-discovery-criteria-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS061DiscoveryCriteriaSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS061DiscoveryCriteriaTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "discovery-criteria-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.freeze(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS061DiscoveryCriteriaTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/freeze.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS061DiscoveryCriteriaTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS061DiscoveryCriteriaTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS061Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS061Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS061Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS061Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits only a single draft of the exact machine criteria and correct digest", () => {
  const { freeze } = createRequire(import.meta.url)("../../../../skills/work-discovery-criteria-candidate/product-discovery/scripts/freeze.cjs");
  const draft = freeze(input);
  const makeFile = (value: unknown) => ({ name: "discovery-criteria-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS061TrialDraft([file], input)).toBe(true);
  expect(isS061TrialDraft([file, file], input)).toBe(false);
  expect(isS061TrialDraft([makeFile({ ...draft, criteriaDigest: "0".repeat(64) })], input)).toBe(false);
  expect(isS061TrialDraft([makeFile({ ...draft, tests: [{ ...draft.tests[0], targetRung: "did-now" }] })], input)).toBe(false);
  expect(isS061TrialDraft([makeFile({ ...draft, researchStarted: true })], input)).toBe(false);
});
