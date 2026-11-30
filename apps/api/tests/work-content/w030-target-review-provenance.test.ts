import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { WorkflowInstanceProjection } from "@repo/contracts/workflow-runtime";
import type { ArtifactRepository, ArtifactVersionRecord } from "../../src/application/artifact/ports";
import { publishPrdArtifact } from "../../src/application/work-content/prd-publication";
import type { StageExecution } from "../../src/application/workflow/run-instance";
import { assemblePrdArtifact, prdStageOutputsFrom } from "../../src/domain/work-content/prd-artifact";
import { FsObjectStore } from "../../src/infrastructure/storage/fs-object-store";
import { controlledSprintGraph } from "../../src/infrastructure/workflow/controlled-sprint-graph";

it("uses exact W029 selected-target proof through intake, plan review and fresh publication", async () => {
  const root = await mkdtemp(join(tmpdir(), "w030-target-review-"));
  try {
    const orgId = "org-synthetic";
    const sourceInstanceId = "w029-instance";
    const initiatorUserId = "member";
    let version: ArtifactVersionRecord | undefined;
    let seq = 0;
    const files = {
      ids: { next: () => `id-${++seq}` },
      store: new FsObjectStore(root),
      repo: {
        createArtifact: async () => {},
        headVersionNumber: async () => version?.versionNumber ?? 0,
        createVersion: async (row: ArtifactVersionRecord) => { version = row; },
        findVersion: async () => version,
      } as unknown as ArtifactRepository,
    };
    const prd = assemblePrdArtifact(prdStageOutputsFrom({
      frame: { problemStatement: "Flow problem", evidenceRefs: ["synthetic:observation"], confidence: "low" },
      prioritize: { ranking: [{ id: "R1", priority: "must" }, { id: "R2", priority: "must" }] },
      kpi: { kpis: [{ name: "KPI", definition: "synthetic count" }] },
      revise: { title: "Approved requirement", requirements: [{ id: "R1", text: "Real approved wording" }, { id: "R2", text: "Work awaiting an estimate" }] },
    }));
    const { file } = await publishPrdArtifact(files, { orgId, instanceId: sourceInstanceId, initiatorUserId, prd });
    const reference = { artifactId: file.artifactId, versionId: file.versionId, contentHash: file.contentHash };
    const sources = ["frame", "draft", "revise", "kpi", "map", "target_gate"].map(stageId => ({
      stageId, outputId: `out-${stageId}`, outputDigest: "a".repeat(64), pinnedSkills: [],
    }));
    const approvedContent = {
      kind: "w029-prd-review", documentId: sourceInstanceId, reviewVersion: "b".repeat(64),
      prdDigest: prd.digest, contentHash: file.contentHash, sources,
    };
    const approved = { prd, file, approvedContent, approval: { gateId: "g4", decidedBy: "reviewer" } };
    const rows = new Map<string, Record<string, unknown>>();
    const freshEffect = vi.fn(async (_lease, _request, effect) => ({ result: await effect() }));
    const deps = {
      files,
      get: async () => ({ status: "succeeded", workflowKey: "problem-to-prd", definitionVersion: 2 } as WorkflowInstanceProjection),
      outputs: { find: async (_org: string, instance: string, stageId: string) => {
        const content = instance === sourceInstanceId && stageId === "persist" ? approved : rows.get(stageId);
        return content ? { content } : null;
      } },
      instances: { find: async () => ({ initiatorUserId }) },
      assertProject: async () => {},
      effects: () => ({ execute: freshEffect }),
    } as unknown as Parameters<typeof controlledSprintGraph>[0];
    const graph = controlledSprintGraph(deps);
    const stage = (stageId: string) => graph.stages.find(s => s.stageId === stageId)!;
    const exec = {
      lease: { orgId }, instanceId: "w030-instance", approval: null,
      input: { sourceInstanceId, reference, projectId: "project", syntheticOnly: true, goal: "Plan",
        start: "2026-11-03", end: "2026-11-07", capacityHours: 20,
        items: [{ id: "item", requirementId: "R1", estimateHours: 6 }, { id: "unestimated", requirementId: "R2", estimateHours: null }] },
    } as unknown as StageExecution;

    const intake = await stage("intake").work({ ...exec, stageId: "intake" });
    const digest = intake.content.targetReviewDigest;
    expect(digest).toMatch(/^[a-f0-9]{64}$/u);
    const planning = () => stage("planning").work({ ...exec, stageId: "planning" });
    rows.set("intake", { ...intake.content, targetReviewDigest: "c".repeat(64) });
    await expect(planning()).rejects.toThrow("SPRINT_SOURCE_REVIEW_CHANGED");
    rows.set("intake", { ...intake.content, prd: { ...prd, title: "Injected" } });
    await expect(planning()).rejects.toThrow("SPRINT_SOURCE_REVIEW_CHANGED");
    rows.set("intake", intake.content);
    const plan = await planning();
    expect(plan.content.proposal).toMatchObject({ source: { approvalGateId: "g4", targetReviewDigest: digest },
      items: [{ requirementId: "R1", estimateHours: 6 }], needsEstimateRequirementIds: ["R2"] });
    rows.set("planning", plan.content);

    const reviewExec = { ...exec, stageId: "plan_gate" };
    const gate = stage("plan_gate");
    const preview = await gate.gatePreview!(reviewExec);
    expect(preview.payloadPreview.body).toContain("- R2：Work awaiting an estimate");
    const review = await gate.work({ ...reviewExec, approval: { gateId: "sprint-review", decidedBy: "reviewer", effectPreview: preview } });
    rows.set("plan_gate", review.content);
    const publish = () => stage("publish_plan").work({ ...exec, stageId: "publish_plan" });

    approvedContent.sources = sources.filter(source => source.stageId !== "target_gate");
    await expect(gate.gatePreview!(reviewExec)).rejects.toThrow("SPRINT_TARGET_REVIEW_INCOMPLETE");
    const changed = sources.map(source => source.stageId === "target_gate" ? { ...source, outputDigest: "d".repeat(64) } : source);
    approvedContent.sources = changed;
    await expect(gate.gatePreview!(reviewExec)).rejects.toThrow("SPRINT_SOURCE_REVIEW_CHANGED");
    await expect(publish()).rejects.toThrow("SPRINT_SOURCE_REVIEW_CHANGED");
    expect(version?.artifactId).toBe(file.artifactId);

    approvedContent.sources = sources;
    const published = await publish();
    expect(published.content).toMatchObject({
      proposal: { source: { targetReviewDigest: digest }, needsEstimateRequirementIds: ["R2"] },
    });
    const [markdownKey] = (published.content.file as { materializedKeys: string[] }).materializedKeys;
    expect(Buffer.from((await files.store.get(markdownKey!))!).toString("utf8")).toContain("- R2：Work awaiting an estimate");
    expect(version?.artifactId).not.toBe(file.artifactId);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
