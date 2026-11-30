import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS073LaunchTierSource } from "../../src/application/work-content/prepare-s073-launch-tier-source";
import { isS073TrialDraft, prepareBoundS073Trial, prepareS073LaunchTierTrial } from "../../src/application/skill/prepare-s073-launch-tier-trial";

vi.mock("../../src/application/work-content/prepare-s073-launch-tier-source", () => ({ prepareS073LaunchTierSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-launch-tier/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "product-launch", name: "S073", content: "candidate",
  package: { skillId: "skill-s073", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
import type { z } from "zod";
import type { LaunchTierCandidateInput } from "@repo/contracts/launch-tier-candidate";

const input: z.infer<typeof LaunchTierCandidateInput> = {
  syntheticOnly: true, launchLabel: "Offline classification",
  changes: [{ changeId: "visible", refId: "prd-6", userFacing: true }, { changeId: "internal", refId: "issue-2", userFacing: false }],
  dimensions: { reach: 3, monetization: 2, migration: 2, regulatory: 2,
    reasons: { reach: "Synthetic segment", monetization: "Synthetic pricing", migration: "Synthetic import", regulatory: "Synthetic data" } },
};
const sample = JSON.stringify({ compatibility: "S073-project-launch-tier-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS073LaunchTierSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS073LaunchTierTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "launch-tier-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.classify(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS073LaunchTierTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/tier.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS073LaunchTierTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS073LaunchTierTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS073Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS073Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS073Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS073Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits only one exact classification draft with all high-tier blockers and no readiness decision", () => {
  const { classify } = createRequire(import.meta.url)("../../../../skills/work-launch-tier-candidate/product-launch/scripts/tier.cjs");
  const draft = classify(input);
  const makeFile = (value: unknown) => ({ name: "launch-tier-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS073TrialDraft([file], input)).toBe(true);
  expect(isS073TrialDraft([file, file], input)).toBe(false);
  expect(isS073TrialDraft([makeFile({ ...draft, tier: 2 })], input)).toBe(false);
  expect(isS073TrialDraft([makeFile({ ...draft, tierChangeIds: ["internal"] })], input)).toBe(false);
  expect(isS073TrialDraft([makeFile({ ...draft, unresolvedHighTierGates: [] })], input)).toBe(false);
  expect(isS073TrialDraft([makeFile({ ...draft, readiness: "go" })], input)).toBe(false);
});
