"use strict";

function checkCoverage(input) {
  const ids = new Set();
  for (const { issueId, requiredKinds } of input.researchPlan.issues) {
    if (ids.has(issueId) || new Set(requiredKinds).size !== requiredKinds.length) throw Error("S107_AMBIGUOUS_RESEARCH_PLAN");
    ids.add(issueId);
  }
  const seenAnchors = new Set();
  for (const record of input.corpus.records) {
    if (record.effectiveUntil !== null && record.effectiveUntil < record.effectiveFrom) throw Error("S107_INVALID_EVIDENCE_WINDOW");
    const key = JSON.stringify([record.issueId, record.source.versionId, record.anchor.blockId]);
    if (seenAnchors.has(key)) throw Error("S107_DUPLICATE_EVIDENCE_ANCHOR");
    seenAnchors.add(key);
  }

  const overlayMatches = input.scope.jurisdiction === input.researchPlan.jurisdiction;
  const issueMatrix = input.researchPlan.issues.map(({ issueId, requiredKinds }) => {
    if (!overlayMatches) return { issueId, status: "blocked-overlay", missingKinds: requiredKinds, citations: [], excluded: [] };
    const citations = [];
    const excluded = [];
    for (const item of input.corpus.records) {
      if (item.issueId !== issueId) continue;
      const outside = item.effectiveFrom > input.scope.asOf || (item.effectiveUntil !== null && item.effectiveUntil < input.scope.asOf);
      const reason = item.jurisdiction !== input.scope.jurisdiction ? "other-jurisdiction" : outside ? "outside-as-of-window" : null;
      if (reason) excluded.push({ source: item.source, blockId: item.anchor.blockId, reason });
      else citations.push({ source: item.source, kind: item.kind, position: item.position, anchor: item.anchor });
    }
    const coveredKinds = new Set(citations.map(item => item.kind));
    const missingKinds = requiredKinds.filter(item => !coveredKinds.has(item));
    const positions = new Set(citations.map(item => item.position));
    const conflicts = positions.has("supports") && positions.has("opposes");
    const status = conflicts ? "conflicting-positions" : missingKinds.length ? "coverage-gap" : "coverage-complete";
    return { issueId, status, missingKinds, citations, excluded };
  });
  const gap = overlayMatches && issueMatrix.some(item => item.missingKinds.length > 0);
  const conflict = issueMatrix.some(item => item.status === "conflicting-positions");
  return {
    scope: input.scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    evidence: { researchPlan: input.researchPlan.source, corpus: input.corpus.source },
    issueMatrix,
    assumptions: ["coverage-of-supplied-synthetic-corpus-only"],
    unknownIssueIds: issueMatrix.filter(item => item.status !== "coverage-complete").map(item => item.issueId),
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-research-plan"] : []),
      ...(gap ? ["collect-missing-source-types"] : []),
      ...(conflict ? ["review-conflicting-positions"] : []),
    ],
    validation: { overlayMatches, allIssueChecklistsCovered: overlayMatches && !gap },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(gap ? ["corpus-gap"] : []),
      ...(conflict ? ["conflicting-positions"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { checkCoverage };
