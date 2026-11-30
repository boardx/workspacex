"use strict";

function reviewAccountHealth(input) {
  if (input.syntheticOnly !== true) throw new Error("S035_SYNTHETIC_INPUT_REQUIRED");
  const { accountId, engagement, milestones, support } = input;
  if ([engagement, milestones, support].some(row => row && row.accountId !== accountId)) {
    throw new Error("S035_ACCOUNT_SCOPE_MISMATCH");
  }
  if (milestones && milestones.overdue > milestones.assessed) throw new Error("S035_INVALID_MILESTONE_COUNTS");

  const supportColor = support && (support.openPriorityOne || support.openEscalations ? "red" : support.openPastSla ? "amber" : "green");
  let valueColor = null;
  if (milestones?.assessed) valueColor = milestones.overdue * 2 >= milestones.assessed ? "red" : milestones.overdue ? "amber" : "green";
  let engagementColor = null;
  const lowBase = engagement !== null && engagement.comparison < 3;
  if (engagement) {
    const change = (engagement.current - engagement.comparison) * 100;
    const denominator = Math.max(engagement.comparison, 1);
    engagementColor = change <= -40 * denominator ? "red" : change <= -15 * denominator || lowBase ? "amber" : "green";
  }
  const dimensions = [
    { dimension: "support", color: supportColor ?? "not-visible", sourceRef: support?.sourceRef ?? null, lowBase: false },
    { dimension: "value", color: valueColor ?? "not-visible", sourceRef: milestones?.sourceRef ?? null, lowBase: false },
    { dimension: "engagement", color: engagementColor ?? "not-visible", sourceRef: engagement?.sourceRef ?? null, lowBase },
  ];
  const evidenceThin = dimensions.some(row => row.color === "not-visible");
  const reds = dimensions.filter(row => row.color === "red").map(row => row.dimension);
  const ambers = dimensions.filter(row => row.color === "amber").map(row => row.dimension);
  let overall = "green";
  let drivers = [];
  if (reds.length) {
    overall = "red";
    drivers = reds.slice(0, 2);
  } else if (evidenceThin) {
    overall = "insufficient-evidence";
  } else if (ambers.length) {
    overall = "amber";
    drivers = ambers.slice(0, 2);
  }
  return {
    summary: "Review visible account health dimensions and unresolved coverage.",
    accountId, dimensions, overall, drivers, evidenceThin,
    validation: "checked-evidence-scope-and-ordered-health-rules",
    assumptions: ["synthetic-adopted-account-aggregate-input"], riskFlags: ["review-only-partial-dimensions"],
    recommendation: "review-current-evidence-and-missing-dimensions", humanReviewRequired: true,
  };
}
module.exports = { reviewAccountHealth };
