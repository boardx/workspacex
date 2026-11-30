import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({ documentId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const material = z.enum(["review-instructions", "handoff-procedure", "reviewer-checklist"]);
const expected = z.object({ material, source, required: z.boolean() }).strict();
const inspection = z.object({
  packetId: id, material, source, inspection: z.enum(["readable", "unreadable"]),
}).strict();
export const ResumeScreeningCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  packetId: id,
  expected: z.array(expected).min(1).max(3),
  inspections: z.array(inspection).max(20),
}).strict();
export const ResumeScreeningCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  packetId: id,
  materials: z.array(expected.extend({
    status: z.enum(["readable", "unreadable", "conflicting", "unavailable", "source-mismatch"]),
    observations: z.array(inspection).max(20),
  })).min(1).max(3),
  status: z.enum(["ready-for-process-review", "process-review-held"]),
  assumptions: z.tuple([z.literal("synthetic-workflow-document-metadata-only")]),
  riskFlags: z.tuple([z.literal("manual-process-review-required"), z.literal("no-candidate-assessment")]),
  validation: z.literal("matched-versioned-process-document-metadata"),
  recommendation: z.literal("review-generic-workflow-materials"),
  humanReviewRequired: z.literal(true),
}).strict();
