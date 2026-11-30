import { describe, expect, it, vi } from "vitest";
import type { StageExecution } from "../../src/application/workflow/run-instance";
import { w002NotesIntake } from "../../src/application/workflow/w002-notes-intake";
import type { PinnedWorkflowInstance } from "../../src/application/workflow/workflow-ports";

const sha256 = "a".repeat(64);
const instance: PinnedWorkflowInstance = {
  instanceId: "meeting-instance", orgId: "test-org", workflowKey: "meeting-to-actions", definitionVersion: 1,
  graphRef: "meeting-to-actions:1", pinnedSkills: [], agentId: "test-agent", agentVersionId: "test-agent-version",
  initiatorUserId: "meeting-author", triggerKind: "manual", status: "running", stateVersion: 1,
};
const material = { kind: "notes", fileId: "note", fileVersionId: "note-v1", expectedSha256: sha256 };
const exec: StageExecution = {
  instanceId: instance.instanceId, stageId: "intake", attempt: 1,
  input: { kind: "manual", projectId: "project-a", material },
  pinnedSkills: [], approval: null,
  lease: { orgId: instance.orgId, instanceId: instance.instanceId, holder: "worker", epoch: 1 },
};
const metadata = { artifactId: "note", versionId: "note-v1", contentHash: sha256, sizeBytes: 30 };

describe("W002 manual notes intake", () => {
  it("reads the exact current source as the stored initiator and emits only a source reference", async () => {
    const readCurrentBytes = vi.fn(async () => ({ metadata, bytes: Buffer.from("COMMIT D2 | Confirm inventory.") }));
    const result = await w002NotesIntake({ instances: { find: async () => instance }, sources: { readCurrentBytes } })(exec);
    expect(readCurrentBytes).toHaveBeenCalledTimes(1);
    expect(readCurrentBytes).toHaveBeenCalledWith("test-org", "meeting-author", "project-a",
      { versionId: material.fileVersionId, expectedSha256: sha256 });
    expect(result.content).toEqual({
      status: "material_ready", materialKind: "notes",
      source: { projectId: "project-a", artifactId: "note", versionId: "note-v1", sha256 },
    });
    expect(JSON.stringify(result)).not.toContain("Confirm inventory");
  });

  it("does not read for spoofed identities, unsupported inputs, stages, or mismatched lease", async () => {
    const find = vi.fn(async () => instance);
    const readCurrentBytes = vi.fn();
    const stage = w002NotesIntake({ instances: { find }, sources: { readCurrentBytes } });
    await expect(stage({ ...exec, input: { ...exec.input, initiatorUserId: "other" } })).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    await expect(stage({ ...exec, input: { ...exec.input, material: { kind: "recording-session", sessionId: "source" } } })).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    await expect(stage({ ...exec, stageId: "apply" })).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    await expect(stage({ ...exec, lease: { ...exec.lease, instanceId: "other" } })).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    expect(find).not.toHaveBeenCalled();
    expect(readCurrentBytes).not.toHaveBeenCalled();
  });

  it("rejects a different workflow or trigger without reading project material", async () => {
    const readCurrentBytes = vi.fn();
    const stage = w002NotesIntake({
      instances: { find: async () => ({ ...instance, triggerKind: "webhook" }) },
      sources: { readCurrentBytes },
    });
    await expect(stage(exec)).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    expect(readCurrentBytes).not.toHaveBeenCalled();
  });

  it("withholds the same result for source denial, stale or mismatched metadata, and unusable bytes", async () => {
    const readCurrentBytes = vi.fn()
      .mockRejectedValueOnce(new Error("no membership"))
      .mockResolvedValueOnce({ metadata: { ...metadata, versionId: "note-v2" }, bytes: Buffer.from("a") })
      .mockResolvedValueOnce({ metadata: { ...metadata, artifactId: "other-note" }, bytes: Buffer.from("b") })
      .mockResolvedValueOnce({ metadata: { ...metadata, contentHash: "b".repeat(64) }, bytes: Buffer.from("c") })
      .mockResolvedValueOnce({ metadata, bytes: Buffer.from([0xff]) });
    const stage = w002NotesIntake({ instances: { find: async () => instance }, sources: { readCurrentBytes } });
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(stage(exec)).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    }
  });
});
