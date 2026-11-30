import { z } from "zod";

const id = z.string().min(1).max(100);
const text = z.string().min(1).max(400).regex(/^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$/u);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const scope = z.object({
  projectId: id, briefId: id, intent: z.literal("draft-synthetic-product-microcopy"), locale: z.literal("en-US"),
}).strict();
const source = z.object({ sourceId: id, versionId: id, sha256: digest, anchor: id }).strict();
const role = z.enum(["headline", "description", "disclosure"]);
const fragment = z.object({
  fragmentId: id, role, text, source,
  reviewState: z.enum(["available-for-draft", "unresolved"]),
  sourceText: z.string().min(1).max(4000), offset: z.number().int().min(0).max(3999),
}).strict();
const budget = z.number().int().min(1).max(400);
export const CopywritingCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope,
  surface: z.enum(["fixture-product-card", "fixture-onboarding-note"]),
  targetAction: z.enum(["review-guide", "review-checklist"]),
  disclosurePolicy: z.enum(["required-in-fixture", "not-required-in-fixture", "unknown"]),
  selection: z.object({ headline: id, description: id, disclosure: id.nullable() }).strict(),
  fragments: z.array(fragment).min(1).max(20),
  limits: z.object({ headline: budget, description: budget, disclosure: budget }).strict(),
}).strict();

const resultFragment = fragment.pick({ fragmentId: true, text: true, source: true }).extend({
  scalarCount: z.number().int().min(1).max(400),
});
export const CopywritingCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  surface: CopywritingCandidateInput.shape.surface,
  state: z.enum(["draft-for-review", "held-for-review"]),
  draft: z.object({
    headline: resultFragment, description: resultFragment, disclosure: resultFragment.nullable(),
    nextStepText: z.enum(["Review the guide", "Review the checklist"]),
  }).strict().nullable(),
  gaps: z.array(z.union([
    z.object({ kind: z.literal("disclosure-policy-unknown") }).strict(),
    z.object({ kind: z.enum(["fragment-missing", "fragment-unresolved", "fragment-over-budget"]), role }).strict(),
  ])).max(4),
  assumptions: z.tuple([z.literal("synthetic-fragments-and-character-limits")]),
  validation: z.literal("checked-selected-verbatim-fragments-and-required-disclosure"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("copy-not-approved")]),
  recommendation: z.literal("review-copy-and-disclosure-evidence"),
  humanReviewRequired: z.literal(true),
}).strict();
