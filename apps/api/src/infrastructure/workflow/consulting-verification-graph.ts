import { CONSULTING_VERIFICATION_KEY, CONSULTING_VERIFICATION_STAGE, type WorkflowDefinitionVersionInput } from "@repo/contracts/workflow-runtime";
import type { WorkflowInstanceRepository } from "../../application/workflow/workflow-ports";
import {
  consultingVerificationScope, type ConsultingVerification,
} from "../../application/workflow/consulting-verification";
import type { LinearWorkflowGraph } from "./workflow-graph-registry";

const graphRef = `${CONSULTING_VERIFICATION_KEY}:1`;

export function consultingVerificationDefinition(): WorkflowDefinitionVersionInput {
  return {
    key: CONSULTING_VERIFICATION_KEY,
    version: 1,
    graphRef,
    title: "咨询固定版成果核验",
    inputSchema: {
      type: "object",
      required: ["projectId", "deliveryCode", "bindingId"],
      properties: { projectId: { type: "string" }, deliveryCode: { type: "string" }, bindingId: { type: "string" } },
    },
    stages: [{
      stageId: CONSULTING_VERIFICATION_STAGE,
      title: "核验已确认原件",
      skills: [], capabilityCategories: [], sideEffect: "none", humanGate: null, maxAttempts: 1,
    }],
  };
}

export function consultingVerificationGraph(
  verification?: ConsultingVerification,
  instances?: WorkflowInstanceRepository,
): LinearWorkflowGraph {
  return { graphRef, stages: [{
    stageId: CONSULTING_VERIFICATION_STAGE,
    work: async exec => {
      const instance = await instances?.find(exec.lease.orgId, exec.instanceId);
      if (!instance || !verification) throw new Error("CONSULTING_VERIFICATION_NOT_CONFIGURED");
      return {
        label: "固定版核验回执",
        content: await verification.verify(instance.orgId, instance.initiatorUserId, consultingVerificationScope(exec.input)),
      };
    },
  }] };
}
