import { expect, it, vi } from "vitest";
import { approveGate } from "../../src/application/workflow/gate-commands";
import type { InstanceCommandDeps } from "../../src/application/workflow/instance-commands";

function setup({ key = "problem-to-prd", userId = "reviewer" } = {}) {
  const stageId = "target_gate";
  const gateId = "target-review-1";
  const instance = { workflowKey: key, definitionVersion: 1, initiatorUserId: "author",
    stateVersion: 2, status: "awaiting_gate_decision" };
  const baseEvent = { stageId, createdAt: "2026-11-30T00:00:00Z" };
  const events = [{ ...baseEvent, type: "gate_opened", data: { gateId, effectPreview: {
    capabilityCategory: "workflow.gate", targetSystem: "workflow", summary: "Pick a target",
    payloadPreview: { frontierChoices: [{ opportunityId: "O1", statement: "Review intake" }] },
  } } }];
  const append = vi.fn(async (_org, _instance, event) => {
    events.push({ ...baseEvent, ...event });
    Object.assign(instance, { stateVersion: 3, status: "running" });
    return { ok: true, stateVersion: 3, status: "running" };
  });
  const finalize = vi.fn(async (_key, receipt) => receipt.stableResponse);
  const deps = {
    access: { orgRoleOf: async () => "member" },
    events: { append, loadSnapshot: async () => ({ instance, events }) },
    definitions: { findVersion: async () => ({ key, stages: [
      { stageId, humanGate: { approverUserIds: ["reviewer"], approverRoles: [], allowSelfApproval: false } },
    ] }) },
    receipts: { begin: async () => ({ kind: "begun" }), finalize },
    leases: { acquire: async () => null },
  } as unknown as InstanceCommandDeps;
  const approve = (selectedOpportunityId?: string) => approveGate(deps, {
    orgId: "org", userId, instanceId: "run", gateId,
    body: { expectedStateVersion: 2, requestId: "op-review-123", selectedOpportunityId },
  });
  return { append, finalize, approve };
}

it("persists the selected option in the normal CAS decision and projects it", async () => {
  const test = setup();
  const reply = await test.approve("O1");
  expect(test.append).toHaveBeenCalledWith("org", "run", expect.objectContaining({
    type: "gate_decided",
    data: expect.objectContaining({ gateId: "target-review-1", selectedOpportunityId: "O1", decidedBy: "reviewer" }),
  }), expect.objectContaining({ expectedStateVersion: 2 }));
  expect(reply.gate).toMatchObject({ decision: "approved", selectedOpportunityId: "O1", decidedBy: "reviewer" });
});

it.each([
  [{}, undefined, "w029_frontier_choice_invalid"],
  [{}, "O2", "w029_frontier_choice_invalid"],
  [{ key: "unrelated" }, "O1", "w029_frontier_choice_invalid"],
  [{ userId: "other" }, "O1", "not_designated_approver"],
] as const)("rejects invalid selections or ineligible actors before the decision", async (options, choice, code) => {
  const test = setup(options);
  await expect(test.approve(choice)).rejects.toMatchObject({ code });
  expect(test.append).not.toHaveBeenCalled();
  expect(test.finalize).toHaveBeenCalledTimes(1);
});
