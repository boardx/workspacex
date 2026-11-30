import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS070SprintCapacitySource } from "../../src/application/work-content/prepare-s070-sprint-capacity-source";
import { isS070TrialDraft, prepareBoundS070Trial, prepareS070SprintCapacityTrial } from "../../src/application/skill/prepare-s070-sprint-capacity-trial";

vi.mock("../../src/application/work-content/prepare-s070-sprint-capacity-source", () => ({ prepareS070SprintCapacitySource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-sprint-capacity/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "sprint-planning", name: "S070", content: "candidate",
  package: { skillId: "skill-s070", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
import type { z } from "zod";
import type { SprintCapacityCandidateInput } from "@repo/contracts/sprint-capacity-candidate";

const input: z.infer<typeof SprintCapacityCandidateInput> = {
  syntheticOnly: true, market: "US", startDate: "2026-11-30", endDate: "2026-12-04",
  ceremonyHours: 2, members: [{ principalId: "synthetic-member", allocation: 0.5, ptoDates: ["2026-12-01"],
    onCallDates: [], recurringMeetingHoursPerWeek: 4 }],
  mustItems: [{ candidateId: "unestimated", estimateSource: "missing" }],
};
const sample = JSON.stringify({ compatibility: "S070-project-sprint-capacity-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS070SprintCapacitySource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS070SprintCapacityTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "sprint-capacity-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.preflight(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS070SprintCapacityTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/capacity.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS070SprintCapacityTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS070SprintCapacityTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS070Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS070Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS070Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS070Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits one capacity draft matching exact roster, load limit, and missing estimates", () => {
  const { preflight } = createRequire(import.meta.url)("../../../../skills/work-sprint-capacity-candidate/sprint-planning/scripts/capacity.cjs");
  const draft = preflight(input);
  const makeFile = (value: unknown) => ({ name: "sprint-capacity-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS070TrialDraft([file], input)).toBe(true);
  expect(isS070TrialDraft([file, file], input)).toBe(false);
  expect(isS070TrialDraft([file], { ...input, market: "CN" })).toBe(false);
  expect(isS070TrialDraft([makeFile({ ...draft, needsEstimate: [] })], input)).toBe(false);
  expect(isS070TrialDraft([makeFile({ ...draft, capacity: { ...draft.capacity, committedLoadLimit: 99 } })], input)).toBe(false);
  expect(isS070TrialDraft([makeFile({ ...draft, approvedBy: "claimed-approver" })], input)).toBe(false);
});
