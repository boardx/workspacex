import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactRenewalTrackingCandidate, prepareSyntheticRenewalTrackingTrial } from "../../src/application/skill/prepare-renewal-tracking-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic-o"), userId: "member", projectId: "synthetic-p" };
const source = (artifactId: string, data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, snapshot: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const asOf = "2028-02-29";
const terms = { agreementId: "agree", termsAnchor: "L1", automatic: true, renewalOn: "2028-03-02", noticeDays: 2 };
const agreement = source("terms", { syntheticOnly: true, kind: "renewal-agreement-terms", ...terms });
const noticeData = { syntheticOnly: true, kind: "renewal-notice-record", agreementId: "agree", sentOn: asOf, anchor: "L7" };
const notice = source("notice", noticeData);
const entry = { agreementId: "agree", termsAnchor: "L1", source: agreement.ref, recordedNotice: { source: notice.ref, anchor: "L7" } };
const registerData = { syntheticOnly: true, kind: "renewal-register", jurisdiction: "US", reviewLeadDays: 7, asOf, entries: [entry] };
const register = source("register", registerData);
const request = {
  syntheticOnly: true, intent: "track-supplied-renewal-terms", compatibility: "S116-project-renewal-register-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", asOf }, register: register.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticRenewalTrackingTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-renewal-tracking/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "renewal-tracking", name: "Renewal Tracking", content: "", versionId: "local-s116",
    package: TrustedSkillPackage.parse({ skillId: "s116", versionId: "local-s116", files: pack.skills[0].files }),
  };
  return pinned;
};

it("recognizes the exact installed candidate and version", () => {
  const pinned = pinnedCandidate();
  expect(isExactRenewalTrackingCandidate(pinned)).toBe(true);
  expect(isExactRenewalTrackingCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("binds register, terms and recorded notice to one authorized scope and exact bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(register.snapshot).mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(notice.snapshot);
  const input = await prepare(read);
  expect(read.mock.calls).toEqual([register, agreement, notice].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(input?.register.agreements).toMatchObject([{
    ...terms, recordedNotice: { sentOn: asOf, anchor: "L7", source: { versionId: notice.ref.versionId, sha256: notice.ref.sha256 } },
  }]);
});

it("retains absent records and refuses caller facts or changed as-of", async () => {
  const noNotice = source("none", { ...registerData, entries: [{ ...entry, recordedNotice: null }] });
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { register: { ...register.ref, agreements: [terms] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(noNotice.snapshot);
  await expect(prepare(read, { register: noNotice.ref, scope: { ...request.scope, asOf: "2028-03-01" } })).resolves.toBeNull();
  read.mockResolvedValueOnce(noNotice.snapshot).mockResolvedValueOnce(agreement.snapshot);
  await expect(prepare(read, { register: noNotice.ref })).resolves.toMatchObject({
    register: { agreements: [{ recordedNotice: null }] },
  });
});

it("rejects notice evidence for another agreement or anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const changes of [{ agreementId: "other" }, { anchor: "other" }]) {
    const other = source("other-notice", { ...noticeData, ...changes });
    const changed = source("changed-register", { ...registerData,
      entries: [{ ...entry, recordedNotice: { source: other.ref, anchor: "L7" } }],
    });
    read.mockResolvedValueOnce(changed.snapshot).mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(other.snapshot);
    await expect(prepare(read, { register: changed.ref })).resolves.toBeNull();
  }
});

it("rejects stale, denied or byte-altered notice instead of treating it as absent", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    read.mockResolvedValueOnce(register.snapshot).mockResolvedValueOnce(agreement.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(notice.snapshot.bytes);
  bytes[5] = (bytes[5] ?? 0) + 1;
  read.mockResolvedValueOnce(register.snapshot).mockResolvedValueOnce(agreement.snapshot)
    .mockResolvedValueOnce({ ...notice.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(register.snapshot).mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(notice.snapshot);
  const enqueue = vi.fn();
  const kick = vi.fn();
  const resolveProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(actor.projectId);
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as AgentRunStore,
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as IdentityRepository,
    { enqueue } as unknown as SkillTrialRunStore, { kick } as SkillTrialRunExecutorPort, {} as LoggerPort,
    { readCurrentBytes }, {} as ObjectStore, { resolveProject },
  );
  const submit = () => controller.trialRun(actor, pinned.versionId, { versionId: pinned.versionId, sampleInput: JSON.stringify(request) });
  await expect(submit()).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();
  await expect(submit()).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(resolveProject).toHaveBeenLastCalledWith({ orgId: actor.orgId, userId: actor.userId });
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it("dispatches the exact script, rechecks all sources, and never stores a conflicting output", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const { executeScript } = await import("../../../skill-sandbox/src/execute-script");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  let corrupt = false;
  const sandbox = vi.fn(async (call: Parameters<typeof executeScript>[0]) => {
    const result = await executeScript(call);
    if (!corrupt) return result;
    const file = result.files[0]!;
    const forged = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
    forged.renewals[0].status = "recorded-after-cutoff";
    forged.recommendedActions = ["review-past-cutoff"];
    const bytes = Buffer.from(JSON.stringify(forged));
    return { ...result, files: [{ name: file.name, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
  });
  let revokeDuringRun = false;
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _user, _project, ref) => {
    const match = [register, agreement, notice].find(item => item.ref.versionId === ref.versionId);
    if (!match || (revokeDuringRun && match === notice && sandbox.mock.calls.length > 0)) throw new Error("denied");
    return match.snapshot;
  });
  const putOnce = vi.fn();
  const complete = vi.fn();
  const succeed = vi.fn();
  const fail = vi.fn();
  const deps = {
    store: { claimQueued: async () => [run], succeed, fail },
    runs: { readPinnedSkills: async () => [pinned] },
    model: { complete }, sandbox: { run: sandbox }, objects: { putOnce }, projectSources: { readCurrentBytes },
    modelProvider: "test", modelId: "enabled-model", log: () => undefined,
  } as unknown as ExecuteTrialRunDeps;

  await executeQueuedTrialRuns(deps, { orgId: actor.orgId });
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(sandbox).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();

  fail.mockClear();
  const syntheticTrialProject = { resolveProject: vi.fn().mockResolvedValue(actor.projectId) };
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(readCurrentBytes).toHaveBeenCalledTimes(6);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/track.cjs") }));
  expect(fail).not.toHaveBeenCalled();
  expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/trial/renewal-review-draft.json", expect.any(Uint8Array), expect.any(String));
  expect(succeed).toHaveBeenCalledTimes(1);

  putOnce.mockClear();
  succeed.mockClear();
  corrupt = true;
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();

  sandbox.mockClear();
  fail.mockClear();
  corrupt = false;
  revokeDuringRun = true;
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
