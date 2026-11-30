import { z } from "zod";
import { BoundModelAuditOutput, BoundReconciliationOutput } from "./audit-checks-candidate";
import { FinanceLedgerOutput } from "./data-validation-finance";
import { BoundDocumentReviewOutput } from "./document-review-candidate";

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

export const AuditEvidenceWithDocumentRequest = AuditEvidenceRequest.extend({
  compatibility: z.literal("W038-audit-evidence-v2"),
  documentReview: receipt,
});
export const AuditEvidenceWithDocumentInput = AuditEvidenceInput.extend({
  documentReview: receipt,
  documentReviewDraft: BoundDocumentReviewOutput,
});
export const AuditEvidenceWithDocumentOutput = AuditEvidenceWithDocumentInput.extend({
  status: z.literal("pending-review"),
  missingChecks: z.tuple([z.literal("S158")]),
});

export const AuditEvidenceWithFinanceRequest = AuditEvidenceWithDocumentRequest.extend({
  compatibility: z.literal("W038-audit-evidence-v3"),
  financeLedger: receipt,
});
export const AuditEvidenceWithFinanceInput = AuditEvidenceWithDocumentInput.extend({
  financeLedger: receipt,
  financeLedgerDraft: FinanceLedgerOutput,
});
export const AuditEvidenceWithFinanceOutput = AuditEvidenceWithFinanceInput.extend({
  status: z.literal("pending-review"),
  receiptCoverage: z.literal("four-scoped-drafts"),
  financeGate: z.literal("block"),
});
