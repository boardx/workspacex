import { z } from "zod";
import { BoundModelAuditOutput, BoundReconciliationOutput } from "./audit-checks-candidate";

const id = z.string().min(1).max(80);
const receipt = z.object({ trialRunId: id, versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
export const AuditEvidenceRequest = z.object({
  compatibility: z.literal("W038-audit-evidence-v1"), projectId: id, reconciliation: receipt, modelAudit: receipt,
}).strict();
export const AuditEvidenceInput = AuditEvidenceRequest.omit({ compatibility: true }).extend({
  reconciliationDraft: BoundReconciliationOutput, modelAuditDraft: BoundModelAuditOutput,
});
export const AuditEvidenceOutput = AuditEvidenceInput.extend({
  status: z.literal("pending-review"),
  missingChecks: z.tuple([z.literal("S158"), z.literal("S014")]),
});
