"use strict";

function prepareIntake(input) {
  const lanes = new Map();
  for (const rule of input.checklist.lanes) {
    const { lane, requiredSlots } = rule;
    if (lanes.has(lane) || new Set(requiredSlots).size !== requiredSlots.length) {
      throw Error("S114_AMBIGUOUS_INTAKE_CHECKLIST");
    }
    lanes.set(lane, rule);
  }
  const overlayMatches = input.scope.jurisdiction === input.checklist.jurisdiction;
  const rule = overlayMatches ? lanes.get(input.request.lane) : undefined;
  const laneSupported = rule !== undefined;
  const slots = (rule?.requiredSlots ?? []).map(type => {
    const materials = input.request.materials.filter(item => item.type === type);
    return { type, state: materials.length ? "present" : "missing", materials };
  });
  const materialsComplete = laneSupported && slots.every(item => item.state === "present");
  const requestedReviewBy = overlayMatches ? input.request.requestedReviewBy : null;
  const past = requestedReviewBy !== null && requestedReviewBy < input.scope.asOf;
  const timing = !overlayMatches ? "blocked-overlay"
    : requestedReviewBy === null ? "unspecified"
    : past ? "earlier-than-as-of"
    : requestedReviewBy === input.scope.asOf ? "on-as-of" : "later-than-as-of";
  const missingLane = overlayMatches && !laneSupported;
  const missingMaterials = laneSupported && !materialsComplete;
  const missingDate = overlayMatches && requestedReviewBy === null;
  const complete = materialsComplete && !(rule.requireRequestedReviewDate && missingDate);

  return {
    scope: input.scope,
    summary: !overlayMatches ? "blocked-overlay" : complete ? "ready-for-human-triage" : "needs-information",
    recommendedLane: laneSupported ? input.request.lane : null,
    requestedTiming: { state: timing, requestedReviewBy, requestSource: input.request.requestSource },
    evidence: { request: input.request.requestSource, checklist: input.checklist.source, slots },
    assumptions: ["requested-date-is-not-a-legal-deadline"],
    unknowns: [
      ...(!overlayMatches ? ["jurisdiction-overlay"] : []),
      ...(missingLane ? ["lane"] : []),
      ...(missingMaterials ? ["required-material"] : []),
      ...(missingDate ? ["requested-review-date"] : []),
    ],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(missingLane ? ["confirm-lane"] : []),
      ...(missingMaterials ? ["collect-required-materials"] : []),
      ...(missingDate ? ["confirm-requested-review-date"] : []),
      ...(past ? ["review-past-requested-date"] : []),
    ],
    validation: { overlayMatches, laneSupported, materialsComplete },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(overlayMatches && !complete ? ["incomplete-intake"] : []),
      ...(past ? ["requested-date-past"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { prepareIntake };
