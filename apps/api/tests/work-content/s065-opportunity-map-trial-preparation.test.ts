import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS065OpportunityMapSource } from "../../src/application/work-content/prepare-s065-opportunity-map-source";
import { isS065TrialDraft, prepareBoundS065Trial, prepareS065OpportunityMapTrial } from "../../src/application/skill/prepare-s065-opportunity-map-trial";

vi.mock("../../src/application/work-content/prepare-s065-opportunity-map-source", () => ({ prepareS065OpportunityMapSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-opportunity-map/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "opportunity-mapping", name: "S065", content: "candidate",
  package: { skillId: "skill-s065", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
import type { z } from "zod";
import type { OpportunityMapCandidateInput } from "@repo/contracts/opportunity-map-candidate";

const input: z.infer<typeof OpportunityMapCandidateInput> = {
  syntheticOnly: true, outcome: { actor: "new team members", behavior: "find the approver", direction: "increase" },
  seeds: [
    { kind: "need", id: "handoff", text: "New employees do not know who can approve access" },
    { kind: "solution", id: "search-box", text: "Add organization search", addressesNeedId: "handoff" },
  ],
};
const sample = JSON.stringify({ compatibility: "S065-project-opportunity-map-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS065OpportunityMapSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS065OpportunityMapTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "opportunity-map-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.mapSeeds(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS065OpportunityMapTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/map.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS065OpportunityMapTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS065OpportunityMapTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS065Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS065Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS065Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS065Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits only one exact assumption-only preview with no decision or handoff", () => {
  const { mapSeeds } = createRequire(import.meta.url)("../../../../skills/work-opportunity-map-candidate/opportunity-mapping/scripts/map.cjs");
  const draft = mapSeeds(input);
  const makeFile = (value: unknown) => ({ name: "opportunity-map-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS065TrialDraft([file], input)).toBe(true);
  expect(isS065TrialDraft([file, file], input)).toBe(false);
  expect(isS065TrialDraft([file], { ...input, outcome: null })).toBe(false);
  expect(isS065TrialDraft([makeFile({ ...draft, opportunities: [] })], input)).toBe(false);
  expect(isS065TrialDraft([makeFile({ ...draft, solutions: [{ ...draft.solutions[0], addressesNeedId: "other" }] })], input)).toBe(false);
  expect(isS065TrialDraft([makeFile({ ...draft, handoff: { approved: "claimed-approver" } })], input)).toBe(false);
});
