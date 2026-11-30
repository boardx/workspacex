import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { WorkflowInstanceProjection } from "@repo/contracts/workflow-runtime";
import type { ArtifactRepository, ArtifactVersionRecord } from "../../src/application/artifact/ports";
import { publishPrdArtifact } from "../../src/application/work-content/prd-publication";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import type { StageExecution } from "../../src/application/workflow/run-instance";
import { assemblePrdArtifact, prdStageOutputsFrom } from "../../src/domain/work-content/prd-artifact";
import { FsObjectStore } from "../../src/infrastructure/storage/fs-object-store";
import { controlledSprintGraph } from "../../src/infrastructure/workflow/controlled-sprint-graph";

it.each([false, true])("uses exact W029 selected-target proof through plan publication (carryover=%s)", async withCarryover => {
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
    const fixture = {
      syntheticOnly: true, market: "US", startDate: "2026-11-02", endDate: "2026-11-06", ceremonyHours: 0,
      members: [{ principalId: "synthetic", allocation: 1, ptoDates: [], onCallDates: [], recurringMeetingHoursPerWeek: 0 }],
      mustItems: [], carryover: [{ candidateId: "earlier", tier: "must", remainingPersonDays: 4,
        estimateSource: "carryover-remaining", carryReason: "underestimated", carryCount: 2 }],
    };
    const packagePath = "../../../../skills/starter-packs/work-sprint-capacity/0.2.0.json";
    const pack = JSON.parse(readFileSync(new URL(packagePath, import.meta.url), "utf8"));
    const { preflight } = createRequire(import.meta.url)("../../../../skills/work-sprint-carryover-candidate/sprint-planning/scripts/capacity.cjs");
    const trialOutput = Buffer.from(JSON.stringify(preflight(fixture)));
    const carryoverReceipt = { trialRunId: "carryover-trial", versionId: "s070-installed",
      expectedSha256: createHash("sha256").update(trialOutput).digest("hex") };
    const fixtureBytes = Buffer.from(JSON.stringify(fixture));
    const fixtureRef = { versionId: "fixture-v1", artifactId: "fixture", sha256: versionContentHash([computeContentHash(fixtureBytes)]) };
    const readCurrent = vi.fn(async () => ({
      metadata: { versionId: fixtureRef.versionId, artifactId: fixtureRef.artifactId,
        contentHash: fixtureRef.sha256, sizeBytes: fixtureBytes.length },
      bytes: fixtureBytes,
    }));
    const carryoverPressure = {
      policy: { resolveProject: async () => "project" },
      trials: { findForActor: async () => ({
        id: carryoverReceipt.trialRunId, actorId: initiatorUserId, versionId: carryoverReceipt.versionId, status: "succeeded",
        sampleInput: JSON.stringify({ compatibility: "S070-project-carryover-capacity-v1", source: fixtureRef }),
        artifacts: [{ name: "sprint-carryover-source-draft.json", sizeBytes: trialOutput.length,
          objectKey: "skill-trial-runs/carryover-trial/sprint-carryover-source-draft.json", mime: "application/octet-stream" }],
      }) },
      runs: { readPinnedSkills: async () => [{
        stableName: "sprint-planning", versionId: carryoverReceipt.versionId,
        package: { versionId: carryoverReceipt.versionId, files: pack.skills[0].files },
      }] },
      sources: { readCurrentBytes: readCurrent },
      objects: { get: async () => trialOutput },
    };
    const deps = {
      files,
      ...(withCarryover ? { carryoverPressure } : {}),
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
      input: { sourceInstanceId, reference, ...(withCarryover ? { carryoverReceipt } : {}), projectId: "project", syntheticOnly: true, goal: "Plan",
        start: "2026-11-02", end: "2026-11-06", capacityHours: 20,
        items: [{ id: "item", requirementId: "R1", estimateHours: 6 }, { id: "unestimated", requirementId: "R2", estimateHours: null }] },
    } as unknown as StageExecution;

    if (!withCarryover) {
      await expect(stage("intake").work({ ...exec, stageId: "intake", input: { ...(exec.input as object), carryoverReceipt } }))
        .rejects.toThrow("SPRINT_CARRYOVER_RECEIPT_UNAVAILABLE");
    }
    if (withCarryover) {
      await expect(stage("intake").work({ ...exec, stageId: "intake", input: { ...(exec.input as object), end: "2026-11-07" } }))
        .rejects.toThrow("SPRINT_CARRYOVER_RECEIPT_UNAVAILABLE");
    }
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
    if (withCarryover) expect(plan.content.proposal).toMatchObject({
      totalHours: 6,
      carryoverPressure: { basis: "SYNTHETIC_CARRYOVER_ONLY", remainingPersonDays: 4, committedLoadLimitPersonDays: 3 },
    });
    else expect(plan.content.proposal).not.toHaveProperty("carryoverPressure");
    rows.set("planning", plan.content);

    const reviewExec = { ...exec, stageId: "plan_gate" };
    const gate = stage("plan_gate");
    const preview = await gate.gatePreview!(reviewExec);
    expect(preview.payloadPreview.body).toContain("- R2：Work awaiting an estimate");
    if (withCarryover) expect(preview.payloadPreview.body).toContain("仅结转已超上限");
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
    if (withCarryover) {
      readCurrent.mockRejectedValueOnce(Error("source became stale"));
      await expect(publish()).rejects.toThrow("SPRINT_CARRYOVER_RECEIPT_UNAVAILABLE");
      expect(version?.artifactId).toBe(file.artifactId);
    }
    const published = await publish();
    expect(published.content).toMatchObject({
      proposal: { source: { targetReviewDigest: digest }, needsEstimateRequirementIds: ["R2"] },
    });
    const [markdownKey] = (published.content.file as { materializedKeys: string[] }).materializedKeys;
    const saved = Buffer.from((await files.store.get(markdownKey!))!).toString("utf8");
    expect(saved).toContain("- R2：Work awaiting an estimate");
    if (withCarryover) expect(saved).toContain("仅结转已超上限");
    expect(version?.artifactId).not.toBe(file.artifactId);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
