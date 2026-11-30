"use strict";

const requiredTopics = ["permitted-use", "privacy", "review-and-escalation", "safe-practice"];

function plan(input) {
  if (new Set(input.modules.map(module => module.id)).size !== input.modules.length) {
    throw Error("Duplicate training module identifiers");
  }
  const durationMinutes = input.modules.reduce((total, module) => total + module.minutes, 0);
  const overByMinutes = Math.max(0, durationMinutes - input.minutesAvailable);
  const coveredTopics = new Set(input.modules.filter(module => module.guideRef !== null).map(module => module.topic));
  const uncoveredTopics = requiredTopics.filter(topic => !coveredTopics.has(topic));
  const modulesMissingGuides = input.modules.filter(module => module.guideRef === null).map(module => module.id);
  return {
    scope: "facilitated-training-draft",
    agenda: input.modules,
    durationMinutes, overByMinutes, uncoveredTopics, modulesMissingGuides,
    status: overByMinutes || uncoveredTopics.length || modulesMissingGuides.length ? "needs-revision" : "ready-for-facilitator-review",
    humanReviewRequired: true,
  };
}

module.exports = { plan };
