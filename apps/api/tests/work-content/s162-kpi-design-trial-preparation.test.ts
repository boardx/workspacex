import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS162KpiDesignSource } from "../../src/application/work-content/prepare-s162-kpi-design-source";
import { isS162TrialDraft, prepareBoundS162Trial, prepareS162KpiDesignTrial } from "../../src/application/skill/prepare-s162-kpi-design-trial";

vi.mock("../../src/application/work-content/prepare-s162-kpi-design-source", () => ({ prepareS162KpiDesignSource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-kpi-design/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "kpi-design", name: "S162", content: "candidate",
  package: { skillId: "skill-s162", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
const node = { kpiId: "resolved", name: "Resolved cases", unit: "cases", grain: "week", intent: "Count completed cases" };
const input = {
  syntheticOnly: true as const, mode: "design-new" as const, objective: "Understand weekly case completion",
  reviewCadence: "weekly" as const, parent: node,
  children: [{ ...node, kpiId: "a", name: "Segment A" }, { ...node, kpiId: "b", name: "Segment B" }], tolerance: 0,
};
const sample = JSON.stringify({ compatibility: "S162-project-kpi-design-v1", source: reference });
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS162KpiDesignSource);
const origin = { ...reference, projectId: "project", inputAuthority: "fixture-declared-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS162KpiDesignTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "kpi-design-source-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.design(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS162KpiDesignTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/design.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS162KpiDesignTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS162KpiDesignTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS162Trial(undefined, sources, actor, skill, sample)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS162Trial({ resolveProject }, sources, actor, skill, sample);
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(await prepareBoundS162Trial({ resolveProject }, sources, actor, skill, JSON.stringify(input))).toBeNull();
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS162Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits only a single draft whose KPI graph and unresolved definition requests match the authorized input", () => {
  const script = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/design.cjs");
  expect(script).toBeDefined();
  const { design } = createRequire(import.meta.url)("../../../../skills/work-kpi-design/kpi-design/scripts/design.cjs");
  const draft = design(input);
  const makeFile = (value: unknown) => ({ name: "kpi-design-source-draft.json",
    contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") });
  const file = makeFile(draft);
  expect(isS162TrialDraft([file], input)).toBe(true);
  expect(isS162TrialDraft([file, file], input)).toBe(false);
  expect(isS162TrialDraft([makeFile({ ...draft, objective: "different" })], input)).toBe(false);
  expect(isS162TrialDraft([makeFile({ ...draft, measuredBaseline: 10 })], input)).toBe(false);
  expect(isS162TrialDraft([makeFile({ ...draft, definitionRequests: [] })], input)).toBe(false);
});
