"use strict";

function triage(input) {
  const parties = new Set(input.nda.partyIds);
  if (parties.size !== 2) throw Error("S104_DUPLICATE_PARTY");
  const seenAnchors = new Set();
  for (const item of input.nda.obligations) {
    if (!parties.has(item.receivingPartyId)) throw Error("S104_UNKNOWN_RECEIVING_PARTY");
    const key = JSON.stringify([item.receivingPartyId, item.anchor.blockId]);
    if (seenAnchors.has(key)) throw Error("S104_DUPLICATE_ANCHOR");
    seenAnchors.add(key);
  }
  const overlayMatches = input.scope.jurisdiction === input.checklist.jurisdiction;
  const matrix = input.nda.partyIds.map(receivingPartyId => {
    if (!overlayMatches) return { receivingPartyId, status: "overlay-mismatch", term: null, anchors: [] };
    const obligations = input.nda.obligations.filter(item => item.receivingPartyId === receivingPartyId);
    const anchors = obligations.map(({ anchor }) => anchor);
    const terms = new Set(obligations.map(({ term }) => JSON.stringify([term.kind, term.days])));
    if (terms.size === 0) return { receivingPartyId, status: "missing", term: null, anchors };
    if (terms.size > 1) return { receivingPartyId, status: "conflicting", term: null, anchors };
    const { term } = obligations[0];
    const status = term.kind === "fixed-days"
      ? (term.days > input.checklist.maxFixedDays ? "over-limit" : "within-limit")
      : term.kind;
    return { receivingPartyId, status, term, anchors };
  });
  const directions = matrix.filter(item => item.anchors.length > 0).length;
  const directionality = directions === 2 ? "both-directions-evidenced" : directions === 1 ? "one-direction-evidenced" : "unknown";
  const requiredDirectionsEvidenced = directions >= (input.checklist.requireBothDirections ? 2 : 1);
  const unresolved = matrix.filter(item => ["missing", "unstated", "conflicting", "overlay-mismatch"].includes(item.status));
  const durationCheck = matrix.some(item => ["over-limit", "indefinite"].includes(item.status));
  const directionUnverified = overlayMatches && !requiredDirectionsEvidenced;
  const termsUnresolved = overlayMatches && unresolved.length > 0;

  return {
    scope: input.scope,
    summary: overlayMatches ? "pending-review" : "blocked-overlay",
    obligationMatrix: matrix,
    evidence: { nda: input.nda.source, checklist: input.checklist.source },
    assumptions: ["synthetic-normalized-confidentiality-obligations"],
    unknowns: unresolved.map(item => item.receivingPartyId),
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(directionUnverified ? ["confirm-direction"] : []),
      ...(termsUnresolved ? ["confirm-terms"] : []),
      ...(durationCheck ? ["review-duration"] : []),
    ],
    validation: { overlayMatches, directionality, requiredDirectionsEvidenced },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(directionUnverified ? ["direction-unverified"] : []),
      ...(termsUnresolved ? ["terms-unresolved"] : []),
      ...(durationCheck ? ["duration-check"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { triage };
