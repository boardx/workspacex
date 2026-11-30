"use strict";

function review(input) {
  const checkKinds = new Set(input.checks.map(check => check.kind));
  const gaps = [];
  if (!input.requiredInputs.length) gaps.push("no-required-input");
  if (!input.outputs.length) gaps.push("no-output");
  if (!input.requiredCapabilities.length) gaps.push("no-required-capability");
  if (!checkKinds.has("normal")) gaps.push("no-normal-check");
  if (!checkKinds.has("missing-required-input")) gaps.push("no-missing-input-check");
  if (!checkKinds.has("denied")) gaps.push("no-denial-check");

  return {
    proposedId: input.proposedId,
    intent: input.intent,
    status: gaps.length ? "needs-resolution" : "ready-for-review",
    gaps,
    specification: {
      requiredInputs: [...new Set(input.requiredInputs)],
      outputs: [...new Set(input.outputs)],
      requiredCapabilities: [...new Set(input.requiredCapabilities)],
    },
    checkReferences: input.checks,
    humanReviewRequired: true,
    checksExecuted: false,
  };
}

module.exports = { review };
