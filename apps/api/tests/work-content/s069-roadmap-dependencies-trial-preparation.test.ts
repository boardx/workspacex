import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS069RoadmapDependenciesSource } from "../../src/application/work-content/prepare-s069-roadmap-dependencies-source";
import { isS069TrialDraft, prepareBoundS069Trial, prepareS069RoadmapDependenciesTrial } from "../../src/application/skill/prepare-s069-roadmap-dependencies-trial";

vi.mock("../../src/application/work-content/prepare-s069-roadmap-dependencies-source", () => ({ prepareS069RoadmapDependenciesSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-roadmap-dependencies/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "roadmap-planning", name: "S069", content: "candidate",
  package: { skillId: "skill-s069", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
import type { z } from "zod";
import type { RoadmapDependenciesCandidateInput } from "@repo/contracts/roadmap-dependencies-candidate";

const input: z.infer<typeof RoadmapDependenciesCandidateInput> = {
  syntheticOnly: true, outcomeIds: ["reduces-rework"], items: [
    { itemId: "feature", requestedHorizon: "now", outcomeId: "reduces-rework",
      dependencies: [{ itemId: "data", type: "technical", acknowledged: false }] },
    { itemId: "data", requestedHorizon: "next", outcomeId: "reduces-rework", dependencies: [] },
  ],
};
const sample = JSON.stringify({ compatibility: "S069-project-roadmap-dependencies-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS069RoadmapDependenciesSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS069RoadmapDependenciesTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "roadmap-dependencies-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.preflight(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS069RoadmapDependenciesTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/preflight.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS069RoadmapDependenciesTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS069RoadmapDependenciesTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS069Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS069Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS069Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS069Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits only a draft with exact horizon adjustments and no commitment", () => {
  const { preflight } = createRequire(import.meta.url)("../../../../skills/work-roadmap-dependencies-candidate/roadmap-planning/scripts/preflight.cjs");
  const draft = preflight(input);
  const makeFile = (value: unknown) => ({ name: "roadmap-dependencies-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS069TrialDraft([file], input)).toBe(true);
  expect(isS069TrialDraft([file, file], input)).toBe(false);
  expect(isS069TrialDraft([makeFile({ ...draft, placements: [{ ...draft.placements[0], effectiveHorizon: "now" }, draft.placements[1]] })], input)).toBe(false);
  expect(isS069TrialDraft([makeFile({ ...draft, adjustments: [] })], input)).toBe(false);
  expect(isS069TrialDraft([makeFile({ ...draft, planStatus: "committed" })], input)).toBe(false);
});


it("will not validate a forged stable-looking draft of a cyclic dependency graph", () => {
  const cycle = {
    syntheticOnly: true as const, outcomeIds: ["outcome"], items: [
      { itemId: "A", requestedHorizon: "now" as const, outcomeId: "outcome", dependencies: [{ itemId: "B", type: "technical" as const, acknowledged: true }] },
      { itemId: "B", requestedHorizon: "now" as const, outcomeId: "outcome", dependencies: [{ itemId: "A", type: "technical" as const, acknowledged: true }] },
    ],
  };
  const output = {
    mode: "synthetic-roadmap-dependency-preflight", planStatus: "not-committed", adjustments: [],
    placements: cycle.items.map(({ itemId, outcomeId, requestedHorizon }) => ({
      itemId, outcomeId, requestedHorizon, effectiveHorizon: "now", waitingForAcknowledgement: [],
    })),
  };
  expect(isS069TrialDraft([{ name: "roadmap-dependencies-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(output)).toString("base64") }], cycle)).toBe(false);
});
