import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS064ProblemFramingSource } from "../../src/application/work-content/prepare-s064-problem-framing-source";
import { isS064TrialDraft, prepareBoundS064Trial, prepareS064ProblemFramingTrial } from "../../src/application/skill/prepare-s064-problem-framing-trial";

vi.mock("../../src/application/work-content/prepare-s064-problem-framing-source", () => ({ prepareS064ProblemFramingSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-problem-framing/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "problem-framing", name: "S064", content: "candidate",
  package: { skillId: "skill-s064", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
const input = {
  syntheticOnly: true as const, frameId: "expense-approvals", locale: "en-US" as const,
  rawFeatureRequest: "Add an approval reminder", featureTerms: ["reminder"],
  impliedProblems: ["Requesters lose track of pending reviews", "Reviewers overlook work"],
  actor: { role: "expense requesters", situation: "monthly close" },
  observedStruggles: ["Repeated status queries"], inScope: ["Expense requests"],
  outOfScope: [{ text: "Supplier invoices", reason: "Different approval path" }],
  outcomeSignals: ["fewer-status-requests" as const], falsifiers: [], alternativeFrames: [],
};
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS064ProblemFramingSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS064ProblemFramingTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "problem-frame.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.frame(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS064ProblemFramingTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/frame.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS064ProblemFramingTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS064ProblemFramingTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS064Trial(undefined, sources, actor, skill, JSON.stringify(reference))).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS064Trial({ resolveProject }, sources, actor, skill, JSON.stringify(reference));
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS064Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits exactly one draft artifact without human acceptance or downstream handoff", () => {
  const payload = {
    frameId: input.frameId, version: 1, status: "needs-choice", locale: input.locale, intake: { kind: "feature-request" },
    strippedSolution: { original: input.rawFeatureRequest, impliedProblems: input.impliedProblems },
    actor: input.actor, struggle: [{ text: input.observedStruggles[0], grounding: { kind: "assumption" } }],
    costOfInaction: { user: "unknown", business: "unknown", trust: "unknown" },
    inScope: input.inScope, outOfScope: input.outOfScope, outcomeSignals: ["Fewer requests for status"],
    falsifiers: [], alternativeFrames: [], statement: "", openQuestions: [], handoff: {},
  };
  const file = { name: "problem-frame.json", contentBase64: Buffer.from(JSON.stringify(payload)).toString("base64") };
  expect(isS064TrialDraft([file])).toBe(true);
  expect(isS064TrialDraft([file, file])).toBe(false);
  expect(isS064TrialDraft([{ ...file, name: "different.json" }])).toBe(false);
  expect(isS064TrialDraft([{ ...file, contentBase64: Buffer.from(JSON.stringify({
    ...payload, status: "accepted", handoff: { workflow: "W029" },
  })).toString("base64") }])).toBe(false);
});
