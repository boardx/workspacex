"use strict";

function index(revision) {
  const map = new Map();
  for (const part of revision.sections) {
    if (map.has(part.sectionId)) throw Error("S110_DUPLICATE_SECTION_ID");
    map.set(part.sectionId, part);
  }
  return map;
}

const controlsKey = controls => controls === null ? null : JSON.stringify([...new Set(controls)].sort());

function compare(input) {
  const { baseline, current, scope } = input;
  if (baseline.policyId !== scope.policyId || current.policyId !== scope.policyId ||
      baseline.source.versionId === current.source.versionId || baseline.revisedOn >= current.revisedOn) {
    throw Error("S110_INVALID_POLICY_REVISION_PAIR");
  }
  const before = index(baseline);
  const after = index(current);
  const overlayMatches = baseline.jurisdiction === scope.jurisdiction && current.jurisdiction === scope.jurisdiction;
  const changes = [];
  const controlsToReview = new Set();
  const unknownControlLinks = [];
  if (overlayMatches) {
    const ids = [...new Set([...before.keys(), ...after.keys()])].sort();
    for (const sectionId of ids) {
      const left = before.get(sectionId) ?? null;
      const right = after.get(sectionId) ?? null;
      const changedFields = [];
      if (left && right) {
        if (left.textSha256 !== right.textSha256) changedFields.push("text");
        if (controlsKey(left.controlIds) !== controlsKey(right.controlIds)) changedFields.push("control-links");
        if (changedFields.length === 0) continue;
      }
      const status = left && right ? "changed"
        : left ? current.inventoryComplete ? "absent-from-revision" : "presence-unknown"
        : baseline.inventoryComplete ? "added-to-revision" : "presence-unknown";
      if (left?.controlIds === null || right?.controlIds === null || status === "presence-unknown") unknownControlLinks.push(sectionId);
      for (const controlId of [...(left?.controlIds ?? []), ...(right?.controlIds ?? [])]) controlsToReview.add(controlId);
      changes.push({ sectionId, status, changedFields, before: left, after: right });
    }
  }

  const inventoryComplete = overlayMatches && baseline.inventoryComplete && current.inventoryComplete;
  return {
    scope, summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    evidence: { baseline: baseline.source, current: current.source },
    changes, controlsToReview: [...controlsToReview].sort(), unknownControlLinkSectionIds: unknownControlLinks,
    assumptions: ["internal-synthetic-revision-diff", "control-links-come-from-supplied-records"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-revisions"] : []),
      ...(overlayMatches && !inventoryComplete ? ["verify-section-inventory"] : []),
      ...(unknownControlLinks.length ? ["confirm-control-links"] : []),
      ...(changes.length ? ["review-observed-policy-changes"] : []),
    ],
    validation: { overlayMatches, inventoryComplete },
    humanDecisionRequired: true,
  };
}

module.exports = { compare };
