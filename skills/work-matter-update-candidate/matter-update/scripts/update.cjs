"use strict";

function index(items) {
  const map = new Map();
  for (const blocker of items) {
    if (map.has(blocker.blockerId)) throw Error("S115_DUPLICATE_BLOCKER_ID");
    map.set(blocker.blockerId, blocker);
  }
  return map;
}

function draftUpdate(input) {
  const { scope, baseline, current } = input;
  if (scope.matterId !== baseline.matterId || scope.matterId !== current.matterId ||
      baseline.source.versionId === current.source.versionId || baseline.observedOn >= current.observedOn) {
    throw Error("S115_INVALID_MATTER_SNAPSHOT_PAIR");
  }
  const oldBlockers = index(baseline.blockers);
  const newBlockers = index(current.blockers);
  const overlayMatches = scope.jurisdiction === baseline.jurisdiction && scope.jurisdiction === current.jurisdiction;
  const pairIds = overlayMatches ? [...new Set([...oldBlockers.keys(), ...newBlockers.keys()])].sort() : [];
  const blockerUpdates = pairIds.map(blockerId => {
    const before = oldBlockers.get(blockerId) ?? null;
    const after = newBlockers.get(blockerId) ?? null;
    const status = after === null ? "no-current-evidence" : after.state === "unknown" ? "current-unknown"
      : before === null ? "newly-observed" : before.state === after.state ? "unchanged" : "changed";
    return { blockerId, status, baseline: before, current: after };
  });
  const oldStage = overlayMatches ? baseline.stage : null;
  const newStage = overlayMatches ? current.stage : null;
  const status = !overlayMatches ? "blocked-overlay"
    : newStage === null ? "current-unknown" : oldStage === null ? "baseline-unknown"
    : oldStage.value === newStage.value ? "unchanged" : "changed";
  const allBlockersEvidenced = overlayMatches && blockerUpdates.every(row =>
    row.status !== "no-current-evidence" && row.status !== "current-unknown");
  const openBlocker = blockerUpdates.some(row => row.current?.state === "open");
  return {
    scope,
    summary: overlayMatches ? "draft-for-human-review" : "blocked-overlay",
    evidence: { baseline: baseline.source, current: current.source },
    stage: { status, baseline: oldStage, current: newStage },
    blockerUpdates,
    assumptions: ["absence-does-not-clear-a-blocker"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-snapshots"] : []),
      ...(overlayMatches && newStage === null ? ["confirm-current-stage"] : []),
      ...(overlayMatches && !allBlockersEvidenced ? ["reconcile-missing-blocker-evidence"] : []),
      ...(openBlocker ? ["review-open-blockers"] : []),
    ],
    validation: { overlayMatches, currentStageEvidenced: newStage !== null, allBlockersEvidenced },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(overlayMatches && newStage === null ? ["stage-unverified"] : []),
      ...(overlayMatches && !allBlockersEvidenced ? ["blocker-evidence-gap"] : []),
      ...(openBlocker ? ["open-blocker"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { draftUpdate };
