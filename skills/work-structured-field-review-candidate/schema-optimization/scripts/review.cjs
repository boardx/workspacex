"use strict";

function typeOf(value) {
  if (value == null) return null;
  if (typeof value === "string") return "text";
  return typeof value;
}

function review(input) {
  const rules = new Set(input.rules.map(rule => rule.field));
  const observed = new Map(input.observations.map(item => [item.field, item.value]));
  if (rules.size !== input.rules.length || observed.size !== input.observations.length) throw Error("Duplicate field declaration");

  const checks = input.rules.map(({ field, type, required }) => {
    const value = observed.get(field);
    const observedType = typeOf(value);
    let status = "matches";
    if (observedType === null) status = required ? "required-missing" : "optional-missing";
    else if (observedType !== type) status = "wrong-type";
    else if (observedType === "text" && value.trim().length === 0) status = "empty-text";
    return { field, expectedType: type, observedType, status };
  });
  return { checks, undeclared: [...observed.keys()].filter(field => !rules.has(field)), humanReviewRequired: true };
}

module.exports = { review };
