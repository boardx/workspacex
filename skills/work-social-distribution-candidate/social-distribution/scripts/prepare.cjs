"use strict";

const { createHash } = require("node:crypto");

function matchingVariant(a, b) {
  return a.projectId === b.projectId && a.briefId === b.briefId && a.artifactId === b.artifactId &&
    a.versionId === b.versionId && a.channel === b.channel && a.contentSha256 === b.contentSha256;
}

function prepareDistributionReview(input) {
  if (input.syntheticOnly !== true) throw new Error("S054_SYNTHETIC_INPUT_REQUIRED");
  const { scope, variants, reviews } = input;
  const artifactIds = new Set(variants.map(({ ref }) => ref.artifactId));
  if (artifactIds.size !== variants.length || new Set(variants.map(({ ref }) => ref.channel)).size !== variants.length ||
      new Set(reviews.map(({ reviewId }) => reviewId)).size !== reviews.length) throw new Error("S054_DUPLICATE_ID");
  if (reviews.some(({ appliesTo }) => appliesTo.projectId !== scope.projectId || appliesTo.briefId !== scope.briefId ||
      !artifactIds.has(appliesTo.artifactId))) throw new Error("S054_REVIEW_SCOPE_MISMATCH");

  const draftStatuses = variants.map(variant => {
    const { ref, text, maxScalars, authorRef } = variant;
    if (ref.projectId !== scope.projectId || ref.briefId !== scope.briefId) throw new Error("S054_VARIANT_SCOPE_MISMATCH");
    if (!text.trim() || createHash("sha256").update(text, "utf8").digest("hex") !== ref.contentSha256) {
      throw new Error("S054_CONTENT_DIGEST_MISMATCH");
    }
    const scalarCount = Array.from(text).length;
    const overBudget = scalarCount > maxScalars;
    const matched = [];
    const excludedReviews = [];
    for (const review of reviews) {
      if (review.appliesTo.artifactId !== ref.artifactId) continue;
      if (!matchingVariant(review.appliesTo, ref)) excludedReviews.push({ reviewId: review.reviewId, reason: "noncurrent-variant" });
      else if (review.reviewerRef === authorRef) excludedReviews.push({ reviewId: review.reviewId, reason: "author-is-reviewer" });
      else matched.push(review);
    }

    const checks = ["brand", "usage-rights"].map(kind => {
      const matchedReviews = matched.filter(review => review.kind === kind);
      const outcomes = new Set(matchedReviews.map(review => review.outcome));
      return {
        kind,
        state: outcomes.size === 0 ? "missing-exact-review" : outcomes.size > 1 ? "conflicting-reviews"
          : outcomes.has("revision-needed") ? "revision-needed" : "no-objection-declared",
        matchedReviews,
      };
    });
    const ready = !overBudget && checks.every(check => check.state === "no-objection-declared");
    return { ref, scalarCount, checks, excludedReviews, overBudget,
      readiness: ready ? "ready-for-human-distribution-review" : "hold-for-review" };
  });
  return {
    summary: "Review the versioned social variants and their declared review evidence.",
    scope, variants: draftStatuses, notAuthorizedForDistribution: true,
    assumptions: ["synthetic-variant-and-review-records"], validation: "matched-variant-digest-and-review-scope",
    riskFlags: ["review-authority-unverified"], recommendation: "review-variant-and-receipt-gaps",
    humanReviewRequired: true,
  };
}

module.exports = { prepareDistributionReview };
