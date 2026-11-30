import { z } from "zod";

const id = z.string().min(1).max(100);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const scope = z.object({
  projectId: id, briefId: id, intent: z.literal("draft-synthetic-social-content"), locale: z.literal("en-US"),
}).strict();
const source = z.object({ sourceId: id, versionId: id, sha256: digest, anchor: id }).strict();
const channel = z.enum(["compact-feed", "community-note"]);
const text = z.string().min(1).max(400).regex(/^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$/u);
const fact = z.object({
  factId: id, required: z.boolean(), quote: text,
  sourceText: z.string().min(1).max(4000), offset: z.number().int().min(0).max(3999), source,
}).strict();
const variant = z.object({ channel, maxScalars: z.number().int().min(1).max(1200) }).strict();

export const SocialContentCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, titleFactId: id,
  facts: z.array(fact).min(1).max(20),
  variants: z.array(variant).min(1).max(2),
}).strict();

export const SocialContentCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  variants: z.array(variant.extend({
    state: z.enum(["draft-for-review", "required-content-over-budget"]),
    text: z.string().min(1).max(2400).nullable(),
    scalarCount: z.number().int().min(1).max(1200).nullable(),
    coveredFacts: z.array(z.object({ factId: id, source }).strict()).max(20),
    omittedOptionalFactIds: z.array(id).max(20),
    requiredFactIds: z.array(id).min(1).max(20),
  })).min(1).max(2),
  assumptions: z.tuple([z.literal("fixture-channel-budgets-in-unicode-scalars")]),
  validation: z.literal("compared-verbatim-fixture-anchors-and-budget"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("publication-not-authorized")]),
  recommendation: z.literal("review-drafts-and-required-evidence"),
  humanReviewRequired: z.literal(true),
}).strict();
