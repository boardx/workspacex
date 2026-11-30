"use strict";

const millisPerDay = 86_400_000;

function dayMillis(value) {
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error("S146_INVALID_DAY");
  return time;
}

function checkCriterion(criterion, evidence, asOf) {
  const readings = new Map();
  const observations = evidence.map(item => {
    const observed = item.observedOn === null ? null : dayMillis(item.observedOn);
    if (observed !== null && observed > asOf) throw new Error("S146_FUTURE_EVIDENCE");
    if (observed === null || item.reading === null) return { ...item, disposition: "missing-date-or-value" };
    if ((asOf - observed) / millisPerDay > criterion.maxAgeDays) return { ...item, disposition: "stale" };

    const { rule } = criterion;
    const { reading } = item;
    if (rule.kind === "affirmative" ? reading.kind !== "statement" : reading.kind !== "quantity" || reading.unit !== rule.unit) {
      return { ...item, disposition: "incompatible-reading" };
    }
    const passed = rule.kind === "affirmative" ? reading.value === true
      : rule.kind === "at-most" ? reading.value <= rule.threshold : reading.value >= rule.threshold;
    readings.set(reading.value, passed);
    return { ...item, disposition: "assessed" };
  });
  const finding = readings.size === 0 ? "insufficient-evidence" : readings.size > 1 ? "conflicting-evidence"
    : readings.values().next().value ? "met" : "not-met";
  return { criterionId: criterion.criterionId, finding, observations };
}

function compareVendorEvidence(input) {
  if (input.syntheticOnly !== true) throw new Error("S146_SYNTHETIC_INPUT_REQUIRED");
  const { scope, criteria, vendors } = input;
  const asOf = dayMillis(input.asOf);
  const criterionIds = new Set(criteria.map(row => row.criterionId));
  if (criterionIds.size !== criteria.length || new Set(vendors.map(vendor => vendor.vendorRef)).size !== vendors.length) {
    throw new Error("S146_DUPLICATE_ID");
  }
  const reviewed = vendors.map(vendor => {
    const { vendorRef, ownerRef, observations } = vendor;
    if (new Set(observations.map(item => item.observationId)).size !== observations.length ||
        observations.some(item => !criterionIds.has(item.criterionId))) throw new Error("S146_INVALID_OBSERVATION_IDENTITY");
    const assessments = criteria.map(criterion => checkCriterion(
      criterion, observations.filter(item => item.criterionId === criterion.criterionId), asOf,
    ));
    const ready = ownerRef !== null && criteria.every((criterion, index) => !criterion.required || assessments[index].finding === "met");
    return { vendorRef, ownerRef, readiness: ready ? "ready-for-human-review" : "required-gaps-or-discrepancies", assessments };
  });

  return {
    summary: "Review the criterion findings and the declared source evidence for each vendor.",
    scope, asOf: input.asOf, criteria, vendors: reviewed,
    recommendation: "review-requirements-and-evidence",
    assumptions: ["synthetic-criteria-and-observations"],
    validation: "checked-reading-type-unit-and-freshness",
    riskFlags: ["source-authority-unverified"],
    humanReviewRequired: true,
  };
}

module.exports = { compareVendorEvidence };
