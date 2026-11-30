"use strict";

function adjudicate(input) {
  if (input.syntheticOnly !== true || input.callStatus !== "ended") throw new Error("INPUT_INVALID");
  const segments = new Map(input.segments.map(segment => [segment.segmentId, segment]));
  if (segments.size !== input.segments.length) throw new Error("INPUT_INVALID");

  const evidence = [];
  const seen = new Set();
  const dates = { us: new Set(), them: new Set() };
  for (const item of input.annotations) {
    const segment = segments.get(item.segmentId);
    if (!segment || !segment.text.includes(item.quote) || seen.has(item.segmentId)) {
      throw new Error("S028_EVIDENCE_UNRESOLVED");
    }
    seen.add(item.segmentId);
    if (item.dateAsStated) {
      const date = Date.parse(item.dateAsStated + "T00:00:00Z");
      if (!item.quote.includes(item.dateAsStated) || !Number.isFinite(date) ||
        new Date(date).toISOString().slice(0, 10) !== item.dateAsStated) {
        throw new Error("S028_EVIDENCE_UNRESOLVED");
      }
    }
    if (segment.side === "unknown" || item.posture === "tentative") continue;
    if (item.dateAsStated) dates[segment.side].add(item.dateAsStated);
    evidence.push({ segmentId: item.segmentId, quote: item.quote, side: segment.side });
  }

  const ours = evidence.some(item => item.side === "us");
  const theirs = evidence.some(item => item.side === "them");
  const datesStated = new Set([...dates.us, ...dates.them]);
  const date = [...datesStated][0];
  const sharedDate = datesStated.size === 1 && dates.us.has(date) && dates.them.has(date);
  let status = ours ? "one-sided" : "none";
  let dateIssue = "none";
  if (ours && theirs) {
    status = sharedDate ? "mutual-dated" : "mutual-undated";
    if (!sharedDate) dateIssue = datesStated.size > 1 ? "conflicting-dates" : "missing-shared-date";
  }

  return {
    mode: "synthetic-next-step-evidence", nextStepId: input.nextStepId, status,
    dateAsStated: status === "mutual-dated" ? date : null, dateIssue, evidence,
    annotationAuthority: "fixture-declared", crmChangeProposals: [],
  };
}

module.exports = { adjudicate };
