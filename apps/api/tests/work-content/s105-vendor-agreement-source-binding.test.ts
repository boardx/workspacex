import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactVendorAgreementReviewCandidate, prepareSyntheticVendorAgreementReviewTrial } from "../../src/application/skill/prepare-vendor-agreement-review-trial";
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
const agreementData = {
  syntheticOnly: true, kind: "agreement", jurisdiction: "US",
  commitments: [{ serviceId: "api", window: "calendar-month", uptimeBps: 9990, anchor: { blockId: "L4", quote: "API: 9990 basis points." } }],
  renewal: { automatic: true, noticeDays: 45, anchor: { blockId: "L8", quote: "Notice: 45 days." } },
};
const checklistData = {
  syntheticOnly: true, kind: "checklist", jurisdiction: "US",
  services: [{ serviceId: "api", window: "calendar-month", minUptimeBps: 9990 }], maxNoticeDays: 30,
};
const agreement = source("agreement", agreementData);
const checklist = source("checklist", checklistData);
const request = {
  syntheticOnly: true,
  intent: "triage-vendor-service-commitments",
  compatibility: "S105-project-vendor-agreement-review-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US" },
  agreement: agreement.ref,
  checklist: checklist.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticVendorAgreementReviewTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-vendor-agreement-review/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    versionId: "local-s105", name: "Vendor Agreement Review", content: "", stableName: "vendor-agreement-review",
    package: TrustedSkillPackage.parse({ skillId: "s105", versionId: "local-s105", files: pack.skills[0].files }),
  };
  return candidate;
};

it("selects only the exact installed candidate", () => {
  const candidate = pinnedCandidate();
  expect(isExactVendorAgreementReviewCandidate(candidate)).toBe(true);
  expect(isExactVendorAgreementReviewCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads both current sources under the same authorized actor and binds normalized commitments and checklist thresholds", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(checklist.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([
    [actor.orgId, actor.userId, actor.projectId, { versionId: agreement.ref.versionId, expectedSha256: agreement.ref.sha256 }],
    [actor.orgId, actor.userId, actor.projectId, { versionId: checklist.ref.versionId, expectedSha256: checklist.ref.sha256 }],
  ]);
  expect(prepared).toMatchObject({
    scope: request.scope,
    agreement: { source: { versionId: agreement.ref.versionId, sha256: agreement.ref.sha256 }, commitments: agreementData.commitments },
    checklist: { source: { versionId: checklist.ref.versionId, sha256: checklist.ref.sha256 }, maxNoticeDays: checklistData.maxNoticeDays },
  });
});

it("refuses a foreign project, a repeated source and self-provided commitments without reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { checklist: request.agreement })).resolves.toBeNull();
  await expect(prepare(read, { agreement: { ...request.agreement, commitments: agreementData.commitments } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("refuses missing access, stale evidence and incorrect bytes despite an unchanged claimed digest", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
  read.mockResolvedValueOnce(agreement.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(prepare(read)).resolves.toBeNull();
  const changedBytes = Buffer.from(agreement.snapshot.bytes);
  changedBytes[10] = (changedBytes[10] ?? 0) + 1;
  read.mockResolvedValueOnce({ ...agreement.snapshot, bytes: changedBytes }).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
});

it("derives the overlay from source and cannot substitute a different document jurisdiction", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, jurisdiction: "CN" } })).resolves.toBeNull();
  const different = source("policy-cn", { ...checklistData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(different.snapshot);
  await expect(prepare(read, { checklist: different.ref })).resolves.toMatchObject({ scope: { jurisdiction: "US" }, checklist: { jurisdiction: "CN" } });
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(checklist.snapshot);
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

it("dispatches the exact immutable script and skips storage when checklist access is revoked", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "draft", stderr: "", files: [{ name: "vendor-agreement-draft.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(checklist.snapshot)
    .mockResolvedValueOnce(agreement.snapshot).mockRejectedValueOnce(new Error("revoked"));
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
  const resolveProject = vi.fn().mockResolvedValue(actor.projectId);
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject: { resolveProject } }, { orgId: actor.orgId });
  expect(resolveProject).toHaveBeenCalledTimes(2);
  expect(readCurrentBytes).toHaveBeenCalledTimes(4);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/triage.cjs") }));
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
