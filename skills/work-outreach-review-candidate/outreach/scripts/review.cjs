"use strict";

function review(input) {
  if (new Set(input.steps.map(step => step.id)).size !== input.steps.length ||
      input.steps.some((step, position) => position > 0 && step.day <= input.steps[position - 1].day)) {
    throw Error("Outreach steps require unique identities and strictly increasing days");
  }
  const steps = input.steps.map(step => {
    let state = "ready-for-human-review";
    if (step.hookRef === null) state = "missing-hook";
    if (input.policy === "unknown") state = "unknown-policy";
    if (input.policy === "blocked") state = "blocked";
    return { id: step.id, state };
  });
  return { steps, humanReviewRequired: true };
}

module.exports = { review };
