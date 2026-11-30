import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const requirement = z.object({ checkId: id, area: z.enum(["public-behavior", "error-handling", "compatibility"]) }).strict();
const receipt = z.object({
  checkId: id,
  revisionSha256: sha,
  receiptSha256: sha,
  outcome: z.enum(["pass", "fail", "not-run"]),
}).strict();
export const CodeReviewEvidenceInput = z.object({
  syntheticOnly: z.literal(true),
  changeId: id,
  revisionSha256: sha,
  requiredChecks: z.array(requirement).min(1).max(30),
  receipts: z.array(receipt).max(30),
}).strict();
export const CodeReviewEvidenceOutput = z.object({
  scope: z.literal("synthetic-functional-code-review-evidence"),
  changeId: id,
  revisionSha256: sha,
  checks: z.array(requirement.extend({
    status: z.enum(["pass", "fail", "not-run", "missing-receipt", "stale-revision"]),
    receipt: receipt.nullable(),
  })).min(1).max(30),
  reviewState: z.enum(["evidence-ready-for-review", "needs-resolution"]),
  humanDecisionRequired: z.literal(true),
}).strict();

const coordinateId = z.string().min(1).max(160);
const sourceRef = z.object({ versionId: coordinateId, sha256: sha }).strict();
export const CodeReviewSourceRequest = z.object({
  compatibility: z.literal("S175-project-functional-review-v1"),
  projectId: coordinateId,
  revision: sourceRef,
  receipts: z.array(sourceRef).max(30),
}).strict();
export const CodeReviewRevisionSource = CodeReviewEvidenceInput.omit({ receipts: true }).extend({
  kind: z.literal("revision"),
});
export const CodeReviewReceiptSource = receipt.omit({ receiptSha256: true }).extend({
  syntheticOnly: z.literal(true), kind: z.literal("receipt"), changeId: id,
});
const source = sourceRef.extend({ artifactId: coordinateId });
const sources = z.object({ projectId: coordinateId, revision: source, receipts: z.array(source).max(30) }).strict();
export const BoundCodeReviewEvidenceInput = CodeReviewEvidenceInput.extend({ sources });
export const BoundCodeReviewEvidenceOutput = CodeReviewEvidenceOutput.extend({ sources });
