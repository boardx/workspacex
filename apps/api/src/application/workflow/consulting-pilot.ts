import { ConsultingPilotScope, type ConsultingPilotReceipt } from "@repo/contracts/workflow-runtime";
import type { ConsultingVerification } from "./consulting-verification";
import { WorkflowUseCaseError } from "./workflow-errors";

export type ConsultingPilotBatchScope = ConsultingPilotScope & {
  orgId: string;
  initiatorId: string;
  approvedBy: string;
  runId: string;
};

export interface ConsultingPilotBatchWriter {
  recover(input: ConsultingPilotBatchScope): Promise<ConsultingPilotReceipt | null>;
  open(input: ConsultingPilotBatchScope & {
    artifactVersionId: string;
    sourceSha256: string;
  }): Promise<ConsultingPilotReceipt | null>;
}

export interface ConsultingPilot {
  eligible(orgId: string, userId: string, scope: ConsultingPilotScope): Promise<boolean>;
  prepare(orgId: string, userId: string, scope: ConsultingPilotScope): Promise<{
    approvedBy: string;
    revision: number;
    sourceSha256: string;
  }>;
  execute(orgId: string, userId: string, scope: ConsultingPilotScope, runId: string, approval: string): Promise<ConsultingPilotReceipt>;
}

export function parseConsultingPilotScope(raw: unknown): ConsultingPilotScope {
  const parsed = ConsultingPilotScope.safeParse(raw);
  if (!parsed.success) throw new WorkflowUseCaseError("trigger_input_invalid", "isolated pilot requires A16, a queue and a sample limit");
  return parsed.data;
}

export function buildConsultingPilot(verification: ConsultingVerification, batches: ConsultingPilotBatchWriter): ConsultingPilot {
  return {
    async eligible(orgId, userId, scope) {
      const approved = await verification.approvedSource(orgId, userId, scope);
      return approved !== null && approved.approvedBy !== userId;
    },
    async prepare(orgId, userId, scope) {
      const source = await verification.verify(orgId, userId, scope);
      if (source.reviewDecidedBy === userId) throw new Error("CONSULTING_PILOT_REVIEWER_REQUIRED");
      return { approvedBy: source.reviewDecidedBy, revision: source.version, sourceSha256: source.sha256 };
    },
    async execute(orgId, userId, scope, runId, approval) {
      if (!approval || approval === userId) throw new Error("CONSULTING_PILOT_APPROVAL_CHANGED");
      const batchScope = { ...scope, orgId, initiatorId: userId, approvedBy: approval, runId };
      const existing = await batches.recover(batchScope);
      if (existing) return existing;
      const source = await verification.verify(orgId, userId, scope);
      if (approval !== source.reviewDecidedBy) {
        throw new Error("CONSULTING_PILOT_APPROVAL_CHANGED");
      }
      const batch = await batches.open({
        ...batchScope,
        artifactVersionId: source.artifactVersionId, sourceSha256: source.sha256,
      });
      if (!batch) throw new Error("CONSULTING_PILOT_SCOPE_CHANGED_OR_ACTIVE");
      return batch;
    },
  };
}
