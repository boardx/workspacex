"use strict";

const transitionKey = ({ from, to }) => JSON.stringify([from, to]);

function reviewTimeline(input) {
  const { scope, history, checklist } = input;
  if (scope.matterId !== history.matterId) throw Error("S113_MATTER_MISMATCH");
  const allowed = new Set(checklist.allowedTransitions.map(transitionKey));
  const sequences = new Set(history.events.map(item => item.sequence));
  if (allowed.size !== checklist.allowedTransitions.length) throw Error("S113_DUPLICATE_ALLOWED_TRANSITION");
  if (sequences.size !== history.events.length) throw Error("S113_DUPLICATE_EVENT_SEQUENCE");

  const overlayMatches = scope.jurisdiction === checklist.jurisdiction;
  let previous = checklist.initialStage;
  let previousDate = null;
  let openGap = false;
  const ordered = [...history.events].sort((a, b) => a.sequence - b.sequence);
  const timeline = overlayMatches ? ordered.map((event, index) => {
    const status = openGap ? "unverified-after-gap"
      : event.sequence !== index + 1 ? "sequence-gap"
      : event.from !== previous ? "stage-discontinuity"
      : previousDate !== null && event.occurredOn < previousDate ? "date-regression"
      : !allowed.has(transitionKey(event)) ? "transition-not-listed"
      : "consistent";
    if (status === "consistent") {
      previous = event.to;
      previousDate = event.occurredOn;
    } else {
      openGap = true;
    }
    return { event, status };
  }) : [];
  const completeHistory = overlayMatches && !openGap && timeline.length > 0;
  const reproducedStage = completeHistory ? previous : null;
  const reportedStage = overlayMatches ? history.reportedStage : null;
  const status = !overlayMatches ? "blocked-overlay"
    : !completeHistory ? "incomplete-history"
    : reportedStage === null ? "missing-report"
    : reportedStage === reproducedStage ? "matches" : "disagrees";
  return {
    scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    evidence: { history: history.source, checklist: checklist.source },
    timeline,
    stageCheck: {
      reportedStage, reproducedStage, status,
      evidencedThroughStage: previousDate === null ? null : previous,
    },
    assumptions: ["synthetic-history-review-only"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(overlayMatches && !completeHistory ? ["reconcile-event-history"] : []),
      ...(status === "disagrees" || status === "missing-report" ? ["confirm-reported-stage"] : []),
    ],
    validation: { overlayMatches, completeHistory },
    humanDecisionRequired: true,
  };
}

module.exports = { reviewTimeline };
