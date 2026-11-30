import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS071ExperimentSizeSource } from "../../src/application/work-content/prepare-s071-experiment-size-source";
import { isS071TrialDraft, prepareBoundS071Trial, prepareS071ExperimentSizeTrial } from "../../src/application/skill/prepare-s071-experiment-size-trial";

vi.mock("../../src/application/work-content/prepare-s071-experiment-size-source", () => ({ prepareS071ExperimentSizeSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-experiment-size/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "experiment-design", name: "S071", content: "candidate",
  package: { skillId: "skill-s071", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
import type { z } from "zod";
import type { ExperimentSizeCandidateInput } from "@repo/contracts/experiment-size-candidate";

const input: z.infer<typeof ExperimentSizeCandidateInput> = {
  syntheticOnly: true, baseline: 0.1, practicalMde: 0.005, direction: "increase",
  alpha: 0.05, power: 0.8, analysisPopulation: "triggered", triggerRate: 0.2,
  eligibleUnitsPerDay: 10_000, trafficFraction: 1, minDurationDays: 14, maxDurationDays: 28,
};
const sample = JSON.stringify({ compatibility: "S071-project-experiment-size-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS071ExperimentSizeSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS071ExperimentSizeTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "experiment-size-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.size(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS071ExperimentSizeTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/size.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS071ExperimentSizeTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS071ExperimentSizeTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS071Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS071Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS071Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS071Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("independently checks sample, duration and dilution, and refuses any experiment-start claim", () => {
  const { size } = createRequire(import.meta.url)("../../../../skills/work-experiment-size-candidate/experiment-design/scripts/size.cjs");
  const draft = size(input);
  const makeFile = (value: unknown) => ({ name: "experiment-size-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS071TrialDraft([file], input)).toBe(true);
  expect(isS071TrialDraft([file, file], input)).toBe(false);
  expect(isS071TrialDraft([makeFile({ ...draft, samplePerArm: draft.samplePerArm + 1 })], input)).toBe(false);
  expect(isS071TrialDraft([makeFile({ ...draft, requiredDurationDays: 7 })], input)).toBe(false);
  expect(isS071TrialDraft([makeFile({ ...draft, dilutionFactor: 0.2 })], input)).toBe(false);
  expect(isS071TrialDraft([makeFile({ ...draft, experimentStarted: true })], input)).toBe(false);
  const insufficient = { ...input, eligibleUnitsPerDay: 500 };
  expect(isS071TrialDraft([makeFile(size(insufficient))], insufficient)).toBe(true);
  expect(isS071TrialDraft([makeFile({ ...size(insufficient), status: "sizing-preview" })], insufficient)).toBe(false);
});
