import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS028TranscriptSource } from "../../src/application/work-content/prepare-s028-transcript-source";
import { isS028TrialDraft, prepareBoundS028Trial, prepareS028TranscriptTrial } from "../../src/application/skill/prepare-s028-transcript-trial";

vi.mock("../../src/application/work-content/prepare-s028-transcript-source", () => ({ prepareS028TranscriptSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-sales-next-step/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "sales-call-summary", name: "S028", content: "candidate",
  package: { skillId: "skill-s028", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
const quote = "I will join the review on 2026-12-10.";
const input = {
  syntheticOnly: true as const, callStatus: "ended" as const, nextStepId: "review",
  segments: [{ segmentId: "L1", side: "us" as const, text: quote }],
  annotations: [{ segmentId: "L1", quote, posture: "stated-commitment" as const, dateAsStated: "2026-12-10" }],
};
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS028TranscriptSource);
const origin = { ...reference, projectId: "project", transcriptAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS028TranscriptTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "sales-next-step-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.adjudicate(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS028TranscriptTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/next-step.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS028TranscriptTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS028TranscriptTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS028Trial(undefined, sources, actor, skill, JSON.stringify(reference))).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS028Trial({ resolveProject }, sources, actor, skill, JSON.stringify(reference));
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS028Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits exactly one draft artifact without CRM or outreach claims", () => {
  const payload = { mode: "synthetic-next-step-evidence", status: "none", nextStepId: "review", dateAsStated: null,
    dateIssue: "none", evidence: [], annotationAuthority: "fixture-declared", crmChangeProposals: [] };
  const file = { name: "sales-next-step-draft.json", contentBase64: Buffer.from(JSON.stringify(payload)).toString("base64") };
  expect(isS028TrialDraft([file])).toBe(true);
  expect(isS028TrialDraft([file, file])).toBe(false);
  expect(isS028TrialDraft([{ ...file, name: "different.json" }])).toBe(false);
  expect(isS028TrialDraft([{ ...file, contentBase64: Buffer.from(JSON.stringify({
    ...payload, crmChangeProposals: [{ field: "nextStep" }],
  })).toString("base64") }])).toBe(false);
});
