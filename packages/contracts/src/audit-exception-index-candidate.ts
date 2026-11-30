import { z } from "zod";
import { AuditEvidenceWithFinanceInput, AuditEvidenceWithFinanceRequest } from "./audit-evidence-candidate";

const area = z.enum(["reconciliation", "model", "document", "financial-scope"]);
const receipt = AuditEvidenceWithFinanceInput.shape.reconciliation;

export const AuditExceptionIndexRequest = AuditEvidenceWithFinanceRequest.extend({
  compatibility: z.literal("W038-audit-evidence-v4"),
});

export const AuditExceptionIndexInput = AuditEvidenceWithFinanceInput;
export const AuditExceptionIndexOutput = z.object({
  projectId: AuditEvidenceWithFinanceInput.shape.projectId,
  status: z.literal("pending-review"),
  financeGate: z.literal("block"),
  items: z.array(z.object({
    area,
    subjectId: z.string().min(1),
    reason: z.enum(["source-mismatch", "source-unknown", "ledger-missing", "statement-missing",
      "formula-mismatch", "formula-unknown", "criterion-not-met", "rule-uncovered"]),
    receipt,
  }).strict()),
}).strict();
