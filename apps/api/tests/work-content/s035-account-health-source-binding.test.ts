import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore } from "../../src/application/agent-run/ports";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { AccountHealthCandidateOutput } from "@repo/contracts/account-health-candidate";
import { expect, it, vi } from "vitest";
import { isExactAccountHealthCandidate, matchesAccountHealthDraft, prepareAccountHealthTrial } from "../../src/application/skill/prepare-account-health-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const { reviewAccountHealth } = require("../../../../skills/work-account-health-candidate/customer-health/scripts/review.cjs") as { reviewAccountHealth: (input: unknown) => unknown };
const actor = { orgId: toOrgId("synthetic-org"), userId: "member" };
const projectId = "synthetic-project";
const accountId = "synthetic-account";
const resolver = { resolveProject: async () => projectId };
const material = {
  syntheticOnly: true, kind: "account-health-aggregate-snapshot", projectId, accountId,
  engagement: { current: 8, comparison: 10, anchor: "aggregate-L1" }, milestones: null,
  support: { openPriorityOne: 1, openEscalations: 0, openPastSla: 0, anchor: "support-L3" },
};
const snapshot = (envelope: unknown) => {
  const bytes = Buffer.from(JSON.stringify(envelope));
  const artifactId = "aggregate";
  const versionId = "aggregate-v1";
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, value: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const source = snapshot(material);
const request = { syntheticOnly: true, compatibility: "S035-project-account-health-v1", projectId, accountId, ...source.ref };
const read = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
const run = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], extra = {}) =>
  prepareAccountHealthTrial(resolver, { readCurrentBytes }, actor, JSON.stringify({ ...request, ...extra }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-account-health/0.1.0.json", import.meta.url), "utf8"));
  const pkg = TrustedSkillPackage.parse({ skillId: "s035", versionId: "local", files: pack.skills[0].files });
  return { stableName: "customer-health", name: "Customer Health", content: "", versionId: "local", package: pkg };
};

it("identifies the exact package and owning version", () => {
  const candidate = pinnedCandidate();
  expect(isExactAccountHealthCandidate(candidate)).toBe(true);
  expect(isExactAccountHealthCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("runs the exact method on server-bound sources, retaining missing dimensions", async () => {
  const reader = read().mockResolvedValue(source.value);
  const input = await run(reader);
  expect(reader).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
    versionId: source.ref.versionId, expectedSha256: source.ref.sha256,
  });
  expect(AccountHealthCandidateOutput.parse(reviewAccountHealth(input))).toMatchObject({
    overall: "red", evidenceThin: true, drivers: ["support"], dimensions: [
      { dimension: "support", color: "red", sourceRef: "aggregate-v1#support-L3" },
      { dimension: "value", color: "not-visible", sourceRef: null },
      { dimension: "engagement", color: "amber", sourceRef: "aggregate-v1#aggregate-L1" },
    ],
  });
});

it("refuses untrusted scope and caller-provided metrics before reading", async () => {
  const reader = read();
  await expect(prepareAccountHealthTrial(undefined, { readCurrentBytes: reader }, actor, JSON.stringify(request))).resolves.toBeNull();
  await expect(run(reader, { projectId: "other" })).resolves.toBeNull();
  await expect(run(reader, { engagement: material.engagement })).resolves.toBeNull();
  expect(reader).not.toHaveBeenCalled();
});

it("rejects another account, foreign project marker and identity-bearing rows", async () => {
  for (const altered of [{ ...material, accountId: "different-account" }, { ...material, projectId: "other" },
    { ...material, support: { ...material.support, contactEmail: "sample@example.invalid" } }]) {
    const candidate = snapshot(altered);
    await expect(run(read().mockResolvedValue(candidate.value), candidate.ref)).resolves.toBeNull();
  }
});

it("fails closed on stale, revoked or altered snapshots", async () => {
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    await expect(run(read().mockRejectedValue(error))).resolves.toBeNull();
  }
  const bytes = Buffer.from(source.value.bytes);
  bytes[0] = 0;
  await expect(run(read().mockResolvedValue({ ...source.value, bytes }))).resolves.toBeNull();
});

const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "account-health-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts bound adverse and insufficient-evidence outputs", async () => {
  const input = await run(read().mockResolvedValue(source.value));
  if (!input) throw new Error("missing bound trial input");
  expect(matchesAccountHealthDraft(input, [artifact(reviewAccountHealth(input))])).toBe(true);
  const sparse = { ...input, support: null, engagement: null };
  const output = AccountHealthCandidateOutput.parse(reviewAccountHealth(sparse));
  expect(output.overall).toBe("insufficient-evidence");
  expect(matchesAccountHealthDraft(sparse, [artifact(output)])).toBe(true);
});

it("rejects plausible fabricated colors, unrelated anchors and output identity changes", async () => {
  const input = await run(read().mockResolvedValue(source.value));
  if (!input) throw new Error("missing bound trial input");
  const output = AccountHealthCandidateOutput.parse(reviewAccountHealth(input));
  const [supportRow, ...rest] = output.dimensions;
  if (!supportRow) throw new Error("missing support evidence");
  for (const support of [{ ...supportRow, color: "green" }, { ...supportRow, sourceRef: "other#anchor" }]) {
    expect(matchesAccountHealthDraft(input, [artifact(AccountHealthCandidateOutput.parse({ ...output, dimensions: [support, ...rest] }))])).toBe(false);
  }
  const good = artifact(output);
  expect(matchesAccountHealthDraft(input, [artifact({ ...output, summary: "Renewal approved." })])).toBe(false);
  expect(matchesAccountHealthDraft(input, [{ ...good, name: "anything.json" }])).toBe(false);
  expect(matchesAccountHealthDraft(input, [{ ...good, sizeBytes: good.sizeBytes - 1 }])).toBe(false);
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(source.value);
  const enqueue = vi.fn();
  const kick = vi.fn();
  const resolveProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(projectId);
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as AgentRunStore,
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as IdentityRepository,
    { enqueue } as unknown as SkillTrialRunStore, { kick, tick: async () => 0 }, {} as LoggerPort,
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
    forged.dimensions[0].color = "green";
    forged.overall = "insufficient-evidence";
    forged.drivers = [];
    const bytes = Buffer.from(JSON.stringify(forged));
    return { ...result, files: [{ name: file.name, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
  });
  let revokeDuringRun = false;
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _user, _project, ref) => {
    if (ref.versionId !== source.ref.versionId || (revokeDuringRun && sandbox.mock.calls.length > 0)) throw new Error("denied");
    return source.value;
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
  const syntheticTrialProject = { resolveProject: vi.fn().mockResolvedValue(projectId) };
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/review.cjs") }));
  expect(fail).not.toHaveBeenCalled();
  expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/trial/account-health-draft.json", expect.any(Uint8Array), expect.any(String));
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
