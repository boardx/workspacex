"use strict";

function draftProfilePresentation(input) {
  if (input.syntheticOnly !== true) throw new Error("S002_SYNTHETIC_INPUT_REQUIRED");
  const { scope, baseline, request } = input;
  const current = baseline.ref;
  if (current.profileId !== scope.profileId || request.against.profileId !== scope.profileId) {
    throw new Error("S002_PROFILE_SCOPE_MISMATCH");
  }
  if (request.against.versionId !== current.versionId || request.against.sha256 !== current.sha256) {
    throw new Error("S002_STALE_PROFILE_BASELINE");
  }

  const byField = new Map(baseline.preferences.map(item => [item.field, item.current]));
  if (byField.size !== baseline.preferences.length ||
      new Set(request.preferences.map(item => item.field)).size !== request.preferences.length) {
    throw new Error("S002_DUPLICATE_PREFERENCE");
  }

  const preferences = request.preferences.map(({ field, proposed, source }) => {
    const prior = byField.get(field);
    const status = prior === undefined ? "field-not-in-snapshot" : prior === null ? "prior-value-unknown" :
      proposed === prior ? "unchanged" : "change-proposed";
    return { field, current: prior ?? null, proposed, source, status };
  });
  const gap = preferences.some(item => item.status === "field-not-in-snapshot" || item.status === "prior-value-unknown");
  const anyChange = preferences.some(item => item.status === "change-proposed");
  return {
    summary: gap ? "Resolve missing baseline values before reviewing the preference changes." :
      anyChange ? "Review the synthetic presentation changes against the exact baseline." : "The requested values match the declared baseline.",
    scope, baselineRef: current, preferences,
    state: gap ? "prior-values-needed" : anyChange ? "draft-for-review" : "no-change",
    validation: "checked-exact-baseline-and-presentation-fields",
    assumptions: ["synthetic-presentation-preferences-only"],
    riskFlags: ["source-authority-unverified", "not-a-profile-update"],
    recommendation: "review-exact-preference-diff", humanReviewRequired: true,
  };
}

module.exports = { draftProfilePresentation };
