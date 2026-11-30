import { expect, it, vi } from "vitest";
import { WorkflowRuntimeService, type WorkflowRuntimeServiceDeps } from "../../src/application/workflow/workflow-runtime-service";

const read = vi.hoisted(() => vi.fn());
vi.mock("../../src/application/work-content/get-content-instance-output", () => ({ getContentInstanceOutput: read }));

it("shows the carryover hint only for a current approval and a policy-approved visible project", async () => {
  const approved = {
    instanceId: "run", outcome: "complete", output: null, crmItems: [], manualChecklist: [], deferredProposals: [],
    prdApproval: { status: "approved_current", gateId: "g4", decidedBy: "reviewer", artifactId: "file",
      versionId: "v1", versionNumber: 1, currentHeadVersion: 1, contentHash: "a".repeat(64),
      snapshot: { kind: "w029-prd-review", documentId: "run", contentHash: "a".repeat(64),
        reviewVersion: "b".repeat(64), prdDigest: "c".repeat(64), sources: ["frame", "map", "draft", "kpi"].map(stageId => ({
          stageId, outputId: stageId, outputDigest: "d".repeat(64), pinnedSkills: [],
        })) },
    },
  };
  read.mockResolvedValue(approved);
  const policy = vi.fn(async () => "fixture-project");
  const acl = vi.fn(async () => {});
  const service = (deps: Partial<WorkflowRuntimeServiceDeps>) => new WorkflowRuntimeService(deps as WorkflowRuntimeServiceDeps);
  await expect(service({ assertSprintProject: acl }).contentOutput("org", "user", "run")).resolves.toEqual(approved);
  expect(acl).not.toHaveBeenCalled();
  const enabled = service({ assertSprintProject: acl, syntheticCarryoverProject: policy });
  await expect(enabled.contentOutput("org", "user", "run")).resolves.toMatchObject({ sprintCarryoverProjectId: "fixture-project" });
  expect(policy).toHaveBeenCalledWith("org", "user");
  expect(acl).toHaveBeenCalledWith("org", "user", "fixture-project", false);
  acl.mockRejectedValueOnce(new Error("not visible"));
  await expect(enabled.contentOutput("org", "other", "run")).resolves.toEqual(approved);
  policy.mockClear();
  read.mockResolvedValueOnce({ ...approved, prdApproval: { ...approved.prdApproval, status: "superseded_requires_reapproval" } });
  await expect(enabled.contentOutput("org", "user", "run")).resolves.not.toHaveProperty("sprintCarryoverProjectId");
  expect(policy).not.toHaveBeenCalled();
});
