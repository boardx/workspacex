"use strict";

function verifyTrackingFixtures(input) {
  if (input.syntheticOnly !== true) throw new Error("S059_SYNTHETIC_INPUT_REQUIRED");
  const { scope, sources, plan, samples } = input;
  const byEvent = new Map(plan.map(row => [row.event, row]));
  if (byEvent.size !== plan.length || new Set(samples.map(row => row.sampleId)).size !== samples.length) {
    throw new Error("S059_DUPLICATE_EVENT_OR_SAMPLE");
  }
  for (const spec of plan) {
    if (new Set(spec.properties.map(rule => rule.field)).size !== spec.properties.length ||
        spec.properties.some(rule => new Set(rule.allowedCodes).size !== rule.allowedCodes.length)) {
      throw new Error("S059_AMBIGUOUS_EVENT_CONTRACT");
    }
  }

  const conforming = new Map();
  const results = samples.map(sample => {
    const { sampleId, event, properties } = sample;
    const values = new Map(properties.map(property => [property.field, property.value]));
    if (values.size !== properties.length) throw new Error("S059_DUPLICATE_SAMPLE_FIELD");
    const spec = byEvent.get(event);
    if (!spec) return { sampleId, event, status: "event-outside-plan", issues: [] };

    const issues = [];
    const expected = new Map(spec.properties.map(rule => [rule.field, rule]));
    for (const rule of spec.properties) {
      const value = values.get(rule.field);
      if (value === undefined && rule.required) issues.push({ field: rule.field, kind: "required-field-missing" });
      else if (value !== undefined && !rule.allowedCodes.includes(value)) issues.push({ field: rule.field, kind: "code-not-allowed" });
    }
    for (const field of values.keys()) {
      if (!expected.has(field)) issues.push({ field, kind: "field-outside-plan" });
    }
    if (issues.length === 0) conforming.set(event, (conforming.get(event) ?? 0) + 1);
    return { sampleId, event, status: issues.length ? "violates-contract" : "conforms", issues };
  });

  const coverage = plan.map(({ event, minAcceptedFixtures }) => {
    const conformingFixtures = conforming.get(event) ?? 0;
    return { event, minAcceptedFixtures, conformingFixtures,
      status: conformingFixtures >= minAcceptedFixtures ? "covered" : "insufficient-conforming-fixtures" };
  });
  const ready = results.every(row => row.status === "conforms") && coverage.every(row => row.status === "covered");
  return {
    summary: ready ? "Synthetic event fixtures meet the declared coverage for review." : "Review the uncovered event contracts and fixture mismatches.",
    scope, sources, state: ready ? "fixture-ready-for-review" : "fixture-gaps-present", coverage, results,
    validation: "checked-declared-event-fields-and-codes",
    assumptions: ["synthetic-enumerated-event-metadata"],
    riskFlags: ["source-authority-unverified", "no-live-instrumentation-verified"],
    recommendation: "review-fixture-coverage-and-mismatches", humanReviewRequired: true,
  };
}

module.exports = { verifyTrackingFixtures };
