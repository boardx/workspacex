import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({ documentId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const section = z.enum(["purpose", "responsibilities", "team-context", "process-overview"]);
const plan = z.object({ section, source }).strict();
const excerpt = plan.extend({ roleDraftId: id, text: z.string().min(1).max(600) });

export const JobDescriptionCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  roleDraftId: id,
  sections: z.array(plan).min(2).max(4),
  excerpts: z.array(excerpt).max(20),
}).strict();
export const JobDescriptionCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  roleDraftId: id,
  sections: z.array(plan.extend({
    status: z.enum(["draft-text", "missing", "source-mismatch", "conflicting-text"]),
    text: z.string().min(1).max(600).nullable(),
  })).min(2).max(4),
  status: z.enum(["ready-for-internal-review", "incomplete-draft"]),
  validation: z.literal("checked-document-scope-and-exact-section-coordinates"),
  assumptions: z.tuple([z.literal("synthetic-role-document-only")]),
  riskFlags: z.tuple([z.literal("human-description-review-required")]),
  recommendation: z.literal("review-draft-and-supply-unresolved-sections"),
  humanReviewRequired: z.literal(true),
}).strict();
