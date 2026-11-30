import { z } from "zod";

const id = z.string().min(1).max(80);
const amount = z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000);
const row = z.object({ key: id, minorUnits: amount.nullable(), evidenceRef: id }).strict();

export const ReconciliationCheckInput = z.object({
  syntheticOnly: z.literal(true), currency: z.enum(["CNY", "USD"]),
  ledger: z.array(row).max(100), statement: z.array(row).max(100),
}).strict();
export const ReconciliationCheckOutput = z.object({
  scope: z.literal("exact-key-reconciliation"), currency: ReconciliationCheckInput.shape.currency,
  rows: z.array(z.object({
    key: id, status: z.enum(["matched", "mismatch", "unknown", "missing-ledger", "missing-statement"]),
    deltaMinorUnits: z.number().int().nullable(), ledgerEvidence: id.nullable(), statementEvidence: id.nullable(),
  }).strict()),
  requiresReview: z.literal(true),
}).strict();

export const ModelSumAuditInput = z.object({
  syntheticOnly: z.literal(true),
  inputs: z.array(z.object({ cellId: id, value: amount.nullable(), evidenceRef: id }).strict()).max(100),
  checks: z.array(z.object({ cellId: id, terms: z.array(id).min(1).max(20), reported: amount.nullable(), evidenceRef: id }).strict()).min(1).max(50),
}).strict();
export const ModelSumAuditOutput = z.object({
  scope: z.literal("linear-sum-audit"),
  checks: z.array(z.object({
    cellId: id, status: z.enum(["match", "formula-mismatch", "unknown"]),
    expected: z.number().int().nullable(), reported: amount.nullable(),
    formulaEvidence: id, inputEvidence: z.array(id), unknownTerms: z.array(id),
  }).strict()),
  requiresReview: z.literal(true),
}).strict();

const auditLocator = z.object({ versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const auditSource = auditLocator.extend({ artifactId: id });
const auditRequest = z.object({ projectId: id }).strict();
export const ReconciliationSourceRequest = auditRequest.extend({
  compatibility: z.literal("S083-project-reconciliation-v1"), ledger: auditLocator, statement: auditLocator,
});
export const ModelAuditSourceRequest = auditRequest.extend({
  compatibility: z.literal("S090-project-model-audit-v1"), model: auditLocator,
});
export const ReconciliationSourceFile = z.object({
  syntheticOnly: z.literal(true), currency: ReconciliationCheckInput.shape.currency, rows: ReconciliationCheckInput.shape.ledger,
}).strict();
const reconciliationSources = auditRequest.extend({ ledger: auditSource, statement: auditSource });
const modelSources = auditRequest.extend({ model: auditSource });
export const BoundReconciliationInput = ReconciliationCheckInput.extend({ sources: reconciliationSources });
export const BoundReconciliationOutput = ReconciliationCheckOutput.extend({ sources: reconciliationSources });
export const BoundModelAuditInput = ModelSumAuditInput.extend({ sources: modelSources });
export const BoundModelAuditOutput = ModelSumAuditOutput.extend({ sources: modelSources });
