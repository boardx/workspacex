import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { isExactWorkItemDeadlineCandidate, prepareWorkItemDeadlineTrial } from "../../src/application/skill/prepare-work-item-deadline-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s142-review-fixture"), userId: "member" };
const projectId = "trusted-synthetic-project";
const proposalData = {
  syntheticOnly: true, projectId, reviewContextId: "meeting-fixture", locale: "zh-CN",
  timeZone: "Asia/Shanghai", anchorAt: "2026-09-25T12:30:00Z", declaredMemberIds: ["synthetic-owner"],
  candidates: [{
    candidateId: "A", title: "核对测试报告", ownerHint: { principalId: "synthetic-owner", side: "us" },
    sourceRefs: [{ kind: "s017-task", id: "synthetic-proposal" }], dueAsStated: "1个工作日内",
  }],
  existingItems: [],
};
const calendarData = { ref: "synthetic-calendar-v1", entries: [{ date: "2026-09-26", working: true }] };

function source(id: string, data: unknown) {
  const bytes = Buffer.from(JSON.stringify(data));
  const rawSha256 = computeContentHash(bytes);
  const sha256 = versionContentHash([rawSha256]);
  const versionId = `${id}-v1`;
  const metadata = { artifactId: id, versionId, contentHash: sha256, sizeBytes: bytes.byteLength };
  return { locator: { versionId, sha256 }, snapshot: { bytes, metadata }, receipt: { artifactId: id, versionId, versionSha256: sha256, rawSha256 } };
}
function fixture() {
  const proposal = source("proposal", proposalData);
  const calendar = source("calendar", calendarData);
  const request = {
    compatibility: "S142-project-deadlines-v1", proposalFixture: proposal.locator, calendarFixture: calendar.locator,
  };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (orgId, userId, requestedProject, ref) => {
    expect({ orgId, userId }).toEqual(actor);
    expect(requestedProject).toBe(projectId);
    expect([proposal.locator, calendar.locator]).toContainEqual({ versionId: ref.versionId, sha256: ref.expectedSha256 });
    return ref.versionId === proposal.locator.versionId ? proposal.snapshot : calendar.snapshot;
  });
  const prepare = (input: unknown = request) => prepareWorkItemDeadlineTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { proposal, calendar, request, resolveProject, readCurrentBytes, prepare };
}

it("binds the exact S142 package and separately re-reads each authorized current fixture", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-item-proposals/0.2.0.json", import.meta.url,
  ), "utf8")), { packId: "work-item-proposals", packVersion: "0.2.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S142 package");
  const pinned = {
    versionId: "skill-v1", stableName: skill.stableName, name: skill.name, content: "",
    package: { skillId: "s142", versionId: "skill-v1", files: [...skill.files] },
  };
  expect(isExactWorkItemDeadlineCandidate(pinned)).toBe(true);
  expect(isExactWorkItemDeadlineCandidate({ ...pinned, versionId: "another-version" })).toBe(false);

  const { proposal, calendar, request, resolveProject, readCurrentBytes, prepare } = fixture();
  expect(await prepare()).toEqual({
    scope: "synthetic-deadline-review-only",
    input: { ...proposalData, workCalendar: calendarData },
    sources: { proposal: proposal.receipt, calendar: calendar.receipt },
  });
  expect(resolveProject).toHaveBeenCalledWith(actor);
  expect(readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(await prepare({ ...request, calendarFixture: undefined })).toMatchObject({
    scope: "synthetic-deadline-review-only", input: proposalData, sources: { proposal: proposal.receipt },
  });
});

it("rejects self-reported project data, stale or changed fixtures, and unauthorized context", async () => {
  const { proposal, calendar, request, resolveProject, readCurrentBytes, prepare } = fixture();
  expect(await prepare({ ...request, declaredMemberIds: ["self-declared"] })).toBeNull();
  expect(await prepare({ ...request, projectId: "another-project" })).toBeNull();
  resolveProject.mockResolvedValueOnce(null);
  expect(await prepare()).toBeNull();
  expect(readCurrentBytes).not.toHaveBeenCalled();

  const anotherProject = source("proposal", { ...proposalData, projectId: "another-project" });
  readCurrentBytes.mockResolvedValueOnce(anotherProject.snapshot);
  expect(await prepare({ ...request, proposalFixture: anotherProject.locator })).toBeNull();

  readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await prepare()).toBeNull();
  readCurrentBytes.mockResolvedValueOnce(proposal.snapshot).mockRejectedValueOnce(new Error("calendar not visible"));
  expect(await prepare()).toBeNull();
  readCurrentBytes.mockResolvedValueOnce(proposal.snapshot).mockResolvedValueOnce({
    ...calendar.snapshot, bytes: Buffer.alloc(calendar.snapshot.bytes.length, 0x41),
  });
  expect(await prepare()).toBeNull();

  const embedded = source("proposal", { ...proposalData, workCalendar: calendarData });
  readCurrentBytes.mockResolvedValueOnce(embedded.snapshot);
  expect(await prepare({ ...request, proposalFixture: embedded.locator })).toBeNull();
});
