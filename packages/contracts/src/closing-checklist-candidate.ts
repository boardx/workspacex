import { z } from "zod";

const id = z.string().min(1).max(100);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.object({ sourceId: id, versionId: id, sha256: digest, anchor: id }).strict();
const scope = z.object({
  projectId: id, handoffRef: id, intent: z.literal("review-synthetic-closing-documents"),
}).strict();
const phase = z.enum(["records", "handoff"]);
const requirement = z.object({
  itemId: id, phase, ownerRef: id.nullable(), required: z.boolean(),
  recordKind: z.enum(["document-copy", "record-index", "review-note"]), expected: source,
}).strict();
const receipt = z.object({
  receiptId: id, itemId: id, projectId: id, handoffRef: id,
  kind: requirement.shape.recordKind,
  status: z.enum(["readable-in-fixture", "pending-review"]),
  evidence: source,
}).strict();
export const ClosingChecklistCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, checklistSource: source,
  requirements: z.array(requirement).min(1).max(40),
  receipts: z.array(receipt).max(60),
}).strict();

export const ClosingChecklistCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  scope,
  checklistSource: source,
  phases: z.array(z.object({
    phase,
    status: z.enum(["ready-for-document-review", "required-evidence-held", "prior-phase-held"]),
    items: z.array(requirement.extend({
      status: z.enum(["exact-record-present", "exact-record-missing", "conflicting-exact-records", "pending-review", "owner-unknown"]),
      matchingReceipts: z.array(receipt).max(60),
      staleOrMismatchedReceiptIds: z.array(id).max(60),
    })).min(1).max(40),
  }).strict()).min(1).max(2),
  validation: z.literal("compared-records-against-the-versioned-checklist"),
  assumptions: z.tuple([z.literal("synthetic-document-evidence-only")]),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("no-transaction-clearance")]),
  recommendation: z.literal("review-document-evidence-and-dependencies"),
  humanReviewRequired: z.literal(true),
}).strict();
