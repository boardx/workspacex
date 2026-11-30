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
  { stageId: "map", stableId: "S065", version: "1.0.0" },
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
    return { outputId: `out-${stageId}`, attempt, content: stageId.endsWith("_gate") ? content : { output: content } };
  });
  const publishArtifact = vi.fn(async () => ({ artifactRef: "artifact" }));
  const execute = vi.fn(async (_lease: unknown, call: { args: Record<string, unknown> },
    effect: (args: Record<string, unknown>) => unknown) => ({ result: await effect(call.args) }));
  const runSkill = vi.fn(async () => ({ preview: true }));
  const deps = {
    skills: { run: runSkill },
    outputs: { find }, instances: { find: async () => ({ instanceId, initiatorUserId, pinnedSkills: pins }) },
    effects: () => ({ execute }), publishArtifact,
  } as unknown as ProblemToPrdGraphDeps;
  const exec = { instanceId, stageId: "prd_gate", lease: { orgId }, approval: null, pinnedSkills: pins, input: {} } as StageExecution;
  const graph = problemToPrdGraph(deps);
  const gate = graph.stages.find(stage => stage.stageId === "prd_gate")!;
  const persist = graph.stages.find(stage => stage.stageId === "persist")!;
  return { state, find, publishArtifact, execute, exec, gate, persist, graph, runSkill };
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
  expect(test.find.mock.calls.map(([, , stage]) => stage).sort()).toEqual(["target_gate", ...sourceStages].sort());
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
  expect(test.find.mock.calls.map(([, , stage]) => stage).sort()).toEqual(["prd_gate", "target_gate", ...sourceStages].sort());
  expect(test.publishArtifact).toHaveBeenCalledTimes(1);

  test.state.set("revise", { ...outputs.revise, title: "Changed after approval" });
  await expect(test.persist.work({ ...test.exec, stageId: "persist" })).rejects.toThrow("W029_APPROVED_CONTENT_CHANGED");
  expect(test.execute).toHaveBeenCalledTimes(1);
  expect(test.publishArtifact).toHaveBeenCalledTimes(1);
});

it.each([
  ["frame_gate", ["frame"]],
  ["target_gate", ["map"]],
  ["solution_gate", ["solutions_fill", "prioritize"]],
] as const)("binds %s to the exact stored stage material and recorded actor", async (stageId, sources) => {
  const test = setup();
  test.state.set("map", { candidate: "review-only" });
  test.state.set("solutions_fill", { candidate: "solution-review-only" });
  const stage = test.graph.stages.find(item => item.stageId === stageId)!;
  const exec = { ...test.exec, stageId };
  expect(stage.bindGatePreview).toBe(true);

  const review = await stage.gatePreview!(exec);
  expect(review.payloadPreview.reviewedStages).toMatchObject({ instanceId, gateStage: stageId,
    sources: sources.map(source => ({ stageId: source, outputId: `out-${source}`, outputDigest: expect.stringMatching(/^[a-f0-9]{64}$/u) })),
  });
  const approval = { gateId: "user-gate", decidedBy: "reviewer", effectPreview: review };
  const receipt = await stage.work({ ...exec, approval });
  expect(receipt.content).toMatchObject({ approvedStageReview: review.payloadPreview.reviewedStages,
    approval: { gateId: "user-gate", decidedBy: "reviewer" } });
  expect(receipt.content).not.toHaveProperty("selectedOption");
  test.state.set(sources[0], { modified: true });
  await expect(stage.work({ ...exec, approval })).rejects.toThrow("W029_APPROVED_STAGE_CHANGED");
  await expect(stage.work(exec)).rejects.toThrow("W029_STAGE_APPROVAL_UNAVAILABLE");
});

it("holds downstream Skill execution when the frame changes after its approved stage receipt", async () => {
  const test = setup();
  const stage = test.graph.stages.find(item => item.stageId === "frame_gate")!;
  const frameExec = { ...test.exec, stageId: "frame_gate" };
  const review = await stage.gatePreview!(frameExec);
  const receipt = await stage.work({ ...frameExec, approval: { gateId: "g1", decidedBy: "reviewer", effectPreview: review } });
  test.state.set("frame_gate", receipt.content);
  const map = test.graph.stages.find(item => item.stageId === "map")!;
  await map.work({ ...test.exec, stageId: "map" });
  expect(test.runSkill).toHaveBeenCalledTimes(1);
  test.runSkill.mockClear();
  test.state.set("frame", { ...outputs.frame, problemStatement: "Different after approval" });
  await expect(map.work({ ...test.exec, stageId: "map" })).rejects.toThrow("W029_APPROVED_STAGE_CHANGED");
  expect(test.runSkill).not.toHaveBeenCalled();
});

const proposedMap = {
  mapId: "discovery-map", version: 2, root: { status: "anchored" },
  decision: { status: "proposed", proposedTarget: "handoff" },
  opportunities: [
    { oppId: "handoff", statement: "Reduce handoff delays", grounding: { kind: "evidence", findingIds: ["F1"] } },
    { oppId: "intake", statement: "Clarify intake" },
  ],
};

it("carries the concrete proposed opportunity reviewed at G2 into the next Skill", async () => {
  const test = setup();
  test.state.set("map", proposedMap);
  const exec = { ...test.exec, stageId: "target_gate" };
  const gate = test.graph.stages.find(stage => stage.stageId === exec.stageId)!;
  const preview = await gate.gatePreview!(exec);
  expect(preview.summary).toContain("Reduce handoff delays");
  const acceptedTarget = {
    mapId: "discovery-map", mapVersion: 2, opportunityId: "handoff", statement: "Reduce handoff delays",
  };
  expect(preview.payloadPreview.reviewedStages).toMatchObject({ proposedTarget: acceptedTarget });
  const receipt = await gate.work({ ...exec, approval: { gateId: "g2", decidedBy: "reviewer", effectPreview: preview } });
  expect(receipt.content.acceptedTarget).toEqual(acceptedTarget);
  const solutions = test.graph.stages.find(stage => stage.stageId === "solutions_fill")!;
  const nextExec = {
    ...exec, stageId: "solutions_fill",
    pinnedSkills: [...pins, { stageId: "solutions_fill", stableId: "S065", version: "1.0.0" }],
  } as StageExecution;
  test.state.set("target_gate", receipt.content);
  await solutions.work(nextExec);
  expect(test.runSkill).toHaveBeenCalledWith(expect.objectContaining({ prior: expect.objectContaining({ acceptedTarget }) }));

  test.runSkill.mockClear();
  test.state.set("target_gate", { ...receipt.content, acceptedTarget: { ...acceptedTarget, opportunityId: "intake" } });
  await expect(solutions.work(nextExec)).rejects.toThrow("W029_APPROVED_STAGE_CHANGED");
  expect(test.runSkill).not.toHaveBeenCalled();
});

it.each([
  { ...proposedMap, decision: { status: "needs-choice", frontier: ["handoff", "intake"] } },
  { ...proposedMap, opportunities: [...proposedMap.opportunities, proposedMap.opportunities[0]] },
  { ...proposedMap, opportunities: [{ ...proposedMap.opportunities[0], retired: {} }] },
  { ...proposedMap, opportunities: [{ ...proposedMap.opportunities[0], grounding: { kind: "assumption" } }] },
])("does not turn an unresolved or unavailable opportunity into an accepted target", async map => {
  const test = setup();
  test.state.set("map", map);
  const exec = { ...test.exec, stageId: "target_gate" };
  const gate = test.graph.stages.find(stage => stage.stageId === exec.stageId)!;
  const preview = await gate.gatePreview!(exec);
  expect(preview.payloadPreview.reviewedStages).not.toHaveProperty("proposedTarget");
  const receipt = await gate.work({ ...exec, approval: { gateId: "g2", decidedBy: "reviewer", effectPreview: preview } });
  expect(receipt.content).not.toHaveProperty("acceptedTarget");
});

it("binds a human-selected frontier target to the exact reviewed map and actor", async () => {
  const test = setup();
  const map = {
    ...proposedMap,
    decision: { status: "needs-choice", proposedTarget: null },
    comparisons: [{ frontier: ["handoff", "intake", "retired"] }],
    opportunities: [...proposedMap.opportunities,
      { oppId: "retired", statement: "Retired", retired: {} },
      { oppId: "off-frontier", statement: "Other" }],
  };
  test.state.set("map", map);
  const exec = { ...test.exec, stageId: "target_gate" };
  const gate = test.graph.stages.find(stage => stage.stageId === exec.stageId)!;
  const preview = await gate.gatePreview!(exec);
  expect(preview.payloadPreview.frontierChoices).toEqual([
    { opportunityId: "handoff", statement: "Reduce handoff delays" },
    { opportunityId: "intake", statement: "Clarify intake" },
  ]);
  const approval = { gateId: "g2", decidedBy: "reviewer", effectPreview: preview };
  await expect(gate.work({ ...exec, approval })).rejects.toThrow("W029_STAGE_APPROVAL_UNAVAILABLE");
  await expect(gate.work({ ...exec, approval: { ...approval, selectedOpportunityId: "off-frontier" } }))
    .rejects.toThrow("W029_STAGE_APPROVAL_UNAVAILABLE");
  const selected = { ...approval, selectedOpportunityId: "intake" };
  const receipt = await gate.work({ ...exec, approval: selected });
  expect(receipt.content).toMatchObject({
    acceptedTarget: { mapId: "discovery-map", mapVersion: 2, opportunityId: "intake" },
    approval: { decidedBy: "reviewer", selectedOpportunityId: "intake" },
  });
  test.state.set("target_gate", receipt.content);
  const solutions = test.graph.stages.find(stage => stage.stageId === "solutions_fill")!;
  const nextExec = {
    ...exec, stageId: "solutions_fill",
    pinnedSkills: [...pins, { stageId: "solutions_fill", stableId: "S065", version: "1.0.0" }],
  } as StageExecution;
  await solutions.work(nextExec);
  expect(test.runSkill).toHaveBeenCalledWith(expect.objectContaining({
    prior: expect.objectContaining({ acceptedTarget: expect.objectContaining({ opportunityId: "intake" }) }),
  }));
  test.state.set("map", { ...map, version: 3 });
  await expect(gate.work({ ...exec, approval: selected })).rejects.toThrow("W029_APPROVED_STAGE_CHANGED");
  await expect(solutions.work(nextExec)).rejects.toThrow("W029_APPROVED_STAGE_CHANGED");
});

it("binds the reviewed target and map into G4 and refuses changed material before publishing", async () => {
  const test = setup();
  test.state.set("map", proposedMap);
  const g2 = test.graph.stages.find(stage => stage.stageId === "target_gate")!;
  const g2Exec = { ...test.exec, stageId: "target_gate" };
  const g2Preview = await g2.gatePreview!(g2Exec);
  const g2Receipt = await g2.work({ ...g2Exec, approval: { gateId: "g2", decidedBy: "g2-reviewer", effectPreview: g2Preview } });
  test.state.set("target_gate", g2Receipt.content);
  const g4Preview = await test.gate.gatePreview!(test.exec);
  expect(g4Preview.payloadPreview.acceptedTarget).toMatchObject({ opportunityId: "handoff", mapVersion: 2 });
  expect(g4Preview.payloadPreview.contentApproval).toMatchObject({ sources: expect.arrayContaining([
    expect.objectContaining({ stageId: "map", outputId: "out-map" }),
    expect.objectContaining({ stageId: "target_gate", outputId: "out-target_gate" }),
  ]) });
  const g4Approval = { gateId: "g4", decidedBy: "g4-reviewer", effectPreview: g4Preview };
  const g4Receipt = await test.gate.work({ ...test.exec, approval: g4Approval });
  test.state.set("prd_gate", g4Receipt.content);
  const persist = { ...test.exec, stageId: "persist" };

  test.state.set("map", { ...proposedMap, version: 3 });
  await expect(test.gate.work({ ...test.exec, approval: g4Approval })).rejects.toThrow("W029_APPROVED_STAGE_CHANGED");
  await expect(test.persist.work(persist)).rejects.toThrow("W029_APPROVED_STAGE_CHANGED");
  test.state.set("map", proposedMap);
  test.state.set("target_gate", { ...g2Receipt.content, approval: { gateId: "g2", decidedBy: "changed-reviewer" } });
  await expect(test.persist.work(persist)).rejects.toThrow("W029_APPROVED_CONTENT_CHANGED");
  expect(test.publishArtifact).not.toHaveBeenCalled();

  test.state.set("target_gate", g2Receipt.content);
  await expect(test.persist.work(persist)).resolves.toMatchObject({ content: { artifactRef: "artifact" } });
  expect(test.publishArtifact).toHaveBeenCalledTimes(1);
});
