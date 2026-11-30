"use strict";

const validDate = value => {
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
};

function review(input) {
  const { asOf, entries, source } = input;
  if (input.syntheticOnly !== true || input.mode !== "review-due" || !validDate(asOf) ||
      new Set(entries.map(entry => entry.entryId)).size !== entries.length ||
      entries.some(entry => !validDate(entry.decidedAt) || entry.decidedAt > asOf ||
        (entry.reviewTrigger?.kind === "date" && (!validDate(entry.reviewTrigger.value) ||
          entry.reviewTrigger.value < entry.decidedAt)))) {
    return { ok: false, error: "DECISION_LOG_INPUT_INVALID" };
  }

  const reviewDue = [];
  const notEvaluated = [];
  for (const { entryId, status, reviewTrigger } of entries) {
    if (status !== "active") continue;
    if (!reviewTrigger) {
      notEvaluated.push({ entryId, reason: "trigger-missing" });
    } else if (reviewTrigger.kind === "event") {
      notEvaluated.push({ entryId, reason: "event-not-verified" });
    } else if (reviewTrigger.value <= asOf) {
      reviewDue.push({ entryId, dueBecause: "date-passed", since: reviewTrigger.value });
    }
  }
  return {
    ok: true, mode: "review-due", scope: "synthetic-review-list", asOf, source,
    effectState: "proposed-not-applied", reviewDue, notEvaluated,
  };
}

module.exports = { review };
