import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore } from "../../src/application/agent-run/ports";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { AiVendorReviewCandidateOutput } from "@repo/contracts/ai-vendor-review-candidate";
import { expect, it, vi } from "vitest";
import { isExactAiVendorReviewCandidate, matchesAiVendorReviewDraft, prepareAiVendorReviewTrial } from "../../src/application/skill/prepare-ai-vendor-review-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const { reviewVendorEvidence } = require("../../../../skills/work-ai-vendor-review-candidate/ai-vendor-review/scripts/review.cjs") as { reviewVendorEvidence: (input: unknown) => unknown };
const actor = { orgId: toOrgId("synthetic-org"), userId: "member" };
const scope = { projectId: "synthetic-project", vendorRef: "synthetic-vendor" };
const resolver = { resolveProject: async () => scope.projectId };
const snapshot = (sourceId: string, envelope: unknown) => {
  const bytes = Buffer.from(JSON.stringify(envelope));
  const versionId = `${sourceId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { sourceId, versionId, sha256 }, value: { bytes, metadata: { artifactId: sourceId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const evidence = {
  syntheticOnly: true, kind: "ai-vendor-evidence", scope, observations: [
    { observationId: "one", topic: "training-use", declared: "asserted-absent", anchor: "p1" },
    { observationId: "two", topic: "training-use", declared: "asserted-present", anchor: "p2" },
  ],
};
const packet = snapshot("packet", evidence);
const fixture = {
  syntheticOnly: true, kind: "ai-vendor-fixture-policy", scope, anchor: "policy-rule", packet: packet.ref,
  criteria: [{ topic: "training-use", expected: "asserted-absent", expectedAnchor: "p1" }],
};
const policy = snapshot("fixture", fixture);
const request = { syntheticOnly: true, compatibility: "S126-project-vendor-review-v1", scope, policy: policy.ref, packet: packet.ref };
const read = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
const run = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], extra = {}) =>
  prepareAiVendorReviewTrial(resolver, { readCurrentBytes }, actor, JSON.stringify({ ...request, ...extra }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-ai-vendor-review/0.1.0.json", import.meta.url), "utf8"));
  const pkg = TrustedSkillPackage.parse({ skillId: "s126", versionId: "local", files: pack.skills[0].files });
  return { stableName: "ai-vendor-review", name: "AI Vendor Review", content: "", versionId: "local", package: pkg };
};

it("identifies the exact package and owning version", () => {
  const candidate = pinnedCandidate();
  expect(isExactAiVendorReviewCandidate(candidate)).toBe(true);
  expect(isExactAiVendorReviewCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("loads both authorized exact sources and compares only the bound anchors", async () => {
  const reader = read().mockResolvedValueOnce(policy.value).mockResolvedValueOnce(packet.value);
  const input = await run(reader);
  expect(reader.mock.calls).toEqual([policy, packet].map(({ ref }) => [
    actor.orgId, actor.userId, scope.projectId, { versionId: ref.versionId, expectedSha256: ref.sha256 },
  ]));
  expect(AiVendorReviewCandidateOutput.parse(reviewVendorEvidence(input))).toMatchObject({
    humanReviewRequired: true,
    findings: [{ status: "declared-match", exactObservations: [{ observationId: "one", source: { ...packet.ref, anchor: "p1" } }], mismatchedObservationIds: ["two"] }],
  });
});

it("refuses caller-provided evidence, power or cross-project scope without reading", async () => {
  const reader = read();
  await expect(run(reader, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(run(reader, { observations: evidence.observations })).resolves.toBeNull();
  await expect(run(reader, { policy: packet.ref })).resolves.toBeNull();
  await expect(prepareAiVendorReviewTrial(undefined, { readCurrentBytes: reader }, actor, JSON.stringify(request))).resolves.toBeNull();
  expect(reader).not.toHaveBeenCalled();
});

it("refuses unexpected vendor or a policy bound to a different exact packet", async () => {
  const otherVendor = snapshot("fixture", { ...fixture, scope: { ...scope, vendorRef: "other" } });
  const differentPacket = snapshot("fixture", { ...fixture, packet: { ...packet.ref, versionId: "stale" } });
  for (const altered of [otherVendor, differentPacket]) {
    const reader = read().mockResolvedValueOnce(altered.value).mockResolvedValueOnce(packet.value);
    await expect(run(reader, { policy: altered.ref })).resolves.toBeNull();
  }
});

it("fails closed for denied, stale, or changed packet bytes", async () => {
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    await expect(run(read().mockResolvedValueOnce(policy.value).mockRejectedValueOnce(error))).resolves.toBeNull();
  }
  const bytes = Buffer.from(packet.value.bytes);
  bytes[0] = 0;
  await expect(run(read().mockResolvedValueOnce(policy.value).mockResolvedValueOnce({ ...packet.value, bytes }))).resolves.toBeNull();
});

const outputFile = (output: unknown) => {
  const bytes = Buffer.from(JSON.stringify(output));
  return { name: "ai-vendor-review-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts only the exact file and rejects well-formed changes to findings, anchors, and summary", async () => {
  const input = await run(read().mockResolvedValueOnce(policy.value).mockResolvedValueOnce(packet.value));
  if (!input) throw new Error("fixture sources were not bound");
  const output = AiVendorReviewCandidateOutput.parse(reviewVendorEvidence(input));
  const file = outputFile(output);
  expect(matchesAiVendorReviewDraft(input, [file])).toBe(true);
  expect(matchesAiVendorReviewDraft(input, [{ ...file, name: "vendor-approval.json" }])).toBe(false);
  expect(matchesAiVendorReviewDraft(input, [{ ...file, sizeBytes: file.sizeBytes + 1 }])).toBe(false);
  expect(matchesAiVendorReviewDraft(input, [file, file])).toBe(false);
  const finding = output.findings[0];
  const changed = AiVendorReviewCandidateOutput.parse({ ...output,
    findings: [{ ...finding, status: "unknown", exactObservations: [], mismatchedObservationIds: [] }],
  });
  expect(matchesAiVendorReviewDraft(input, [outputFile(changed)])).toBe(false);
  expect(matchesAiVendorReviewDraft(input, [outputFile({ ...output, fixturePolicy: { ...output.fixturePolicy, anchor: "other" } })])).toBe(false);
  expect(matchesAiVendorReviewDraft(input, [outputFile({ ...output, summary: "Vendor approved." })])).toBe(false);
});

it("accepts a genuine conflict and refuses duplicate source observations", async () => {
  const conflictPacket = snapshot("packet", { ...evidence,
    observations: [evidence.observations[0], { ...evidence.observations[1], anchor: "p1" }],
  });
  const conflictPolicy = snapshot("fixture", { ...fixture, packet: conflictPacket.ref });
  const input = await run(read().mockResolvedValueOnce(conflictPolicy.value).mockResolvedValueOnce(conflictPacket.value), {
    policy: conflictPolicy.ref, packet: conflictPacket.ref,
  });
  if (!input) throw new Error("conflicting fixture sources were not bound");
  const output = AiVendorReviewCandidateOutput.parse(reviewVendorEvidence(input));
  expect(output.findings[0]?.status).toBe("conflicting-declarations");
  expect(matchesAiVendorReviewDraft(input, [outputFile(output)])).toBe(true);
  expect(matchesAiVendorReviewDraft({ ...input, observations: [...input.observations, ...input.observations] }, [outputFile(output)])).toBe(false);
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(policy.value).mockResolvedValueOnce(packet.value);
  const enqueue = vi.fn();
  const kick = vi.fn();
  const resolveProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(scope.projectId);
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
    forged.findings[0].status = "unknown";
    forged.findings[0].exactObservations = [];
    const bytes = Buffer.from(JSON.stringify(forged));
    return { ...result, files: [{ name: file.name, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
  });
  let revokeDuringRun = false;
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _user, _project, ref) => {
    const match = [policy, packet].find(item => item.ref.versionId === ref.versionId);
    if (!match || (revokeDuringRun && match === packet && sandbox.mock.calls.length > 0)) throw new Error("denied");
    return match.value;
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
  const syntheticTrialProject = { resolveProject: vi.fn().mockResolvedValue(scope.projectId) };
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(readCurrentBytes).toHaveBeenCalledTimes(4);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/review.cjs") }));
  expect(fail).not.toHaveBeenCalled();
  expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/trial/ai-vendor-review-draft.json", expect.any(Uint8Array), expect.any(String));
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
