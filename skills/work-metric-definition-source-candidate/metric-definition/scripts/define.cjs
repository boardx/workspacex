"use strict";

function defineMetric(input) {
  if (input.syntheticOnly !== true) throw new Error("S166_SYNTHETIC_INPUT_REQUIRED");
  const { scope, coordinate, evidence, fields, calculation, window, ownerRef } = input;
  const fieldsByKey = new Map(fields.map(field => [field.key, field]));
  if (fieldsByKey.size !== fields.length) throw new Error("S166_DUPLICATE_FIELD");
  const unknowns = [];
  if (ownerRef === null) unknowns.push("owner-unconfirmed");

  const keys = calculation.kind === "distinct-count" ? [calculation.key]
    : calculation.kind === "sum" ? [calculation.field]
      : [calculation.numerator, calculation.denominator];
  if (calculation.kind === "ratio" && keys[0] === keys[1]) throw new Error("S166_IDENTICAL_RATIO_FIELDS");

  const sourceFields = keys.map(key => fieldsByKey.get(key));
  const requiredKind = calculation.kind === "distinct-count" ? "identifier" : "integer";
  if (sourceFields.some(field => field && field.kind !== requiredKind)) throw new Error("S166_INCOMPATIBLE_FIELD_KIND");

  let outputUnit = null;
  if (sourceFields.some(field => !field)) {
    unknowns.push("source-field-missing");
  } else if (calculation.kind === "distinct-count") {
    outputUnit = "count";
  } else if (sourceFields.some(field => !field.unit)) {
    unknowns.push("source-unit-missing");
  } else if (calculation.kind === "sum") {
    outputUnit = sourceFields[0].unit;
  } else {
    if (sourceFields[0].unit !== sourceFields[1].unit) throw new Error("S166_INCOMPATIBLE_RATIO_UNITS");
    outputUnit = "ratio";
  }

  return {
    summary: unknowns.length ? "Confirm missing definition inputs before review." : "Metric definition is ready for human review.",
    status: unknowns.length ? "needs-input" : "pending-review",
    definition: {
      scope, coordinate, evidence, calculation, window, outputUnit, ownerRef,
      nullPolicy: "unknown", zeroDenominatorPolicy: "unknown",
    },
    unknowns,
    validation: outputUnit === null ? "declared-fields-incomplete" : "declared-fields-compatible",
    assumptions: ["synthetic-source-declarations"],
    recommendedActions: [unknowns.length ? "confirm-missing-inputs" : "review-draft-definition"],
    riskFlags: ["source-authority-unverified"],
    humanReviewRequired: true,
  };
}

module.exports = { defineMetric };
