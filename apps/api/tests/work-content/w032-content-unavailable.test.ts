import { expect, it, vi } from "vitest";
import { runInstance, type RunInstanceDeps, type StageExecution } from "../../src/application/workflow/run-instance";
import { PRODUCT_LINE_WORKFLOWS, toRuntimeDefinition } from "../../src/domain/work-content/product-workflow-definitions";
import { productWorkflowGraphs } from "../../src/infrastructure/workflow/product-workflow-graphs";

it("does not solicit W032 approval or mark roadmap stages successful without real adapters", async () => {
  const graph = productWorkflowGraphs().find(item => item.graphRef === "roadmap-review:1")!;
  expect(graph.stages).toHaveLength(12);
  const refusal = { code: "WORKFLOW_CONTENT_EXECUTOR_NOT_CONFIGURED", workflowId: "W032" };
  const lease = { orgId: "synthetic", instanceId: "synthetic", holder: "synthetic-worker", epoch: 1 };
  for (const stage of graph.stages) {
    const context = { instanceId: lease.instanceId, stageId: stage.stageId, attempt: 1, lease, approval: null,
      input: {}, pinnedSkills: [{ stageId: stage.stageId, stableId: "S069", version: "1.0.1" }] } satisfies StageExecution;
    await expect(stage.work(context)).rejects.toMatchObject(refusal);
    if (stage.stageId === "scope") {
      expect(stage.bindGatePreview).toBe(true);
      await expect(stage.gatePreview!(context)).rejects.toMatchObject(refusal);
    }
  }
});


it("records content_not_configured at scope without opening a gate or writing outputs", async () => {
  const definition = toRuntimeDefinition(PRODUCT_LINE_WORKFLOWS.find(item => item.workflowId === "W032")!);
  const graph = productWorkflowGraphs().find(item => item.graphRef === definition.graphRef)!;
  const instance = { id: "w032-run", workflowKey: definition.key, definitionVersion: definition.version,
    graphRef: definition.graphRef, status: "running", pinnedSkills: [] };
  const appended: { type: string; stageId: string | null; data: Record<string, unknown> }[] = [];
  const save = vi.fn();
  const release = vi.fn(async () => {});
  const scope = graph.stages[0]!;
  const deps = {
    definitions: { findVersion: async () => definition },
    instances: { find: async () => instance },
    events: {
      listAfter: async () => [],
      append: async (_org: string, _instance: string, event: typeof appended[number]) => {
        appended.push(event);
        if (event.type === "status_changed") instance.status = String(event.data.status);
        return { ok: true };
      },
    },
    driver: { run: async ({ stage }: Parameters<RunInstanceDeps["driver"]["run"]>[0]) => {
      await stage(scope.stageId, scope.work, { gatePreview: scope.gatePreview, bindGatePreview: scope.bindGatePreview });
      return "completed";
    } },
    leases: { assertLease: async () => {}, release },
    outputs: { put: save },
  } as unknown as RunInstanceDeps;
  await expect(runInstance(deps, { orgId: "synthetic", instanceId: instance.id, holder: "worker", epoch: 1 }))
    .resolves.toBe("failed");
  expect(appended.map(item => item.type)).toEqual(["stage_failed", "status_changed"]);
  expect(appended[0]).toMatchObject({ stageId: "scope", data: { failureKind: "content_not_configured" } });
  expect(save).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledTimes(1);
});
