import { z } from "zod";

const id = z.string().min(1).max(100);
const text = z.string().min(1).max(400).regex(/^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$/u);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({
  projectId: id, briefId: id, intent: z.literal("review-synthetic-creative-variants"), locale: z.literal("en-US"),
}).strict();
const slot = z.enum(["headline", "description", "disclosure"]);
const fragment = z.object({
  fragmentId: id, slot, text, source, contextText: z.string().min(1).max(4000), offset: z.number().int().min(0).max(3999),
}).strict();
const selection = z.object({ headline: id, description: id, disclosure: id }).strict();
const budget = z.number().int().min(1).max(400);

export const AdCreativeCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope,
  placement: z.literal("synthetic-card"),
  axis: z.enum(["headline", "description"]),
  budgets: z.object({ headline: budget, description: budget, disclosure: budget }).strict(),
  fragments: z.array(fragment).min(3).max(30),
  control: selection,
  alternatives: z.array(z.object({ variantId: id, selection }).strict()).min(1).max(10),
}).strict();

const outputFragment = fragment.pick({ fragmentId: true, text: true, source: true });
const draft = z.object({ headline: outputFragment, description: outputFragment, disclosure: outputFragment }).strict();
export const AdCreativeCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  placement: AdCreativeCandidateInput.shape.placement,
  axis: AdCreativeCandidateInput.shape.axis,
  control: draft,
  alternatives: z.array(z.object({
    variantId: id,
    status: z.enum(["draft-for-review", "hold-for-review"]),
    draft: draft.nullable(),
    flags: z.array(z.enum(["no-effective-axis-change", "uncontrolled-slot-change", "slot-over-budget"])).max(3),
  }).strict()).min(1).max(10),
  assumptions: z.tuple([z.literal("single-variable-synthetic-placement")]),
  validation: z.literal("checked-verbatim-fragments-fixed-slots-and-budgets"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("no-market-performance-measured")]),
  recommendation: z.literal("review-creative-evidence-and-controls"),
  humanReviewRequired: z.literal(true),
}).strict();
