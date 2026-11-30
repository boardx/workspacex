import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({ documentId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const phase = z.enum(["welcome", "format-outline", "shared-materials", "candidate-questions"]);
const minutes = z.number().int().min(1).max(120);
const segment = z.object({ phase, plannedMinutes: minutes, minimumMinutes: minutes, reference: source }).strict();
const receipt = z.object({ formatId: id, phase, source }).strict();
export const InterviewPrepCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  formatId: id,
  referenceBudgetMinutes: minutes,
  segments: z.array(segment).min(1).max(4),
  materials: z.array(receipt).max(16),
}).strict();
export const InterviewPrepCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  formatId: id,
  referenceBudgetMinutes: minutes,
  totalPlannedMinutes: z.number().int().positive(),
  availableMinutes: z.number().int(),
  segments: z.array(segment.extend({
    timeStatus: z.enum(["meets-minimum", "below-minimum"]),
    materialStatus: z.enum(["exact-reference-present", "reference-missing", "reference-mismatch"]),
  })).min(1).max(4),
  status: z.enum(["ready-for-format-review", "format-review-held"]),
  validation: z.literal("checked-format-budget-and-document-coordinates"),
  assumptions: z.tuple([z.literal("synthetic-shared-format-only")]),
  riskFlags: z.tuple([z.literal("human-format-review-required")]),
  recommendation: z.literal("review-shared-format-gaps"),
  humanReviewRequired: z.literal(true),
}).strict();
