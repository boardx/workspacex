import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareS027AvailabilitySource } from "../../src/application/work-content/prepare-s027-availability-source";
import { isS027TrialDraft, prepareBoundS027Trial, prepareS027AvailabilityTrial } from "../../src/application/skill/prepare-s027-availability-trial";

vi.mock("../../src/application/work-content/prepare-s027-availability-source", () => ({ prepareS027AvailabilitySource: vi.fn() }));

const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-meeting-availability/0.1.0.json", import.meta.url), "utf8"));
const skill: PinnedSkillContent = {
  versionId: "installed-v1", stableName: "meeting-scheduling", name: "S027", content: "candidate",
  package: { skillId: "skill-s027", versionId: "installed-v1", files: pack.skills[0].files },
};
const context = { orgId: toOrgId("org"), userId: "member", projectId: "project" };
const reference = { artifactId: "file", versionId: "source-version", sha256: "a".repeat(64) };
const range = { start: "2026-12-02T13:00:00Z", end: "2026-12-02T16:00:00Z" };
const input = {
  syntheticOnly: true as const, mode: "propose" as const, availabilitySource: "stated" as const,
  computedAt: "2026-12-02T09:00:00Z", organizerTimezone: "America/New_York", durationMinutes: 30, window: range,
  attendees: (["us", "them"] as const).map(side => ({ key: side, side, required: true, workingFree: [range], busy: [] })),
};
const sources = { readCurrentBytes: vi.fn() };
const read = vi.mocked(prepareS027AvailabilitySource);
const origin = { ...reference, projectId: "project", availabilityAuthority: "stated-project-file" as const };

function setup() {
  read.mockReset();
  read.mockResolvedValue({ status: "ready", input, origin });
  const authorizeTrial = vi.fn(async () => true);
  return { authorizeTrial, sources };
}

it("prepares exact candidate call, input and provenance after the host trial authorization", async () => {
  const deps = setup();
  const result = await prepareS027AvailabilityTrial(deps, context, skill, reference);
  expect(deps.authorizeTrial).toHaveBeenCalledWith({ ...context, versionId: skill.versionId });
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, input, origin, outputName: "meeting-availability-draft.json" });
  const encoded = /Buffer\.from\('([^']+)'/.exec(result?.script ?? "")?.[1] ?? "";
  expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(input);
  expect(result?.script).toContain("method.availability(input)");
});

it("does not read any source for a denied actor", async () => {
  const deps = setup();
  deps.authorizeTrial.mockResolvedValue(false);
  expect(await prepareS027AvailabilityTrial(deps, context, skill, reference)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects a mismatched pin and tampering before host admission", async () => {
  const deps = setup();
  const files = skill.package!.files.map(file => file.path === "scripts/availability.cjs"
    ? { ...file, contentBase64: "ZGFtYWdlZA==" } : file);
  for (const rejected of [
    { ...skill, versionId: "other-version" },
    { ...skill, package: { ...skill.package!, files } },
  ]) {
    expect(await prepareS027AvailabilityTrial(deps, context, rejected, reference)).toBeNull();
  }
  expect(deps.authorizeTrial).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("does not prepare an execution script for unavailable source material", async () => {
  const deps = setup();
  read.mockResolvedValue({ status: "unavailable" });
  expect(await prepareS027AvailabilityTrial(deps, context, skill, reference)).toBeNull();
});

it("uses only the host synthetic project and a strict source reference at the shared boundary", async () => {
  setup();
  const actor = { orgId: context.orgId, userId: context.userId };
  expect(await prepareBoundS027Trial(undefined, sources, actor, skill, JSON.stringify(reference))).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const resolveProject = vi.fn(async () => context.projectId);
  const result = await prepareBoundS027Trial({ resolveProject }, sources, actor, skill, JSON.stringify(reference));
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(read).toHaveBeenCalledWith(sources, context, reference);
  expect(result).toMatchObject({ versionId: skill.versionId, origin });
  expect(await prepareBoundS027Trial({ resolveProject }, sources, actor, skill, "not-json")).toBeNull();
});

it("admits exactly one draft artifact without calendar or approval claims", () => {
  const payload = { mode: "availability-only", status: "no-common-availability", availabilitySource: "stated",
    slots: [], calendarVerified: false, humanApprovalGranted: false };
  const file = { name: "meeting-availability-draft.json", contentBase64: Buffer.from(JSON.stringify(payload)).toString("base64") };
  expect(isS027TrialDraft([file])).toBe(true);
  expect(isS027TrialDraft([file, file])).toBe(false);
  expect(isS027TrialDraft([{ ...file, name: "different.json" }])).toBe(false);
  expect(isS027TrialDraft([{ ...file, contentBase64: Buffer.from(JSON.stringify({
    ...payload, humanApprovalGranted: true,
  })).toString("base64") }])).toBe(false);
});
