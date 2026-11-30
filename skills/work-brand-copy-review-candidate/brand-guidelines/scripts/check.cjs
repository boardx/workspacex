"use strict";

function check(input) {
  if (new Set(input.rules.map(rule => rule.id)).size !== input.rules.length) {
    throw Error("Duplicate brand rule identifier");
  }

  const findings = input.rules.map(({ id, term, mode, evidenceRef }) => {
    if (evidenceRef === null) return { id, evidenceRef, matches: null, status: "missing-guideline-evidence" };
    if (input.copy === null) return { id, evidenceRef, matches: null, status: "missing-copy" };
    const pattern = new RegExp("(?<![\\p{L}\\p{M}\\p{N}])" + term + "(?![\\p{L}\\p{M}\\p{N}])", "gu");
    const matches = Array.from(input.copy.matchAll(pattern)).length;
    const meetsRule = mode === "required" ? matches > 0 : matches === 0;
    return { id, evidenceRef, matches, status: meetsRule ? "as-specified" : "needs-revision" };
  });
  return { findings, humanReviewRequired: true };
}

module.exports = { check };
