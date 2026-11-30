import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import { isExactWorkItemDeadlineCandidate, matchesWorkItemDeadlineDraft, prepareWorkItemDeadlineTrial } from "../../src/application/skill/prepare-work-item-deadline-trial";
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
  const pinned = readPinnedDeadline();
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

it("requires trusted synthetic scope in the existing S142 submission controller", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = readPinnedDeadline();
  const { request, resolveProject, readCurrentBytes } = fixture();
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick, tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4], { readCurrentBytes },
    {} as ConstructorParameters<typeof SkillTrialRunController>[6], { resolveProject },
  );
  const submit = () => controller.trialRun(actor, pinned.versionId, {
    versionId: pinned.versionId, sampleInput: JSON.stringify(request),
  });
  resolveProject.mockResolvedValueOnce(null);
  await expect(submit()).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();

  await expect(submit()).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

function readPinnedDeadline() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-item-proposals/0.2.0.json", import.meta.url,
  ), "utf8")), { packId: "work-item-proposals", packVersion: "0.2.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S142 package");
  return {
    versionId: "skill-v1", stableName: skill.stableName, name: skill.name, content: "",
    package: { skillId: "s142", versionId: "skill-v1", files: [...skill.files] },
  };
}

it("checks exact S142 method output before accepting complete current candidate outcomes", async () => {
  const prepared = await fixture().prepare();
  if (!prepared) throw new Error("Expected authorized preparation");
  const script = new URL("../../../../skills/work-item-deadline-candidate/work-item-management/scripts/propose.cjs", import.meta.url);
  const { propose } = createRequire(import.meta.url)(script.pathname);
  const draft = propose(prepared.input);
  const verify = (output: unknown) => matchesWorkItemDeadlineDraft(prepared, [{
    name: "work-item-deadline-draft.json",
    contentBase64: Buffer.from(JSON.stringify({ scope: prepared.scope, sources: prepared.sources, draft: output })).toString("base64"),
  }]);
  expect(verify(draft)).toBe(true);
  expect(verify({ ...draft, proposals: [] })).toBe(false);
  expect(verify({ ...draft, needsTitle: ["A"] })).toBe(false);
  expect(verify({ ...draft, proposals: [{ ...draft.proposals[0], ownerUserId: "wrong-owner" }] })).toBe(false);
  const [original] = draft.proposals;
  for (const change of [
    { dueAt: null },
    { dueAt: "2026-09-26T23:59:59-04:00" },
    { dueAt: "2026-09-27T23:59:59+08:00" },
    { dueDerivation: { ...original.dueDerivation, calendar: "unrelated-calendar" } },
    { dueDerivation: { ...original.dueDerivation, calendar: undefined } },
  ]) {
    expect(verify({ ...draft, proposals: [{ ...original, ...change }] })).toBe(false);
  }
});

it.each(["allowed", "no-scope", "calendar-revoked", "invalid-output", "omitted-candidate", "duplicate-candidate", "changed-owner"] as const)(
  "executes S142 without a model and saves only a current review draft (%s)", async scenario => {
    const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
    const { executeScript } = await import("../../../skill-sandbox/src/execute-script");
    const { WorkItemDeadlineCandidateOutput } = await import("@repo/contracts/work-item-proposals-candidate");
    const pinned = readPinnedDeadline();
    const { proposal, calendar, request, resolveProject, readCurrentBytes } = fixture();
    const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
    const sandbox = vi.fn(executeScript);
    if (scenario === "calendar-revoked") {
      readCurrentBytes.mockResolvedValueOnce(proposal.snapshot).mockResolvedValueOnce(calendar.snapshot)
        .mockResolvedValueOnce(proposal.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
    }
    if (scenario === "invalid-output") {
      sandbox.mockResolvedValueOnce({
        exitCode: 0, stdout: "", stderr: "", timedOut: false, durationMs: 1,
        files: [{ name: "work-item-deadline-draft.json", contentBase64: "e30=", sizeBytes: 2 }],
      });
    }
    if (scenario === "omitted-candidate" || scenario === "duplicate-candidate" || scenario === "changed-owner") {
      sandbox.mockImplementationOnce(async input => {
        const outcome = await executeScript(input);
        const file = outcome.files[0]!;
        const payload = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
        if (scenario === "omitted-candidate") payload.draft.proposals = [];
        if (scenario === "duplicate-candidate") payload.draft.needsTitle = ["A"];
        if (scenario === "changed-owner") payload.draft.proposals[0].ownerUserId = "different-owner";
        const bytes = Buffer.from(JSON.stringify(payload));
        return { ...outcome, files: [{ ...file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
      });
    }
    const complete = vi.fn();
    const putOnce = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    await executeQueuedTrialRuns({
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [pinned] },
      model: { complete }, sandbox: { run: sandbox }, objects: { putOnce },
      projectSources: { readCurrentBytes },
      syntheticTrialProject: scenario === "no-scope" ? undefined : { resolveProject },
      modelProvider: "test", modelId: "test", log: () => undefined,
    } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });
    expect(complete).not.toHaveBeenCalled();
    if (scenario === "no-scope") {
      expect(readCurrentBytes).not.toHaveBeenCalled();
      expect(sandbox).not.toHaveBeenCalled();
    } else {
      expect(readCurrentBytes).toHaveBeenCalledTimes(4);
      expect(sandbox).toHaveBeenCalledTimes(1);
    }
    if (scenario !== "allowed") {
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "no-scope" || scenario === "calendar-revoked" ? "DEPENDENCY_UNAVAILABLE" : "SCRIPT_FAILED_AFTER_RETRIES",
      }));
      expect(putOnce).not.toHaveBeenCalled();
      expect(succeed).not.toHaveBeenCalled();
      return;
    }
    expect(fail).not.toHaveBeenCalled();
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    expect(putOnce).toHaveBeenCalledTimes(1);
    const [key, bytes] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/trial/work-item-deadline-draft.json");
    const output = JSON.parse(Buffer.from(bytes).toString("utf8"));
    expect(output).toMatchObject({
      scope: "synthetic-deadline-review-only", sources: { proposal: proposal.receipt, calendar: calendar.receipt },
    });
    expect(WorkItemDeadlineCandidateOutput.parse(output.draft)).toMatchObject({
      effectState: "proposed-not-applied", humanReviewRequired: true, proposals: [{
        kind: "draft-create", dueAt: "2026-09-26T23:59:59+08:00",
        dueDerivation: { stated: "1个工作日内", calendar: "synthetic-calendar-v1" },
      }],
    });
  },
);
