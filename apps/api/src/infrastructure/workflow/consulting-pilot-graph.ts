import {
  CONSULTING_PILOT_KEY, CONSULTING_PILOT_STAGE, type WorkflowDefinitionVersionInput,
} from "@repo/contracts/workflow-runtime";
import { parseConsultingPilotScope, type ConsultingPilot } from "../../application/workflow/consulting-pilot";
import { WORKFLOW_ASSIGNED_APPROVER_ROLE } from "../../application/workflow/human-gate-state";
import type { StageExecution } from "../../application/workflow/run-instance";
import type { WorkflowInstanceRepository } from "../../application/workflow/workflow-ports";
import type { LinearWorkflowGraph } from "./workflow-graph-registry";

const graphRef = `${CONSULTING_PILOT_KEY}:1`;

export function consultingPilotDefinition(): WorkflowDefinitionVersionInput {
  return {
    key: CONSULTING_PILOT_KEY,
    version: 1,
    graphRef,
    title: "咨询隔离试点",
    inputSchema: {
      type: "object",
      required: ["projectId", "deliveryCode", "bindingId", "queue", "sampleLimit"],
      properties: {
        projectId: { type: "string" }, deliveryCode: { type: "string" }, bindingId: { type: "string" },
        queue: { type: "string" }, sampleLimit: { type: "integer", minimum: 1, maximum: 100 },
      },
    },
    stages: [{
      stageId: CONSULTING_PILOT_STAGE, title: "审批并开通隔离试点批次", skills: [],
      capabilityCategories: [], sideEffect: "none",
      humanGate: { approverRoles: [WORKFLOW_ASSIGNED_APPROVER_ROLE], approverUserIds: [], allowSelfApproval: false, onDenyStageId: null },
      maxAttempts: 1,
    }],
  };
}

export function consultingPilotGraph(pilot?: ConsultingPilot, instances?: WorkflowInstanceRepository): LinearWorkflowGraph {
  async function context(exec: Pick<StageExecution, "lease" | "instanceId" | "input">) {
    const run = await instances?.find(exec.lease.orgId, exec.instanceId);
    if (!run || !pilot) throw new Error("CONSULTING_PILOT_NOT_CONFIGURED");
    return { run, pilot, scope: parseConsultingPilotScope(exec.input) };
  }
  return { graphRef, stages: [{
    stageId: CONSULTING_PILOT_STAGE,
    gateSetup: async exec => {
      const { run, pilot: service, scope } = await context(exec);
      const source = await service.prepare(run.orgId, run.initiatorUserId, scope);
      return {
        assignedUserId: source.approvedBy,
        effectPreview: {
          capabilityCategory: "workflow.gate", targetSystem: "WorkSpaceX",
          summary: "在 WorkSpaceX 开通隔离试点批次",
          payloadPreview: {
            deliverable: scope.deliveryCode, version: source.revision, queue: scope.queue,
            sampleLimit: scope.sampleLimit, sourceSha256: source.sourceSha256,
            environment: "isolated", externalWrite: false,
          },
        },
      };
    },
    work: async exec => {
      const { run, pilot: service, scope } = await context(exec);
      if (!exec.approval) throw new Error("CONSULTING_PILOT_APPROVAL_REQUIRED");
      const receipt = await service.execute(run.orgId, run.initiatorUserId, scope, run.instanceId, exec.approval.decidedBy);
      return { label: "隔离试点开通回执", content: receipt };
    },
  }] };
}
