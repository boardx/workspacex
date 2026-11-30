import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { KnowledgeCaptureCandidateOutput } from "@repo/contracts/knowledge-capture-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import type { AgentRunStore } from "../../src/application/agent-run/ports";
import type { ArtifactVersionRecord, ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";

function fixture() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-knowledge-capture/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-knowledge-capture", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing exact S016 pack");
  const actor = { orgId: toOrgId("s016-trial"), userId: "ordinary-member", projectId: "approved-fixture-project" };
  const pinned = {
    versionId: "s016-v1", stableName: "knowledge-capture", name: "Knowledge Capture", content: "",
    package: { versionId: "s016-v1", skillId: "s016", files: [...skill.files] },
  };
  const bytes = Buffer.from("Decision: Retain the weekly report.\nCommitment: Review next Wednesday.");
  const uploadHash = versionContentHash([computeContentHash(bytes)]);
  const artifact: ArtifactVersionRecord = {
    id: "source-v1", artifactId: "source-doc", versionNumber: 1, mime: "text/plain",
    contentHash: uploadHash, sizeBytes: bytes.byteLength, pinnedBy: "uploader",
    pinnedAt: "2026-11-27T12:00:00.000Z", objectStorageKey: "synthetic-object", contextPackId: null,
  };
  const snapshot = {
    bytes,
    metadata: { versionId: artifact.id, artifactId: artifact.artifactId, contentHash: uploadHash, sizeBytes: bytes.byteLength },
  };
  const sampleInput = JSON.stringify({
    compatibility: "S016-project-capture-v1", syntheticOnly: true, locale: "en-US", maxRecords: 10,
    source: { versionId: artifact.id, sha256: uploadHash },
  });
  const findVersion = vi.fn().mockResolvedValue(artifact);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(snapshot);
  return { actor, pinned, sampleInput, findVersion, readCurrentBytes, snapshot };
}

it("requires a trusted synthetic project before reading the source or enqueuing the exact S016 candidate", async () => {
  const { actor, pinned, sampleInput, findVersion, readCurrentBytes } = fixture();
  const resolveProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(actor.projectId);
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as AgentRunStore,
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as IdentityRepository,
    { enqueue } as unknown as SkillTrialRunStore, { kick, tick: vi.fn() } satisfies SkillTrialRunExecutorPort, {} as LoggerPort,
    { readCurrentBytes }, {} as ObjectStore, { resolveProject }, { findVersion },
  );
  const submit = () => controller.trialRun(actor, pinned.versionId, { versionId: pinned.versionId, sampleInput });
  await expect(submit()).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();

  await expect(submit()).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(resolveProject).toHaveBeenLastCalledWith({ orgId: actor.orgId, userId: actor.userId });
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, actor.projectId, expect.any(Object));
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it.each(["allowed", "scope-revoked-during-execution", "source-revoked-during-execution", "malformed-output", "no-synthetic-policy"] as const)(
  "executes and saves only when synthetic authorization stays current (%s)", async scenario => {
    const { actor, pinned, sampleInput, findVersion, readCurrentBytes, snapshot } = fixture();
    const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput };
    const sandbox = vi.fn(executeScript);
    if (scenario === "malformed-output") {
      sandbox.mockResolvedValueOnce({
        exitCode: 0, stdout: "", stderr: "", timedOut: false, durationMs: 1,
        files: [{ name: "knowledge-capture-draft.json", contentBase64: "e30=", sizeBytes: 2 }],
      });
    }
    const putOnce = vi.fn();
    const complete = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    const resolveProject = vi.fn().mockResolvedValue(actor.projectId);
    if (scenario === "scope-revoked-during-execution") {
      resolveProject.mockResolvedValueOnce(actor.projectId).mockResolvedValueOnce(null);
    }
    if (scenario === "source-revoked-during-execution") {
      readCurrentBytes.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error("source revoked"));
    }
    const deps = {
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [pinned] }, model: { complete },
      sandbox: { run: sandbox }, objects: { putOnce }, projectSources: { readCurrentBytes },
      knowledgeCaptureArtifacts: { findVersion },
      syntheticTrialProject: scenario === "no-synthetic-policy" ? undefined : { resolveProject },
      modelProvider: "test", modelId: "test", log: () => undefined,
    } as unknown as ExecuteTrialRunDeps;
    await executeQueuedTrialRuns(deps, { orgId: actor.orgId });
    expect(complete).not.toHaveBeenCalled();
    if (scenario === "no-synthetic-policy") {
      expect(sandbox).not.toHaveBeenCalled();
      expect(readCurrentBytes).not.toHaveBeenCalled();
    } else {
      expect(sandbox).toHaveBeenCalledTimes(1);
      expect(resolveProject).toHaveBeenCalledTimes(2);
    }
    if (scenario !== "allowed") {
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "malformed-output" ? "SCRIPT_FAILED_AFTER_RETRIES" : "DEPENDENCY_UNAVAILABLE",
      }));
      expect(putOnce).not.toHaveBeenCalled();
      expect(succeed).not.toHaveBeenCalled();
      return;
    }

    expect(readCurrentBytes).toHaveBeenCalledTimes(2);
    expect(fail).not.toHaveBeenCalled();
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    expect(putOnce).toHaveBeenCalledTimes(1);
    const [key, bytes] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/trial/knowledge-capture-draft.json");
    const output = KnowledgeCaptureCandidateOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
    if (!output.ok) throw new Error(output.error.detail);
    expect(output.records.map(item => item.captureKind)).toEqual(["decision", "commitment-pointer"]);
    expect(output.records[1]).not.toHaveProperty("writePath");
  },
);
