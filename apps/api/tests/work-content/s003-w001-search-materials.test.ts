import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { S003_NATIVE_SEARCH_DIGEST } from "../../src/application/research/prepare-s003-research-materials";
import type { StageExecution } from "../../src/application/workflow/run-instance";
import type { PinnedWorkflowInstance } from "../../src/application/workflow/workflow-ports";
import { toOrgId } from "../../src/domain/org-id";
import { W001 } from "../../src/domain/work-content/definitions/W001";
import { researchToBriefGraph, type ResearchToBriefGraphDeps } from "../../src/infrastructure/workflow/research-to-brief-graph";

const actor = { orgId: toOrgId("synthetic-org"), userId: "member", threadId: "trusted-thread", projectId: "trusted-project" };
const question = "Were synthetic queue wait times recorded?";
const observedAt = "2026-11-30T09:00:00.000Z";
const text = "Queue wait time was recorded in this fictional snapshot.";
const versionId = "artifact-v1@sha256:" + createHash("sha256").update(text).digest("hex");
const hit = {
  hitId: "match", sourceId: "segment:seg", versionId, citationAnchor: "page:2", accessibleAt: observedAt,
  relation: "supports", excerpt: "Queue wait time was recorded",
};
const ledger = {
  question, queryType: "status", queryTypeInferred: false,
  scopeDeclared: { scopes: ["organization-index"], projectIds: [actor.projectId], declaredAt: observedAt },
  items: [{ itemId: "item", claimToVerify: "Do not trust the proposed support label", queriesRun: [], status: "answered",
    hits: [hit, { ...hit, hitId: "unavailable", sourceId: "segment:unavailable", excerpt: "Unverified private text" }] }],
  coverageGaps: [], injectionFlags: [],
};
const readResult = {
  sourceId: hit.sourceId, sourceVersion: versionId, content: text, accessibleAt: observedAt, truncated: false, contentKind: "indexed-segment",
  citationAnchor: { kind: "indexed-segment", projectId: actor.projectId, artifactId: "artifact", artifactVersionId: "artifact-v1",
    segmentId: "seg", anchor: { kind: "page", locator: "2" } },
};

function fixture({ configured = true, frozen = "1.0.1" } = {}) {
  const pins = [{ stageId: "search", stableId: "S003", version: "1.0.1" }, { stageId: "synthesize", stableId: "S063", version: "1.0.0" }];
  const instance: PinnedWorkflowInstance = {
    instanceId: "instance", orgId: actor.orgId, workflowKey: W001.key, definitionVersion: 1, graphRef: "research-to-brief:1",
    pinnedSkills: [{ ...pins[0]!, version: frozen }, pins[1]!], agentId: "d002", agentVersionId: "agent-v1",
    initiatorUserId: actor.userId, triggerKind: "manual", status: "running", stateVersion: 1,
  };
  const read = vi.fn(async (_actor, input) => {
    if (input.sourceId !== hit.sourceId) throw new Error("not readable");
    return readResult;
  }) as unknown as NonNullable<ResearchToBriefGraphDeps["scopedSearch"]>["knowledge"]["read"];
  const execute = vi.fn(async () => ({ actor, subjectVersionDigest: S003_NATIVE_SEARCH_DIGEST, ledger }));
  const outputs = new Map([["scope", { question }]]);
  const run = vi.fn(async () => ({ claims: [] }));
  const deps: ResearchToBriefGraphDeps = {
    skills: { run }, instances: { find: async () => instance, create: vi.fn() },
    outputs: { put: vi.fn(), find: async (_orgId, _instanceId, stageId, attempt) => {
      const output = outputs.get(stageId);
      return output ? { stageId, label: stageId, attempt, outputId: stageId, content: { output } } : null;
    } },
    scopedSearch: configured ? { knowledge: { read }, execute } : undefined,
  };
  const graph = researchToBriefGraph(deps);
  const exec = (stageId: string) => graph.stages.find(stage => stage.stageId === stageId)!.work({
    instanceId: instance.instanceId, stageId, attempt: 1, approval: null,
    input: { question, projectId: "caller-project", userId: "caller-user" },
    lease: { orgId: instance.orgId, instanceId: instance.instanceId, holder: "host", epoch: 1 },
    pinnedSkills: pins,
  } satisfies StageExecution);
  return { execute, read, run, exec, outputs };
}

it("hands only reread facts into the existing synthesis stage under the trusted actor", async () => {
  const test = fixture();
  const result = await test.exec("search");
  expect(test.run).not.toHaveBeenCalled();
  expect(test.execute).toHaveBeenCalledWith({
    orgId: actor.orgId, initiatorUserId: actor.userId, instanceId: "instance", agentVersionId: "agent-v1",
    question, skillVersion: "1.0.1", subjectVersionDigest: S003_NATIVE_SEARCH_DIGEST,
  });
  expect(test.read).toHaveBeenCalledWith(actor, { sourceId: hit.sourceId, versionId, projectId: actor.projectId });
  const search = result.content.output as { question: string };
  expect(search).toMatchObject({ materials: [{ text: hit.excerpt, versionId }], unavailableHitCount: 1, semanticSupportVerified: false });
  expect(JSON.stringify(search)).not.toMatch(/proposed support label|Unverified private text/);
  test.outputs.set("search", search);
  await test.exec("synthesize");
  expect(test.run).toHaveBeenCalledWith(expect.objectContaining({ prior: expect.objectContaining({ search }) }));
});

it.each([{ configured: false }, { frozen: "1.0.0" }])("rejects a disconnected or unfrozen exact stage", async options => {
  const test = fixture(options);
  await expect(test.exec("search")).rejects.toThrow("exact_project_search_not_configured");
  expect(test.execute).not.toHaveBeenCalled();
  expect(test.run).not.toHaveBeenCalled();
});

it("does not turn a mismatched version, actor or question into authorized reads", async () => {
  for (const change of [
    { subjectVersionDigest: "sha256:other" },
    { actor: { ...actor, userId: "wrong" } },
    { actor: { ...actor, projectId: "wrong" } },
    { ledger: { ...ledger, question: "Different question" } },
  ]) {
    const test = fixture();
    test.execute.mockResolvedValueOnce({ actor, subjectVersionDigest: S003_NATIVE_SEARCH_DIGEST, ledger, ...change });
    await expect(test.exec("search")).rejects.toThrow("exact_project_search_unavailable");
    expect(test.read).not.toHaveBeenCalled();
  }
});
