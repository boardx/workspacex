"use strict";

const comparable = ["topic", "phase", "statedEffectiveDate", "textSha256"];
function index(snapshot) {
  const notices = new Map();
  for (const item of snapshot.notices) {
    if (notices.has(item.noticeId)) throw Error("S108_DUPLICATE_NOTICE_ID");
    notices.set(item.noticeId, item);
  }
  return notices;
}

function compare(input) {
  const { baseline, current } = input;
  if (baseline.observedOn >= current.observedOn || baseline.source.versionId === current.source.versionId) {
    throw Error("S108_INVALID_SNAPSHOT_SEQUENCE");
  }
  const before = index(baseline);
  const after = index(current);
  const overlayMatches = input.scope.jurisdiction === baseline.jurisdiction && input.scope.jurisdiction === current.jurisdiction;
  const changes = [];
  let unchangedCount = 0;
  let unknownEffectiveDate = false;
  if (overlayMatches) {
    const topics = new Set(input.scope.topics);
    const ids = [...new Set([...before.keys(), ...after.keys()])].sort();
    for (const noticeId of ids) {
      const left = before.get(noticeId) ?? null;
      const right = after.get(noticeId) ?? null;
      if (!topics.has(left?.topic) && !topics.has(right?.topic)) continue;
      const fields = left && right ? comparable.filter(field => left[field] !== right[field]) : [];
      unknownEffectiveDate ||= Boolean(right && right.statedEffectiveDate === null);
      if (left && right && fields.length === 0) {
        unchangedCount++;
        continue;
      }
      const status = left && right ? "changed"
        : left ? (current.collectionComplete ? "absent-from-snapshot" : "presence-unknown")
        : baseline.collectionComplete ? "added-to-snapshot" : "presence-unknown";
      changes.push({ noticeId, status, fields, before: left, after: right });
    }
  }
  const completeCollections = overlayMatches && baseline.collectionComplete && current.collectionComplete;
  const incomplete = overlayMatches && !completeCollections;
  return {
    scope: input.scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    evidence: { baseline: baseline.source, current: current.source },
    changes,
    unchangedCount,
    assumptions: ["synthetic-snapshot-diff-only", "snapshot-absence-does-not-establish-legal-status"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-snapshots"] : []),
      ...(incomplete ? ["verify-collection-coverage"] : []),
      ...(changes.length ? ["review-observed-changes"] : []),
    ],
    validation: { overlayMatches, completeCollections },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(incomplete ? ["incomplete-collection"] : []),
      ...(unknownEffectiveDate ? ["stated-effective-date-unknown"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { compare };
