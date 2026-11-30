"use strict";

function plan(input) {
  const objectives = new Set(input.objectives);
  if (objectives.size !== input.objectives.length ||
      new Set(input.questions.map(question => question.id)).size !== input.questions.length ||
      input.questions.some(question => !objectives.has(question.objective))) throw Error("Duplicate or undeclared agenda reference");
  const openQuestions = input.questions.filter(question => question.kind === "open-ended");
  const hasPrompt = new Set(openQuestions.map(question => question.objective));
  const openQuestionIds = openQuestions.map(question => question.id);
  const excludedQuestionIds = input.questions.filter(question => question.kind !== "open-ended").map(question => question.id);
  const objectivesWithoutOpenPrompt = input.objectives.filter(objective => !hasPrompt.has(objective));
  const durationMinutes = openQuestions.reduce((sum, question) => sum + question.minutes, input.consentBriefingMinutes);
  const overflowMinutes = Math.max(0, durationMinutes - input.minutesAvailable);
  const needsRevision = input.consentBriefingMinutes === 0 || overflowMinutes > 0 || objectivesWithoutOpenPrompt.length > 0;
  return {
    openQuestionIds, excludedQuestionIds, objectivesWithoutOpenPrompt, durationMinutes, overflowMinutes,
    status: needsRevision ? "needs-revision" : "ready-for-facilitator-review", humanReviewRequired: true,
  };
}

module.exports = { plan };
