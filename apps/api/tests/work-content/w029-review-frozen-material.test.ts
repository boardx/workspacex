import { expect, it, vi } from "vitest";
import {
  problemToPrdGraph, type ProblemToPrdGraphDeps,
} from "../../src/infrastructure/workflow/problem-to-prd-graph";
import type { StageExecution } from "../../src/application/workflow/run-instance";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { prdPublicationParts } from "../../src/application/work-content/prd-publication";

const instanceId = "w029-instance";
const orgId = "synthetic-org";
const initiatorUserId = "member";
const outputs = {
  frame: { problemStatement: "Requesters cannot see the next reviewer.", evidenceRefs: ["evidence-1"], confidence: "low" },
  prioritize: { ranking: [{ id: "REQ-1", priority: "must" }] },
  draft: { title: "Original title", requirements: [{ id: "REQ-1", text: "Original review text" }] },
  revise: { title: "Reviewed title", requirements: [{ id: "REQ-1", text: "Reviewed requirement text" }] },
  kpi: { kpis: [{ name: "Review time", definition: "Elapsed days until review" }] },
};
const sourceStages = Object.keys(outputs);
const pins = [
  { stageId: "frame", stableId: "S064", version: "1.0.0" },
  { stageId: "prioritize", stableId: "S068", version: "1.0.0" },
  { stageId: "draft", stableId: "S067", version: "1.0.0" },
  { stageId: "revise", stableId: "S067", version: "1.0.0" },
  { stageId: "kpi", stableId: "S162", version: "1.0.0" },
];

function setup() {
  const state = new Map<string, unknown>(Object.entries(outputs));
  const find = vi.fn(async (_org: string, _instance: string, stageId: string, attempt: number) => {
    const content = state.get(stageId);
    if (!content) return null;
    return { outputId: `out-${stageId}`, attempt, content: stageId === "prd_gate" ? content : { output: content } };
  });
  const publishArtifact = vi.fn(async () => ({ artifactRef: "artifact" }));
  const execute = vi.fn(async (_lease: unknown, call: { args: Record<string, unknown> },
    effect: (args: Record<string, unknown>) => unknown) => ({ result: await effect(call.args) }));
  const deps = {
    outputs: { find }, instances: { find: async () => ({ instanceId, initiatorUserId, pinnedSkills: pins }) },
    effects: () => ({ execute }), publishArtifact,
  } as unknown as ProblemToPrdGraphDeps;
  const exec = { instanceId, stageId: "prd_gate", lease: { orgId }, approval: null } as StageExecution;
  const graph = problemToPrdGraph(deps);
  const gate = graph.stages.find(stage => stage.stageId === "prd_gate")!;
  const persist = graph.stages.find(stage => stage.stageId === "persist")!;
  return { state, find, publishArtifact, execute, exec, gate, persist };
}

it("binds the preview body and approved digest to the single set of stage outputs", async () => {
  const test = setup();
  const find = test.find.getMockImplementation()!;
  let reviseReads = 0;
  test.find.mockImplementation(async (org, instance, stageId, attempt) => {
    if (stageId === "revise" && ++reviseReads === 2) test.state.set("revise", { ...outputs.revise, title: "Other revision" });
    return find(org, instance, stageId, attempt);
  });

  const review = await test.gate.gatePreview!(test.exec);
  expect(review.payloadPreview.body).toContain("Reviewed title");
  expect(review.payloadPreview.body).not.toContain("Other revision");
  expect(test.find.mock.calls.map(([, , stage]) => stage).sort()).toEqual([...sourceStages].sort());
  const snapshot = review.payloadPreview.contentApproval as { contentHash: string; sources: { stageId: string; outputId: string }[] };
  expect(snapshot.sources).toContainEqual(expect.objectContaining({ stageId: "revise", outputId: "out-revise" }));
  // The changed revision is read on the later gate resume call and must never be approved.
  await expect(test.gate.work({ ...test.exec, approval: { gateId: "gate", decidedBy: "reviewer", effectPreview: review } }))
    .rejects.toThrow("W029_APPROVED_CONTENT_CHANGED");
});

it("publishes only the exact preview body and digest; a changed revision is refused before effects", async () => {
  const test = setup();
  const review = await test.gate.gatePreview!(test.exec);
  const gate = await test.gate.work({ ...test.exec, approval: { gateId: "gate", decidedBy: "reviewer", effectPreview: review } });
  test.state.set("prd_gate", gate.content);
  test.find.mockClear();
  const result = await test.persist.work({ ...test.exec, stageId: "persist" });
  const parts = prdPublicationParts({ instanceId, initiatorUserId, prd: result.content.prd as Parameters<typeof prdPublicationParts>[0]["prd"] });
  expect(parts["content.md"]!.toString()).toBe(review.payloadPreview.body);
  expect(versionContentHash(Object.values(parts).map(computeContentHash)))
    .toBe((review.payloadPreview.contentApproval as { contentHash: string }).contentHash);
  expect(test.find.mock.calls.map(([, , stage]) => stage).sort()).toEqual(["prd_gate", ...sourceStages].sort());
  expect(test.publishArtifact).toHaveBeenCalledTimes(1);

  test.state.set("revise", { ...outputs.revise, title: "Changed after approval" });
  await expect(test.persist.work({ ...test.exec, stageId: "persist" })).rejects.toThrow("W029_APPROVED_CONTENT_CHANGED");
  expect(test.execute).toHaveBeenCalledTimes(1);
  expect(test.publishArtifact).toHaveBeenCalledTimes(1);
});
