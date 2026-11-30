"use strict";

const { createHash } = require("node:crypto");
const criterion = ({ metric, op, numerator, denominator }) => ({ metric, op, numerator, denominator });

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function freeze(input) {
  if (input.syntheticOnly !== true || new Set(input.tests.map(item => item.assumptionId)).size !== input.tests.length) {
    throw new Error("INPUT_INVALID");
  }
  const tests = input.tests.map(item => {
    const { assumptionId, category, targetRung, pass, fail, minSample } = item;
    if (pass.metric !== fail.metric || pass.denominator !== fail.denominator ||
        pass.numerator > pass.denominator || fail.numerator >= pass.numerator ||
        minSample.n > pass.denominator ||
        (category === "desirability-problem" && (pass.metric === "participants" || targetRung === "said"))) {
      throw new Error("CRITERIA_INVALID");
    }
    return { assumptionId, targetRung, pass: criterion(pass), fail: criterion(fail), minSample };
  });
  const criteriaDigest = createHash("sha256").update(JSON.stringify(canonical(tests))).digest("hex");
  return { mode: "criteria-validation-only", criteriaDigest, tests, researchStarted: false, evidenceStatus: "not-evaluated" };
}

module.exports = { freeze };
