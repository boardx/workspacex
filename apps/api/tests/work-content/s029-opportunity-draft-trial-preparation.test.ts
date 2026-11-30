import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS029OpportunityDraftSource } from "../../src/application/work-content/prepare-s029-opportunity-draft-source";
import { isS029TrialDraft, prepareBoundS029Trial, prepareS029OpportunityDraftTrial } from "../../src/application/skill/prepare-s029-opportunity-draft-trial";

vi.mock("../../src/application/work-content/prepare-s029-opportunity-draft-source", () => ({ prepareS029OpportunityDraftSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-opportunity-draft/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "opportunity-update", name: "S029", content: "candidate",
  package: { skillId: "skill-s029", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
const input = {
  syntheticOnly: true as const, opportunityRef: "opportunity-fixture", baselineSource: "caller-supplied" as const,
  baseline: { closeDate: "2026-12-01", nextStep: null },
  proposals: [{ proposalId: "proposal-1", field: "closeDate" as const, to: "2026-12-15",
    proposedFrom: "2026-12-01", source: { origin: "call-summary" as const, evidenceRefId: "call:segment-3" } }],
};
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS029OpportunityDraftSource);
const origin = { ...reference, projectId: "project", baselineAuthority: "caller-supplied-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS029OpportunityDraftTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "opportunity-change-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.draft(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS029OpportunityDraftTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/draft.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS029OpportunityDraftTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS029OpportunityDraftTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS029Trial(undefined, sources, actor, skill, JSON.stringify(reference))).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS029Trial({ resolveProject }, sources, actor, skill, JSON.stringify(reference));
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS029Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits exactly one draft artifact without writable CRM effects", () => {
  const payload = { mode: "offline-draft", opportunityRef: input.opportunityRef, baselineSource: "caller-supplied",
    fields: [{ field: "closeDate", before: input.baseline.closeDate, proposals: input.proposals, status: "field-not-writable",
      approval: { requires: "per-field", unattendedAllowed: false } }],
    writableCount: 0, effectState: "proposed-not-applied" };
  const file = { name: "opportunity-change-draft.json", contentBase64: Buffer.from(JSON.stringify(payload)).toString("base64") };
  expect(isS029TrialDraft([file])).toBe(true);
  expect(isS029TrialDraft([file, file])).toBe(false);
  expect(isS029TrialDraft([{ ...file, name: "different.json" }])).toBe(false);
  expect(isS029TrialDraft([{ ...file, contentBase64: Buffer.from(JSON.stringify({
    ...payload, writableCount: 1,
  })).toString("base64") }])).toBe(false);
});
