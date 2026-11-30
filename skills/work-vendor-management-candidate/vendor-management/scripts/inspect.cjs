"use strict";

function requireDate(value) {
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new Error("S147_INVALID_DAY");
  }
  return value;
}

function reviewVendorMilestones(input) {
  if (input.syntheticOnly !== true) throw new Error("S147_SYNTHETIC_INPUT_REQUIRED");
  const { scope, milestones, reviews } = input;
  const asOf = requireDate(input.asOf);
  const obligations = new Map(milestones.map(item => [item.milestoneId, item]));
  if (obligations.size !== milestones.length ||
      new Set(reviews.map(review => review.reviewId)).size !== reviews.length) throw new Error("S147_DUPLICATE_ID");
  for (const item of milestones) {
    if (item.dueOn !== null) requireDate(item.dueOn);
    if (new Set(item.dependencies).size !== item.dependencies.length ||
        item.dependencies.some(id => !obligations.has(id))) throw new Error("S147_INVALID_DEPENDENCIES");
  }

  const reviewsByMilestone = new Map();
  for (const review of reviews) {
    if (!obligations.has(review.milestoneId) || requireDate(review.reviewedOn) > asOf) {
      throw new Error("S147_REVIEW_OUTSIDE_SCOPE");
    }
    const items = reviewsByMilestone.get(review.milestoneId) ?? [];
    items.push(review);
    reviewsByMilestone.set(review.milestoneId, items);
  }

  const resolved = new Map();
  const visiting = new Set();
  function inspect(milestoneId) {
    if (resolved.has(milestoneId)) return resolved.get(milestoneId);
    if (visiting.has(milestoneId)) throw new Error("S147_CYCLIC_DEPENDENCIES");
    visiting.add(milestoneId);
    const milestone = obligations.get(milestoneId);
    const blockingDependencies = milestone.dependencies.filter(id => inspect(id).finding !== "reported-accepted");
    const linkedReviews = reviewsByMilestone.get(milestoneId) ?? [];
    const outcomes = new Set(linkedReviews.map(review => review.outcome));
    const finding = outcomes.size > 1 ? "conflicting-reviews" : outcomes.has("rejected") ? "reported-rejected"
      : blockingDependencies.length ? "dependency-unresolved" : outcomes.has("accepted") ? "reported-accepted" : "awaiting-review";
    const unknowns = [];
    if (milestone.ownerRef === null) unknowns.push("owner-unconfirmed");
    if (milestone.dueOn === null) unknowns.push("deadline-unknown");
    if (!linkedReviews.length) unknowns.push("acceptance-evidence-missing");
    const dueStatus = finding === "reported-accepted" ? "closed-for-fixture" : milestone.dueOn === null ? "due-date-unknown"
      : milestone.dueOn < asOf ? "past-due" : milestone.dueOn === asOf ? "due-today" : "due-in-future";
    const result = { ...milestone, reviews: linkedReviews, blockingDependencies, finding, dueStatus, unknowns };
    visiting.delete(milestoneId);
    resolved.set(milestoneId, result);
    return result;
  }

  return {
    summary: "Review the declared milestone status, dependencies and source evidence.",
    scope, asOf, milestones: milestones.map(item => inspect(item.milestoneId)),
    recommendedAction: "review-milestones-and-source-evidence",
    assumptions: ["synthetic-contract-and-review-records"],
    validation: "matched-review-and-dependency-identities",
    riskFlags: ["source-authority-unverified"],
    humanReviewRequired: true,
  };
}

module.exports = { reviewVendorMilestones };
