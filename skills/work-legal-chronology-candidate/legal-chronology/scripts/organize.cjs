"use strict";

function organize(input) {
  const { scope, eventIndex, evidence } = input;
  if (scope.matterId !== eventIndex.matterId) throw Error("S119_MATTER_MISMATCH");
  const ids = new Set(eventIndex.events.map(item => item.eventId));
  if (ids.size !== eventIndex.events.length) throw Error("S119_DUPLICATE_EVENT_ID");
  const byEvent = new Map();
  const anchors = new Set();
  for (const row of evidence.statements) {
    if (!ids.has(row.eventId)) throw Error("S119_UNINDEXED_EVENT");
    const anchorKey = JSON.stringify([row.eventId, row.source.versionId, row.anchor]);
    if (anchors.has(anchorKey)) throw Error("S119_DUPLICATE_SOURCE_ANCHOR");
    anchors.add(anchorKey);
    const entries = byEvent.get(row.eventId) ?? [];
    entries.push(row);
    byEvent.set(row.eventId, entries);
  }
  const overlayMatches = scope.jurisdiction === eventIndex.jurisdiction;
  const byDate = new Map();
  const unresolved = [];
  if (overlayMatches) {
    for (const item of eventIndex.events) {
      const statements = byEvent.get(item.eventId) ?? [];
      const dates = new Set(statements.map(row => row.statedOn).filter(date => date !== null));
      const status = dates.size > 1 ? "conflicting-dates"
        : !dates.size ? "date-unknown"
        : statements.some(row => row.statedOn === null) ? "date-incomplete" : null;
      if (status) {
        unresolved.push({ ...item, status, evidence: statements });
        continue;
      }
      const [date] = dates;
      const entries = byDate.get(date) ?? [];
      entries.push({ ...item, evidence: statements });
      byDate.set(date, entries);
    }
  }
  const chronology = [...byDate.keys()].sort().map(date => ({ date, entries: byDate.get(date) }));
  return {
    scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    sourceRefs: { eventIndex: eventIndex.source, evidence: evidence.source },
    chronology, unresolved,
    assumptions: ["synthetic-stated-dates-only", "shared-date-does-not-establish-order"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-event-index"] : []),
      ...(unresolved.some(row => row.status !== "conflicting-dates") ? ["collect-missing-dates"] : []),
      ...(unresolved.some(row => row.status === "conflicting-dates") ? ["review-conflicting-dates"] : []),
      ...(chronology.length ? ["review-assembled-chronology"] : []),
    ],
    validation: { overlayMatches, allEventsDated: overlayMatches && unresolved.length === 0 },
    humanDecisionRequired: true,
  };
}

module.exports = { organize };
