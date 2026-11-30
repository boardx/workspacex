import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS074ActivationCohortSource } from "../../src/application/work-content/prepare-s074-activation-cohort-source";
import { isS074TrialDraft, prepareBoundS074Trial, prepareS074ActivationCohortTrial } from "../../src/application/skill/prepare-s074-activation-cohort-trial";

vi.mock("../../src/application/work-content/prepare-s074-activation-cohort-source", () => ({ prepareS074ActivationCohortSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-activation-cohort/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "user-activation", name: "S074", content: "candidate",
  package: { skillId: "skill-s074", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
import type { z } from "zod";
import type { ActivationCohortCandidateInput } from "@repo/contracts/activation-cohort-candidate";

const input: z.infer<typeof ActivationCohortCandidateInput> = {
  syntheticOnly: true, unit: "user", dataCutoff: "2026-11-11", eventTaxonomy: ["core-action", "retained"],
  consentCoverage: "unknown", retention: { event: "retained", horizonDays: 7, activeRule: "any" },
  candidate: { event: "core-action", threshold: 2, windowDays: 3 },
  subjects: [
    { subjectId: "A", unit: "user", signUpDate: "2026-11-01", events: [
      { eventId: "1", kind: "core-action", at: "2026-11-01" }, { eventId: "2", kind: "core-action", at: "2026-11-03" },
    ] },
    { subjectId: "B", unit: "user", signUpDate: "2026-11-07", events: [] },
  ],
};
const sample = JSON.stringify({ compatibility: "S074-project-activation-cohort-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS074ActivationCohortSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS074ActivationCohortTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "activation-cohort-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.coverage(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS074ActivationCohortTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/cohort.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS074ActivationCohortTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS074ActivationCohortTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS074Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS074Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS074Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS074Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits one exact activation aggregate and refuses subject data or an unsupported retention claim", () => {
  const { coverage } = createRequire(import.meta.url)("../../../../skills/work-activation-cohort-candidate/user-activation/scripts/cohort.cjs");
  const draft = coverage(input);
  const makeFile = (value: unknown) => ({ name: "activation-cohort-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS074TrialDraft([file], input)).toBe(true);
  expect(isS074TrialDraft([file, file], input)).toBe(false);
  expect(isS074TrialDraft([makeFile({ ...draft, population: { observed: 2, eligible: 2, censored: 0, activated: 2 } })], input)).toBe(false);
  expect(isS074TrialDraft([makeFile({ ...draft, activationCoverage: 0.5 })], input)).toBe(false);
  expect(isS074TrialDraft([makeFile({ ...draft, subjects: input.subjects })], input)).toBe(false);
  expect(isS074TrialDraft([makeFile({ ...draft, retentionEvaluated: true })], input)).toBe(false);
});
