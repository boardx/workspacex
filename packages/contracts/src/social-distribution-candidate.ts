import { z } from "zod";

const id = z.string().min(1).max(100);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const channel = z.enum(["compact-feed", "community-note"]);
const scope = z.object({
  projectId: id, briefId: id, intent: z.literal("review-synthetic-social-distribution-readiness"),
}).strict();
const source = z.object({ sourceId: id, versionId: id, sha256: digest, anchor: id }).strict();
const variantRef = z.object({
  projectId: id, briefId: id, artifactId: id, versionId: id, channel, contentSha256: digest,
}).strict();
const variant = z.object({
  ref: variantRef,
  authorRef: id,
  text: z.string().min(1).max(2400).regex(/^[^\uD800-\uDFFF]+$/u),
  maxScalars: z.number().int().min(1).max(1200),
}).strict();
const kind = z.enum(["brand", "usage-rights"]);
const review = z.object({
  reviewId: id, reviewerRef: id, appliesTo: variantRef, kind, source,
  outcome: z.enum(["no-objection-marked", "revision-needed"]),
}).strict();

export const SocialDistributionCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope,
  variants: z.array(variant).min(1).max(2),
  reviews: z.array(review).max(24),
}).strict();
export const SocialDistributionCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  scope,
  variants: z.array(z.object({
    ref: variantRef,
    scalarCount: z.number().int().min(1).max(2400),
    checks: z.array(z.object({
      kind, state: z.enum(["missing-exact-review", "no-objection-declared", "revision-needed", "conflicting-reviews"]),
      matchedReviews: z.array(review).max(24),
    }).strict()).length(2),
    excludedReviews: z.array(z.object({ reviewId: id, reason: z.enum(["noncurrent-variant", "author-is-reviewer"]) }).strict()).max(24),
    readiness: z.enum(["ready-for-human-distribution-review", "hold-for-review"]),
    overBudget: z.boolean(),
  }).strict()).min(1).max(2),
  notAuthorizedForDistribution: z.literal(true),
  assumptions: z.tuple([z.literal("synthetic-variant-and-review-records")]),
  validation: z.literal("matched-variant-digest-and-review-scope"),
  riskFlags: z.tuple([z.literal("review-authority-unverified")]),
  recommendation: z.literal("review-variant-and-receipt-gaps"),
  humanReviewRequired: z.literal(true),
}).strict();
